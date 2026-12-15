import { round } from '../core/feedback'
import type { PercentSplit } from '../core/feedback'
import type { PlannerData } from '../core/planner'
import { DEEP_ANALYSIS, RAPID } from '../core/types'

/** Id → display name, including Rapid and Deep Analysis. */
export function nameMap(data: PlannerData): Map<string, string> {
  return new Map<string, string>([[RAPID, 'Rapid'], [DEEP_ANALYSIS, 'Deep Analysis'], ...data.types.map((t) => [t.id, t.name] as [string, string])])
}

/** "Endgames 80% · Tactics 20%", or just "Endgames" for a single type. */
export function splitSummary(split: PercentSplit[], names: Map<string, string>): string {
  return split.map((s) => `${names.get(s.trainingTypeId) ?? '?'}${split.length > 1 ? ` ${round(s.percent)}%` : ''}`).join(' · ')
}

/** "every ~7.5 sessions", or "every session" when the interval is 1. */
export function everyText(interval: number): string {
  return Math.abs(interval - 1) < 1e-9 ? 'every session' : `every ~${round(interval)} sessions`
}
