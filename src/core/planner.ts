// Glue: turns stored data into scheduler input. The UI will call these.
import { computeWeights } from './weights'
import { historyFromSessions, pickNext, project } from './scheduler'
import { resolveToday } from './today'
import type { PickResult, SchedulerInput } from './scheduler'
import type {
  IsoDate,
  LastDoneOverride,
  ScheduleTarget,
  Session,
  Settings,
  TemporaryWeight,
  TrainingType,
  WeightEntry,
} from './types'
import { RAPID } from './types'

export interface PlannerData {
  types: TrainingType[]
  entries: WeightEntry[]
  temporaryWeights: TemporaryWeight[]
  overrides: LastDoneOverride[]
  sessions: Session[]
  settings: Settings
}

export function buildSchedulerInput(data: PlannerData, date: IsoDate): SchedulerInput {
  const weights = computeWeights(data.types, data.entries, data.temporaryWeights, data.settings, date)
  return {
    types: data.types
      .filter((t) => !t.archived)
      .map((t) => ({ id: t.id, weight: weights.get(t.id)!.effective, order: t.order })),
    threshold: data.settings.inclusionThreshold,
    history: historyFromSessions(data.sessions),
    overrides: data.overrides,
  }
}

export function pickForDate(data: PlannerData, date: IsoDate): PickResult {
  return pickNext(buildSchedulerInput(data, date))
}

/**
 * If weights changed since today's pick was frozen, the pick the scheduler would make now.
 * Null when it would be the same, nothing is frozen, a Deep Analysis is queued, or you
 * chose today's session yourself (a manual choice is never second-guessed).
 */
export function stalePick(
  data: PlannerData,
  date: IsoDate,
): { session: Session; current: ScheduleTarget; fresh: ScheduleTarget } | null {
  const view = resolveToday(data.sessions)
  if (view.kind !== 'frozen') return null
  const session = view.session
  if (session.wasOverride || session.kind === 'deepAnalysis') return null
  const current: ScheduleTarget = session.kind === 'rapid' ? RAPID : session.trainingTypeId!
  const fresh = pickForDate(data, date).pick
  return fresh === current ? null : { session, current, fresh }
}

export function projectionForDate(data: PlannerData, date: IsoDate): ScheduleTarget[] {
  return project(buildSchedulerInput(data, date), data.settings.projectionLength)
}
