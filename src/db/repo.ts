// Everything the screens do to stored data. Each function takes the database,
// so tests can run against their own copy.
import type { PlannerData } from '../core/planner'
import { pickForDate } from '../core/planner'
import { cleanTypeDraft } from '../core/plan'
import type { TypeDraft } from '../core/plan'
import { resolveToday } from '../core/today'
import { DEFAULT_SETTINGS, RAPID } from '../core/types'
import type { ScheduleTarget, Session } from '../core/types'
import { isoDate, isoNow } from '../lib/dates'
import { newId } from '../lib/id'
import type { PlannerDb } from './db'

export async function loadPlannerData(db: PlannerDb): Promise<PlannerData> {
  const [types, entries, temporaryWeights, overrides, sessions, settings] = await Promise.all([
    db.trainingTypes.toArray(),
    db.weightEntries.toArray(),
    db.temporaryWeights.toArray(),
    db.lastDoneOverrides.toArray(),
    db.sessions.toArray(),
    db.getConfig('settings'),
  ])
  return { types, entries, temporaryWeights, overrides, sessions, settings: settings ?? DEFAULT_SETTINGS }
}

// ---------- Today (SPEC.md §5.4) ----------

/**
 * The session Today shows. If nothing is frozen, asks the scheduler for a pick and
 * stores it as 'pending', so it stays fixed until it is done or skipped.
 */
export async function getOrCreateTodaySession(db: PlannerDb, now = new Date()): Promise<Session> {
  return db.transaction('rw', db.tables, async () => {
    const sessions = await db.sessions.toArray()
    const view = resolveToday(sessions)
    if (view.kind === 'queued') {
      // A queued Deep Analysis replaces the frozen pick, which is not recorded (§3.5).
      if (view.displaced) await db.sessions.delete(view.displaced.id)
      return view.session
    }
    if (view.kind === 'frozen') return view.session

    const data = await loadPlannerData(db)
    const { pick, snapshot } = pickForDate(data, isoDate(now))
    const session: Session = {
      id: newId(),
      ...targetFields(pick),
      status: 'pending',
      pickedAt: isoNow(now),
      wasOverride: false,
      snapshot,
    }
    await db.sessions.add(session)
    return session
  })
}

function targetFields(target: ScheduleTarget): Pick<Session, 'kind' | 'trainingTypeId'> {
  return target === RAPID ? { kind: 'rapid', trainingTypeId: undefined } : { kind: 'training', trainingTypeId: target }
}

/** Done: records the session. (Phase 3 adds the Rapid feedback form before this.) */
export async function completeSession(db: PlannerDb, id: string, note?: string, now = new Date()): Promise<void> {
  const trimmed = note?.trim()
  await db.sessions.update(id, { status: 'done', completedAt: isoNow(now), note: trimmed ? trimmed : undefined })
}

/** Skip: not counted as a session; a fresh pick is made next time. */
export async function skipSession(db: PlannerDb, id: string, now = new Date()): Promise<void> {
  await db.sessions.update(id, { status: 'skipped', completedAt: isoNow(now) })
}

/**
 * Refresh: weights changed after today's pick was frozen, so pick again with the
 * current numbers. Same session record, new target and snapshot.
 */
export async function repickToday(db: PlannerDb, id: string, now = new Date()): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    const s = await db.sessions.get(id)
    if (!s || s.status !== 'pending') throw new Error('Today\'s session is no longer open')
    const data = await loadPlannerData(db)
    const { pick, snapshot } = pickForDate(data, isoDate(now))
    await db.sessions.update(id, { ...targetFields(pick), snapshot, pickedAt: isoNow(now), wasOverride: false })
  })
}

/** Resolves two open picks (from two devices): keeps one, deletes the others. */
export async function keepTodayPick(db: PlannerDb, keepId: string): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    const others = (await db.sessions.where('status').equals('pending').toArray()).filter((s) => s.id !== keepId)
    await db.sessions.bulkDelete(others.map((s) => s.id))
  })
}

