// Form state for a manual dated entry, kept as text until saved.
import type { ManualEntryDraft, PercentSplit } from '../core/feedback'
import { isoDate } from './dates'
import { parseNum } from './num'

export interface ManualEntryValue {
  pointsText: string
  split: PercentSplit[]
  date: string
  reason: string
}

export const emptyManualEntry = (split: PercentSplit[] = []): ManualEntryValue => ({ pointsText: '', split, date: isoDate(), reason: '' })

export function toManualDraft(v: ManualEntryValue): ManualEntryDraft {
  return { points: parseNum(v.pointsText), split: v.split, date: v.date, reason: v.reason }
}
