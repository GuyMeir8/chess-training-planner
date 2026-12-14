// The scheduler, "most overdue first": SPEC.md §5.
import { RAPID } from './types'
import type { LastDoneOverride, PickSnapshot, ScheduleTarget, Session } from './types'

/** Scores and targets are compared with this tolerance, so 8/27 × 3 equals 4/27 × 6. */
const EPS = 1e-9

export interface TypeWeight {
  id: string
  /** Effective W(t), temporary weight already applied. */
  weight: number
  /** Position in Settings (lower comes first), used as the last tiebreak. */
  order: number
}

export interface SchedulerInput {
  /** Active (non-archived) training types with their effective weights. */
  types: TypeWeight[]
  threshold: number
  /** Completed training and Rapid sessions, oldest first. No skips, no Deep Analysis. */
  history: ScheduleTarget[]
  overrides: LastDoneOverride[]
}

export interface Candidate {
  id: ScheduleTarget
  target: number
  /** Ideal interval in sessions: 1 / target. */
  interval: number
  since: number
  score: number
  order: number
}

export interface PickResult {
  pick: ScheduleTarget
  snapshot: PickSnapshot
}

/** Turns stored sessions into the scheduler's history (§5.2: only completed training and Rapid). */
export function historyFromSessions(sessions: Session[]): ScheduleTarget[] {
  return sessions
    .filter((s) => s.status === 'done' && (s.kind === 'training' || s.kind === 'rapid'))
    .sort((a, b) => ((a.completedAt ?? '') < (b.completedAt ?? '') ? -1 : 1))
    .map((s) => (s.kind === 'rapid' ? RAPID : s.trainingTypeId!))
}

/** Types with W(t) ≥ threshold (§4.2). */
export function includedTypes(types: TypeWeight[], threshold: number): TypeWeight[] {
  return types.filter((t) => t.weight >= threshold - EPS && t.weight > 0)
}

/** Target shares (§5.1). Rapid is always present. */
export function computeTargets(types: TypeWeight[], threshold: number): Map<ScheduleTarget, number> {
  const included = includedTypes(types, threshold)
  const targets = new Map<ScheduleTarget, number>()
  if (included.length === 0) {
    targets.set(RAPID, 1)
    return targets
  }
  const total = included.reduce((sum, t) => sum + t.weight, 0)
  targets.set(RAPID, 1 / 3)
  for (const t of included) targets.set(t.id, ((2 / 3) * t.weight) / total)
  return targets
}

/** The override that applies to `target`, if it hasn't been done since (§5.6, §8). */
function activeOverride(
  target: ScheduleTarget,
  history: ScheduleTarget[],
  overrides: LastDoneOverride[],
): LastDoneOverride | undefined {
  let latest: LastDoneOverride | undefined
  for (const o of overrides) {
    if (o.target !== target) continue
    if (!latest || o.atSessionCount >= latest.atSessionCount) latest = o
  }
  if (!latest) return undefined
  const lastIndex = history.lastIndexOf(target)
  // Session at index i happened when i sessions had been counted before it.
  if (lastIndex >= latest.atSessionCount) return undefined
  return latest
}

/**
 * since(x) (§5.2): sessions since x was last done; 1 if it was the most recent.
 * Uses a manual / starting-point override if one applies, otherwise the ideal
 * interval ("due now") if x has never been done.
 */
export function sessionsSince(
  target: ScheduleTarget,
  history: ScheduleTarget[],
  overrides: LastDoneOverride[],
  interval: number,
): number {
  const n = history.length
  const override = activeOverride(target, history, overrides)
  if (override) return override.sessionsSince + (n - override.atSessionCount)
  const lastIndex = history.lastIndexOf(target)
  if (lastIndex >= 0) return n - lastIndex
  return interval
}

/** All candidates (Rapid + included types) with their scores, in no particular order. */
export function scoreCandidates(input: SchedulerInput): Candidate[] {
  const targets = computeTargets(input.types, input.threshold)
  const orderOf = new Map(input.types.map((t) => [t.id, t.order]))
  const candidates: Candidate[] = []
  for (const [id, target] of targets) {
    const interval = 1 / target
    const since = sessionsSince(id, input.history, input.overrides, interval)
    candidates.push({ id, target, interval, since, score: since * target, order: orderOf.get(id) ?? -1 })
  }
  return candidates
}

/** Best first: higher score, then higher target, then Rapid, then Settings order (§5.3). */
export function compareCandidates(a: Candidate, b: Candidate): number {
  if (Math.abs(a.score - b.score) > EPS) return b.score - a.score
  if (Math.abs(a.target - b.target) > EPS) return b.target - a.target
  if (a.id === RAPID) return -1
  if (b.id === RAPID) return 1
  return a.order - b.order
}

/** Picks the next session (§5.3). */
export function pickNext(input: SchedulerInput): PickResult {
  const ranked = scoreCandidates(input).sort(compareCandidates)
  const history = input.history
  const previous = history[history.length - 1]

  let pick = ranked[0].id
  let rule: PickSnapshot['rule'] = 'score'

  // No repeats: a training type is not picked twice in a row if another included type exists.
  if (pick !== RAPID && pick === previous) {
    const alternative = ranked.find((c) => c.id !== RAPID && c.id !== previous)
    if (alternative) {
      pick = alternative.id
      rule = 'noRepeat'
    }
  }

  // Rapid guarantee: at least one of every 3 consecutive sessions is Rapid.
  if (history.length >= 2) {
    const lastTwo = history.slice(-2)
    if (!lastTwo.includes(RAPID)) {
      pick = RAPID
      rule = 'rapidGuarantee'
    }
  }

  const snapshot: PickSnapshot = {
    weights: Object.fromEntries(input.types.map((t) => [t.id, t.weight])),
    targets: Object.fromEntries(ranked.map((c) => [c.id, c.target])),
    since: Object.fromEntries(ranked.map((c) => [c.id, c.since])),
    scores: Object.fromEntries(ranked.map((c) => [c.id, c.score])),
    rule,
  }
  return { pick, snapshot }
}

/**
 * The next `count` picks (§5.5), assuming each is done and weights stay as they are.
 * Also used by the tests to generate long sequences.
 */
export function project(input: SchedulerInput, count: number): ScheduleTarget[] {
  const history = [...input.history]
  const picks: ScheduleTarget[] = []
  for (let i = 0; i < count; i++) {
    const { pick } = pickNext({ ...input, history })
    picks.push(pick)
    history.push(pick)
  }
  return picks
}

/**
 * Builds the override for a new or restored type, or a manual "last done" edit (§5.6).
 * - 'dueNow': since = ideal interval (score 1)
 * - 'dueIn': due in N sessions → since = interval − N
 * - 'lastDone': raw "last done N sessions ago"
 */
export type StartingPoint =
  | { kind: 'dueNow' }
  | { kind: 'dueIn'; sessions: number }
  | { kind: 'lastDone'; sessions: number }

export function startingPointToSince(point: StartingPoint, interval: number): number {
  switch (point.kind) {
    case 'dueNow':
      return interval
    case 'dueIn':
      return interval - point.sessions
    case 'lastDone':
      return point.sessions
  }
}

export function makeOverride(
  id: string,
  target: ScheduleTarget,
  sessionsSinceValue: number,
  historyLength: number,
  at: string,
  reason: LastDoneOverride['reason'],
): LastDoneOverride {
  return { id, target, at, sessionsSince: sessionsSinceValue, atSessionCount: historyLength, reason }
}
