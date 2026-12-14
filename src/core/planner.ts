// Glue: turns stored data into scheduler input. The UI will call these.
import { computeWeights } from './weights'
import { historyFromSessions, pickNext, project } from './scheduler'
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

export function projectionForDate(data: PlannerData, date: IsoDate): ScheduleTarget[] {
  return project(buildSchedulerInput(data, date), data.settings.projectionLength)
}