/** "Do something else": replace the frozen pick with any type or Rapid. When done, it counts for the new choice. */
export async function replaceTodayPick(db: PlannerDb, id: string, target: ScheduleTarget): Promise<void> {
  await db.sessions.update(id, { ...targetFields(target), wasOverride: true })
}

// ---------- Training types (SPEC.md §3.1) ----------

export type { TypeDraft }

export async function addType(db: PlannerDb, draft: TypeDraft, now = new Date()): Promise<string> {
  return db.transaction('rw', db.trainingTypes, async () => {
    const all = await db.trainingTypes.toArray()
    const order = all.reduce((max, t) => Math.max(max, t.order), -1) + 1
    const id = newId()
    await db.trainingTypes.add({ id, ...cleanTypeDraft(draft), archived: false, order, createdAt: isoNow(now) })
    return id
  })
}

/** Saves edits. A changed base weight is logged in the weight-change history (§4.1). */
export async function updateType(db: PlannerDb, id: string, draft: TypeDraft, now = new Date()): Promise<void> {
  await db.transaction('rw', db.trainingTypes, db.weightChanges, async () => {
    const existing = await db.trainingTypes.get(id)
    if (!existing) throw new Error('Training type not found')
    const clean = cleanTypeDraft(draft)
    if (clean.baseWeight !== existing.baseWeight) {
      await db.weightChanges.add({
        id: newId(),
        trainingTypeId: id,
        at: isoNow(now),
        kind: 'base',
        oldValue: existing.baseWeight,
        newValue: clean.baseWeight,
      })
    }
    await db.trainingTypes.put({ ...existing, ...clean })
  })
}

export async function setArchived(db: PlannerDb, id: string, archived: boolean): Promise<void> {
  await db.trainingTypes.update(id, { archived })
}

/** True if the type has any history, so it may only be archived, never deleted. */
export async function isTypeUsed(db: PlannerDb, id: string): Promise<boolean> {
  const [sessions, temps, overrides, entries] = await Promise.all([
    db.sessions.where('trainingTypeId').equals(id).count(),
    db.temporaryWeights.where('trainingTypeId').equals(id).count(),
    db.lastDoneOverrides.where('target').equals(id).count(),
    db.weightEntries.filter((e) => e.splits.some((s) => s.trainingTypeId === id)).count(),
  ])
  return sessions + temps + overrides + entries > 0
}

/** Ids of every type that has history. */
export async function usedTypeIds(db: PlannerDb): Promise<Set<string>> {
  const used = new Set<string>()
  const [sessions, temps, overrides, entries] = await Promise.all([
    db.sessions.toArray(),
    db.temporaryWeights.toArray(),
    db.lastDoneOverrides.toArray(),
    db.weightEntries.toArray(),
  ])
  for (const s of sessions) if (s.trainingTypeId) used.add(s.trainingTypeId)
  for (const t of temps) used.add(t.trainingTypeId)
  for (const o of overrides) used.add(o.target)
  for (const e of entries) for (const s of e.splits) used.add(s.trainingTypeId)
  return used
}

/** Deletes a type that has never been used. Refuses otherwise. */
export async function deleteUnusedType(db: PlannerDb, id: string): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    if (await isTypeUsed(db, id)) throw new Error('This type has history. Archive it instead.')
    await db.weightChanges.where('trainingTypeId').equals(id).delete()
    await db.trainingTypes.delete(id)
  })
}

/** Moves a type one place up or down among the active types (Settings order, used as a tiebreak). */
/**
 * Put the active types in the given order (drag to reorder in Settings). Archived
 * types keep their places; the active ones reuse the same order numbers, reshuffled.
 */
export async function reorderTypes(db: PlannerDb, activeIds: string[]): Promise<void> {
  await db.transaction('rw', db.trainingTypes, async () => {
    const active = (await db.trainingTypes.toArray()).filter((t) => !t.archived)
    const known = new Set(active.map((t) => t.id))
    if (activeIds.length !== active.length || !activeIds.every((id) => known.has(id))) {
      throw new Error('The list of types changed; try again')
    }
    const slots = active.map((t) => t.order).sort((a, b) => a - b)
    await Promise.all(activeIds.map((id, k) => db.trainingTypes.update(id, { order: slots[k] })))
  })
}
