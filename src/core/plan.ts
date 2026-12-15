// What the Plan and Add type screens show (SPEC.md §5.5, §5.6, §7).
// All pure: they take PlannerData and return new data or numbers, so the screens can
// preview a change ("what if") before anything is saved.
import { buildSchedulerInput } from './planner'
import type { PlannerData } from './planner'
import { computeTargets, historyFromSessions, makeOverride, pickNext, sessionsSince, startingPointToSince } from './scheduler'
import type { StartingPoint } from './scheduler'
import { computeWeights } from './weights'
import type { WeightBreakdown } from './weights'
import { DEEP_ANALYSIS, RAPID } from './types'
import type {
  Block,
  IsoDate,
  LastDoneOverride,
  ScheduleTarget,
  Session,
  TemporaryWeight,
  TrainingType,
  WeightChange,
  WeightEntry,
} from './types'

// ---------- Type drafts ----------

export interface TypeDraft {
  name: string
  blocks: Block[]
  triggers: string[]
  description: string
  baseWeight: number
}

/** Trims text and drops empty blocks and triggers. */
export function cleanTypeDraft(d: TypeDraft): TypeDraft {
  return {
    name: d.name.trim(),
    blocks: d.blocks
      .map((b) => ({ minutes: Math.max(0, Math.round(b.minutes || 0)), activity: b.activity.trim() }))
      .filter((b) => b.activity !== '' || b.minutes > 0),
    triggers: d.triggers.map((t) => t.trim()).filter((t) => t !== ''),
    description: d.description.trim(),
    baseWeight: Number.isFinite(d.baseWeight) ? d.baseWeight : 0,
  }
}

// ---------- Plan rows ----------

export interface PlanRow {
  id: ScheduleTarget
  name: string
  /** Undefined for Rapid, which has no weight. */
  weight?: WeightBreakdown
  /** The active temporary weight, if any. */
  temporary?: TemporaryWeight
  included: boolean
  /** Share of sessions (only if included). */
  target?: number
  /** Ideal interval in sessions (only if included). */
  interval?: number
  /** Sessions since last done (only if included: it needs the interval for never-done types). */
  since?: number
  score?: number
  /** True if a manual "last done" edit is in effect. */
  sinceEdited: boolean
}

/** One row for Rapid, then one per active training type in Settings order. */
export function planRows(data: PlannerData, date: IsoDate): PlanRow[] {
  const weights = computeWeights(data.types, data.entries, data.temporaryWeights, data.settings, date)
  const input = buildSchedulerInput(data, date)
  const targets = computeTargets(input.types, input.threshold)
  const history = input.history

  const row = (id: ScheduleTarget, name: string): PlanRow => {
    const target = targets.get(id)
    const interval = target ? 1 / target : undefined
    const since = interval !== undefined ? sessionsSince(id, history, data.overrides, interval) : undefined
    const weight = id === RAPID ? undefined : weights.get(id)
    return {
      id,
      name,
      weight,
      temporary: weight?.temporary !== undefined ? activeTemporary(data.temporaryWeights, id, date) : undefined,
      included: target !== undefined,
      target,
      interval,
      since,
      score: since !== undefined && target !== undefined ? since * target : undefined,
      sinceEdited: hasActiveOverride(id, history, data.overrides),
    }
  }

  const types = data.types.filter((t) => !t.archived).sort((a, b) => a.order - b.order)
  return [row(RAPID, 'Rapid'), ...types.map((t) => row(t.id, t.name))]
}

function activeTemporary(temps: TemporaryWeight[], typeId: string, date: IsoDate): TemporaryWeight | undefined {
  return temps
    .filter((t) => t.trainingTypeId === typeId && t.startsAt <= date && date <= t.endsAt && !(t.endedEarlyAt && date >= t.endedEarlyAt))
    .sort((a, b) => (a.startsAt < b.startsAt ? 1 : -1))[0]
}

