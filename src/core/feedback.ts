// Feedback items and manual dated entries (SPEC.md §3.4, §4.1): both become WeightEntry rows.
import type { IsoDate, Split, WeightEntry } from './types'

/** A split as the user edits it: percentages that must add up to 100. */
export interface PercentSplit {
  trainingTypeId: string
  percent: number
}

export interface FeedbackDraft {
  split: PercentSplit[]
  detail: string
  /** 0-based indexes of the games this item came from (tracking only). */
  gameIndexes: number[]
}

const SUM_TOLERANCE = 0.01

/** Why a split can't be saved, or null if it's fine. */
export function splitError(split: PercentSplit[]): string | null {
  if (split.length === 0) return 'Choose at least one training type.'
  if (split.some((s) => !s.trainingTypeId)) return 'Choose a training type on every row.'
  if (split.some((s) => !Number.isFinite(s.percent) || s.percent <= 0)) return 'Every percentage must be above 0.'
  const ids = split.map((s) => s.trainingTypeId)
  if (new Set(ids).size !== ids.length) return 'A training type appears twice.'
  const sum = split.reduce((a, s) => a + s.percent, 0)
  if (Math.abs(sum - 100) > SUM_TOLERANCE) return `Percentages add up to ${round(sum)}, not 100.`
  return null
}

export function splitsFromPercents(split: PercentSplit[]): Split[] {
  return split.map((s) => ({ trainingTypeId: s.trainingTypeId, share: s.percent / 100 }))
}

export function feedbackEntry(
  draft: FeedbackDraft,
  opts: { id: string; sessionId?: string; date: IsoDate; points: number },
): WeightEntry {
  const error = splitError(draft.split)
  if (error) throw new Error(error)
  return {
    id: opts.id,
    source: 'feedback',
    sessionId: opts.sessionId,
    date: opts.date,
    points: opts.points,
    splits: splitsFromPercents(draft.split),
    detail: draft.detail.trim(),
    gameIndexes: draft.gameIndexes.length > 0 ? [...draft.gameIndexes].sort((a, b) => a - b) : undefined,
  }
}

export interface ManualEntryDraft {
  points: number
  split: PercentSplit[]
  date: IsoDate
  reason: string
}

export function manualEntryError(d: ManualEntryDraft): string | null {
  if (!Number.isFinite(d.points) || d.points === 0) return 'Points must be a number other than 0.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return 'Choose a date.'
  return splitError(d.split)
}

export function manualEntry(d: ManualEntryDraft, opts: { id: string; sessionId?: string }): WeightEntry {
  const error = manualEntryError(d)
  if (error) throw new Error(error)
  return {
    id: opts.id,
    source: 'manual',
    sessionId: opts.sessionId,
    date: d.date,
    points: d.points,
    splits: splitsFromPercents(d.split),
    detail: d.reason.trim(),
  }
}

/** Rounds for display: at most 2 decimals, no trailing zeros. */
export function round(n: number): string {
  return String(Math.round(n * 100) / 100)
}
