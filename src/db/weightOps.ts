// Phase 3 data operations: finishing sessions with feedback, manual weight changes,
// "last done" edits and the Add type screen (SPEC.md §3.4, §4.1, §5.6).
import { feedbackEntry, manualEntry, manualEntryError, splitError } from '../core/feedback'
import type { FeedbackDraft, ManualEntryDraft } from '../core/feedback'
import { applyTypeDraft, newTypeDraftError, planRows, withLastDone } from '../core/plan'
import type { NewTypeDraft } from '../core/plan'
import type { RecentGame } from '../games/source'
import type { FlaggedGame, GameRecord, ScheduleTarget, TemporaryWeight } from '../core/types'
import { computeWeights, isTemporaryActive } from '../core/weights'
import { isoDate, isoNow } from '../lib/dates'
import { newId } from '../lib/id'
import type { PlannerDb } from './db'
import { loadPlannerData } from './repo'

// ---------- Finishing a Rapid session (§3.4) ----------

export interface GameDraft {
  link: string
  result?: 'win' | 'draw' | 'loss'
  note: string
  flag: boolean
  /** The chess.com game tapped into this card, if any (§3.6). */
  fromSource?: RecentGame
}

export interface RapidDoneInput {
  games: GameDraft[]
  ratingAfter?: number
  summary: string
  feedback: FeedbackDraft[]
}

export function rapidDoneError(input: RapidDoneInput): string | null {
  if (input.feedback.length === 0) return 'Add at least one feedback item.'
  for (const f of input.feedback) {
    const e = splitError(f.split)
    if (e) return e
  }
  if (input.ratingAfter !== undefined && !Number.isFinite(input.ratingAfter)) return 'Rating must be a number.'
  return null
}

export async function completeRapidSession(db: PlannerDb, sessionId: string, input: RapidDoneInput, now = new Date()): Promise<void> {
  const error = rapidDoneError(input)
  if (error) throw new Error(error)
  const date = isoDate(now)

  await db.transaction('rw', db.sessions, db.weightEntries, db.flaggedGames, db.config, async () => {
    const session = await db.sessions.get(sessionId)
    if (!session || session.kind !== 'rapid' || session.status !== 'pending') throw new Error('This is not an open Rapid session.')
    const settings = await db.getConfig('settings')
    const points = settings?.pointsPerFeedback ?? 1

    const games: GameRecord[] = []
    for (const [i, g] of input.games.entries()) {
      const src = g.fromSource
      const record: GameRecord = {
        link: g.link.trim() || undefined,
        result: g.result,
        note: g.note.trim() || undefined,
        source: src ? 'chesscom' : 'manual',
        ...(src && { pgn: src.pgn, opponent: src.opponent, colour: src.colour, myRating: src.myRating, endTime: src.endTime }),
      }
      if (g.flag) {
        const flagged: FlaggedGame = {
          id: newId(),
          source: 'rapidSession',
          sessionId,
          date,
          text: record.note ?? `Rapid game ${i + 1}`,
          link: record.link,
          result: record.result,
          pgn: record.pgn,
          opponent: record.opponent,
          status: 'pending',
          analysisNotes: [],
        }
        await db.flaggedGames.add(flagged)
        record.flaggedGameId = flagged.id
      }
      games.push(record)
    }

    for (const f of input.feedback) {
      await db.weightEntries.add(feedbackEntry(f, { id: newId(), sessionId, date, points }))
    }

    const summary = input.summary.trim()
    await db.sessions.update(sessionId, {
      status: 'done',
      completedAt: isoNow(now),
      games,
      ratingAfter: input.ratingAfter,
      note: summary || undefined,
    })
  })
}

// ---------- Finishing a training session ----------

/** Done for a training session, with an optional manual dated entry linked to it (§3.4). */
export async function completeTrainingSession(
  db: PlannerDb,
  sessionId: string,
  note: string,
  manual?: Omit<ManualEntryDraft, 'date'>,
  now = new Date(),
): Promise<void> {
  const draft = manual ? { ...manual, date: isoDate(now) } : undefined
  if (draft) {
    const error = manualEntryError(draft)
    if (error) throw new Error(error)
  }
  await db.transaction('rw', db.sessions, db.weightEntries, async () => {
    if (draft) await db.weightEntries.add(manualEntry(draft, { id: newId(), sessionId }))
    const trimmed = note.trim()
    await db.sessions.update(sessionId, { status: 'done', completedAt: isoNow(now), note: trimmed || undefined })
  })
}

// ---------- Manual weight changes (§4.1) ----------

export async function addManualEntry(db: PlannerDb, draft: ManualEntryDraft): Promise<void> {
  await db.weightEntries.add(manualEntry(draft, { id: newId() }))
}