function hasActiveOverride(id: ScheduleTarget, history: ScheduleTarget[], overrides: LastDoneOverride[]): boolean {
  const latest = overrides.filter((o) => o.target === id).sort((a, b) => b.atSessionCount - a.atSessionCount)[0]
  return latest !== undefined && history.lastIndexOf(id) < latest.atSessionCount
}

// ---------- Projection ----------

export interface ProjectedSession {
  /** A type id, Rapid, or DEEP_ANALYSIS for a queued Deep Analysis. */
  target: ScheduleTarget | typeof DEEP_ANALYSIS
  /** True for the pick already frozen on Today. */
  frozen: boolean
  /** The queued Deep Analysis session, so it can be cancelled. */
  queuedId?: string
}

/** Queued Deep Analysis sessions, in the order Today will show them. */
export function queuedDeepAnalyses(sessions: Session[]): Session[] {
  return sessions.filter((s) => s.status === 'queued').sort((a, b) => (a.pickedAt < b.pickedAt ? -1 : 1))
}

/** The pick frozen on Today, if any (a pending training or Rapid session). */
export function frozenSession(sessions: Session[]): Session | undefined {
  return sessions
    .filter((s) => s.status === 'pending' && s.kind !== 'deepAnalysis')
    .sort((a, b) => (a.pickedAt < b.pickedAt ? 1 : -1))[0]
}

/**
 * The next `count` sessions (§5.5). A pick already frozen on Today comes first;
 * the rest come from running the scheduler forward, assuming each one gets done.
 */
export function projectSessions(data: PlannerData, date: IsoDate, count = data.settings.projectionLength): ProjectedSession[] {
  const input = buildSchedulerInput(data, date)
  const history = [...input.history]
  const result: ProjectedSession[] = []
  // Queued Deep Analyses come first (§3.5). They displace a frozen pick, which is
  // then picked again afresh, so in that case the frozen pick isn't shown as fixed.
  const queued = queuedDeepAnalyses(data.sessions)
  for (const q of queued.slice(0, count)) result.push({ target: DEEP_ANALYSIS, frozen: false, queuedId: q.id })
  const frozen = queued.length === 0 ? frozenSession(data.sessions) : undefined
  if (frozen && result.length < count) {
    const target = frozen.kind === 'rapid' ? RAPID : frozen.trainingTypeId!
    result.push({ target, frozen: true })
    history.push(target)
  }
  while (result.length < count) {
    const { pick } = pickNext({ ...input, history })
    result.push({ target: pick, frozen: false })
    history.push(pick)
  }
  return result
}

// ---------- "Last done" edits (§5.6) ----------

/** Data with a manual "sessions since last done" override added (for preview, or to save). */
export function withLastDone(
  data: PlannerData,
  target: ScheduleTarget,
  since: number,
  opts: { id: string; at: string; oldValue?: number },
): { data: PlannerData; override: LastDoneOverride } {
  const history = historyFromSessions(data.sessions)
  const override: LastDoneOverride = { ...makeOverride(opts.id, target, since, history.length, opts.at, 'manual'), oldValue: opts.oldValue }
  return { data: { ...data, overrides: [...data.overrides, override] }, override }
}

// ---------- Add type / restore (§5.6) ----------

export interface NewTypeDraft extends TypeDraft {
  /** Optional manual dated entry, 100% to this type. 0 means none. */
  manualPoints: number
  manualDate: IsoDate
  manualReason: string
  /** Optional temporary boost. */
  temporary?: { value: number; endsAt: IsoDate }
  start: StartingPoint
}

export interface TypeDraftResult {
  data: PlannerData
  type: TrainingType
  entry?: WeightEntry
  temporaryWeight?: TemporaryWeight
  override?: LastDoneOverride
  weightChanges: WeightChange[]
}

