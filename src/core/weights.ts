// Weights, decay and temporary weights: SPEC.md §4.
import type { IsoDate, Settings, TemporaryWeight, TrainingType, WeightEntry } from './types'

const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Whole days from `from` to `to` (both 'YYYY-MM-DD'). Positive if `to` is later. */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10))
  return Math.round((b - a) / MS_PER_DAY)
}

type DecaySettings = Pick<Settings, 'decayEnabled' | 'decayStartDays' | 'decayEndDays'>

/** decay(age): 1 up to X days, linear down to 0 at Y days, 0 after. */
export function decayFactor(ageDays: number, s: DecaySettings): number {
  if (!s.decayEnabled) return 1
  const x = s.decayStartDays
  const y = s.decayEndDays
  if (ageDays <= x) return 1
  if (ageDays >= y) return 0
  return 1 - (ageDays - x) / (y - x)
}

export interface WeightBreakdown {
  base: number
  /** Decayed contribution of Rapid feedback items. */
  feedback: number
  /** Decayed contribution of manual dated entries. */
  manual: number
  /** max(0, base + feedback + manual). */
  computed: number
  /** The active temporary weight, if any. */
  temporary?: number
  /** The weight the scheduler uses: temporary if active, else computed. */
  effective: number
}

/** True if the temporary weight applies on `date`. */
export function isTemporaryActive(tw: TemporaryWeight, date: IsoDate): boolean {
  if (date < tw.startsAt) return false
  if (date > tw.endsAt) return false
  if (tw.endedEarlyAt !== undefined && date >= tw.endedEarlyAt) return false
  return true
}

/**
 * W(t) for every active (non-archived) training type, on `date`.
 * Entries dated after `date` are ignored.
 */
export function computeWeights(
  types: TrainingType[],
  entries: WeightEntry[],
  temporaryWeights: TemporaryWeight[],
  settings: Settings,
  date: IsoDate,
): Map<string, WeightBreakdown> {
  const result = new Map<string, WeightBreakdown>()
  for (const t of types) {
    if (t.archived) continue
    result.set(t.id, { base: t.baseWeight, feedback: 0, manual: 0, computed: 0, effective: 0 })
  }

  for (const e of entries) {
    const age = daysBetween(e.date, date)
    if (age < 0) continue
    const factor = decayFactor(age, settings)
    if (factor === 0) continue
    for (const split of e.splits) {
      const w = result.get(split.trainingTypeId)
      if (!w) continue
      const amount = e.points * split.share * factor
      if (e.source === 'feedback') w.feedback += amount
      else w.manual += amount
    }
  }

  for (const [id, w] of result) {
    w.computed = Math.max(0, w.base + w.feedback + w.manual)
    // If several temporary weights overlap, the one that started most recently wins.
    const active = temporaryWeights
      .filter((tw) => tw.trainingTypeId === id && isTemporaryActive(tw, date))
      .sort((a, b) => (a.startsAt < b.startsAt ? 1 : -1))[0]
    if (active) w.temporary = active.value
    w.effective = w.temporary ?? w.computed
  }
  return result
}