async function effectiveWeight(db: PlannerDb, typeId: string, date: string): Promise<number> {
  const data = await loadPlannerData(db)
  return computeWeights(data.types, data.entries, data.temporaryWeights, data.settings, date).get(typeId)?.effective ?? 0
}

/** Sets a type's weight to `value` from today until `endsAt` (inclusive). Ends any temporary weight already active. */
export async function setTemporaryWeight(db: PlannerDb, typeId: string, value: number, endsAt: string, now = new Date()): Promise<void> {
  const today = isoDate(now)
  if (!Number.isFinite(value) || value < 0) throw new Error('The temporary weight must be 0 or more.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endsAt) || endsAt < today) throw new Error('The end date must be today or later.')
  await db.transaction('rw', db.tables, async () => {
    const before = await effectiveWeight(db, typeId, today)
    const active = (await db.temporaryWeights.where('trainingTypeId').equals(typeId).toArray()).filter((t) => isTemporaryActive(t, today))
    for (const t of active) await db.temporaryWeights.update(t.id, { endedEarlyAt: today })
    const tw: TemporaryWeight = { id: newId(), trainingTypeId: typeId, value, startsAt: today, endsAt }
    await db.temporaryWeights.add(tw)
    await db.weightChanges.add({ id: newId(), trainingTypeId: typeId, at: isoNow(now), kind: 'temporary', oldValue: before, newValue: value, endsAt })
  })
}

/** Ends a temporary weight today; the computed weight returns. */
export async function endTemporaryWeight(db: PlannerDb, temporaryWeightId: string, now = new Date()): Promise<void> {
  const today = isoDate(now)
  await db.transaction('rw', db.tables, async () => {
    const tw = await db.temporaryWeights.get(temporaryWeightId)
    if (!tw || !isTemporaryActive(tw, today)) return
    await db.temporaryWeights.update(tw.id, { endedEarlyAt: today })
    const after = await effectiveWeight(db, tw.trainingTypeId, today)
    await db.weightChanges.add({ id: newId(), trainingTypeId: tw.trainingTypeId, at: isoNow(now), kind: 'temporary', oldValue: tw.value, newValue: after })
  })
}

/** Permanent base weight change, logged. */
export async function setBaseWeight(db: PlannerDb, typeId: string, value: number, now = new Date()): Promise<void> {
  if (!Number.isFinite(value)) throw new Error('Base weight must be a number.')
  await db.transaction('rw', db.trainingTypes, db.weightChanges, async () => {
    const t = await db.trainingTypes.get(typeId)
    if (!t || t.baseWeight === value) return
    await db.weightChanges.add({ id: newId(), trainingTypeId: typeId, at: isoNow(now), kind: 'base', oldValue: t.baseWeight, newValue: value })
    await db.trainingTypes.update(typeId, { baseWeight: value })
  })
}

// ---------- "Last done" edits (§5.6) ----------

export async function setLastDone(db: PlannerDb, target: ScheduleTarget, since: number, now = new Date()): Promise<void> {
  if (!Number.isFinite(since) || since < 0) throw new Error('Sessions since last done must be 0 or more.')
  await db.transaction('rw', db.tables, async () => {
    const data = await loadPlannerData(db)
    const old = planRows(data, isoDate(now)).find((r) => r.id === target)?.since
    const { override } = withLastDone(data, target, since, { id: newId(), at: isoNow(now), oldValue: old })
    await db.lastDoneOverrides.add(override)
  })
}

// ---------- Add type / restore (§5.6) ----------

/** Saves a new type, or restores an archived one, with its starting weight and starting point. */
export async function saveTypeDraft(db: PlannerDb, draft: NewTypeDraft, existingId?: string, now = new Date()): Promise<string> {
  return db.transaction('rw', db.tables, async () => {
    const data = await loadPlannerData(db)
    const existing = existingId ? data.types.find((t) => t.id === existingId) : undefined
    if (existingId && !existing) throw new Error('Training type not found')
    const error = newTypeDraftError(draft, existing !== undefined)
    if (error) throw new Error(error)

    const result = applyTypeDraft(data, draft, {
      typeId: existing?.id ?? newId(),
      existing,
      date: isoDate(now),
      now: isoNow(now),
      newId,
    })
    await db.trainingTypes.put(result.type)
    if (result.entry) await db.weightEntries.add(result.entry)
    if (result.temporaryWeight) await db.temporaryWeights.add(result.temporaryWeight)
    if (result.override) await db.lastDoneOverrides.add(result.override)
    if (result.weightChanges.length) await db.weightChanges.bulkAdd(result.weightChanges)
    return result.type.id
  })
}