/** Why the draft can't be saved, or null. A new type needs a base weight or a manual entry (§5.6). */
export function newTypeDraftError(d: NewTypeDraft, isRestore: boolean): string | null {
  if (!d.name.trim()) return 'Give the type a name.'
  if (!Number.isFinite(d.baseWeight)) return 'Base weight must be a number.'
  if (!Number.isFinite(d.manualPoints)) return 'Manual entry points must be a number.'
  if (!isRestore && d.baseWeight === 0 && d.manualPoints === 0) return 'Give it a starting weight: a base weight, a manual entry, or both.'
  if (d.manualPoints !== 0 && !/^\d{4}-\d{2}-\d{2}$/.test(d.manualDate)) return 'Choose a date for the manual entry.'
  if (d.temporary) {
    if (!Number.isFinite(d.temporary.value) || d.temporary.value < 0) return 'The temporary weight must be 0 or more.'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.temporary.endsAt)) return 'Choose an end date for the temporary weight.'
  }
  if (d.start.kind !== 'dueNow' && (!Number.isFinite(d.start.sessions) || d.start.sessions < 0)) return 'The number of sessions must be 0 or more.'
  return null
}

/**
 * Applies a new (or restored) type and everything that comes with it to the data.
 * Used both for the live projection and for saving, so what you see is what gets saved.
 */
export function applyTypeDraft(
  data: PlannerData,
  draft: NewTypeDraft,
  opts: { typeId: string; existing?: TrainingType; date: IsoDate; now: string; newId: () => string },
): TypeDraftResult {
  const clean = cleanTypeDraft(draft)
  const existing = opts.existing
  const order = existing ? existing.order : data.types.reduce((m, t) => Math.max(m, t.order), -1) + 1
  const type: TrainingType = {
    id: opts.typeId,
    createdAt: existing?.createdAt ?? opts.now,
    ...clean,
    archived: false,
    order,
  }

  const weightChanges: WeightChange[] = []
  if (existing && existing.baseWeight !== type.baseWeight) {
    weightChanges.push({ id: opts.newId(), trainingTypeId: type.id, at: opts.now, kind: 'base', oldValue: existing.baseWeight, newValue: type.baseWeight })
  }

  const entry: WeightEntry | undefined =
    draft.manualPoints !== 0
      ? {
          id: opts.newId(),
          source: 'manual',
          date: draft.manualDate,
          points: draft.manualPoints,
          splits: [{ trainingTypeId: type.id, share: 1 }],
          detail: draft.manualReason.trim(),
        }
      : undefined

  let next: PlannerData = {
    ...data,
    types: [...data.types.filter((t) => t.id !== type.id), type],
    entries: entry ? [...data.entries, entry] : data.entries,
  }

  let temporaryWeight: TemporaryWeight | undefined
  if (draft.temporary) {
    const before = computeWeights(next.types, next.entries, next.temporaryWeights, next.settings, opts.date).get(type.id)?.effective ?? 0
    temporaryWeight = { id: opts.newId(), trainingTypeId: type.id, value: draft.temporary.value, startsAt: opts.date, endsAt: draft.temporary.endsAt }
    weightChanges.push({
      id: opts.newId(),
      trainingTypeId: type.id,
      at: opts.now,
      kind: 'temporary',
      oldValue: before,
      newValue: draft.temporary.value,
      endsAt: draft.temporary.endsAt,
    })
    next = { ...next, temporaryWeights: [...next.temporaryWeights, temporaryWeight] }
  }

  // The starting point needs the ideal interval, computed with the new type in place.
  const input = buildSchedulerInput(next, opts.date)
  const target = computeTargets(input.types, input.threshold).get(type.id)
  let override: LastDoneOverride | undefined
  if (target !== undefined || draft.start.kind === 'lastDone') {
    const since = startingPointToSince(draft.start, target !== undefined ? 1 / target : 0)
    override = {
      ...makeOverride(opts.newId(), type.id, since, input.history.length, opts.now, existing ? 'restore' : 'newType'),
    }
    next = { ...next, overrides: [...next.overrides, override] }
  }

  return { data: next, type, entry, temporaryWeight, override, weightChanges }
}
