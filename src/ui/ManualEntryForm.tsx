// A manual dated weight entry (SPEC.md §4.1): points (+ or −), split, date, reason.
import { useState } from 'react'
import { manualEntryError } from '../core/feedback'
import type { ManualEntryDraft, PercentSplit } from '../core/feedback'
import { emptyManualEntry, toManualDraft } from '../lib/manualEntry'
import type { ManualEntryValue } from '../lib/manualEntry'
import { SplitEditor } from './SplitEditor'
import type { NamedType } from './SplitEditor'

/** The fields alone, for embedding (e.g. in the training Done screen). */
export function ManualEntryFields({
  types,
  value,
  onChange,
  showDate = true,
}: {
  types: NamedType[]
  value: ManualEntryValue
  onChange: (v: ManualEntryValue) => void
  showDate?: boolean
}) {
  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field">
          <label htmlFor="points">Points</label>
          <input id="points" className="num" inputMode="decimal" placeholder="e.g. 2" value={value.pointsText} onChange={(e) => onChange({ ...value, pointsText: e.target.value })} />
        </div>
        {showDate && (
          <div className="field grow">
            <label htmlFor="mdate">Date</label>
            <input id="mdate" type="date" value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
          </div>
        )}
      </div>
      <p className="small muted" style={{ marginTop: -6 }}>
        Positive to boost, negative to reduce for a while. It decays like feedback, counted from its date.
      </p>
      <div className="field">
        <label>Split</label>
        <SplitEditor types={types} value={value.split} onChange={(split) => onChange({ ...value, split })} />
      </div>
      <div className="field">
        <label htmlFor="reason">Reason (optional)</label>
        <input id="reason" value={value.reason} onChange={(e) => onChange({ ...value, reason: e.target.value })} />
      </div>
    </>
  )
}

/** A complete form with Save / Cancel. */
export function ManualEntryForm({
  types,
  initialSplit,
  onSave,
  onCancel,
}: {
  types: NamedType[]
  initialSplit: PercentSplit[]
  onSave: (d: ManualEntryDraft) => Promise<void>
  onCancel: () => void
}) {
  const [value, setValue] = useState(() => emptyManualEntry(initialSplit))
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    const draft = toManualDraft(value)
    const e = manualEntryError(draft)
    if (e) return setError(e)
    await onSave(draft)
  }
  return (
    <div className="inline-form">
      <h3>Manual Weight Entry</h3>
      <ManualEntryFields types={types} value={value} onChange={setValue} />
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" data-back onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="primary" onClick={save}>
          Add Entry
        </button>
      </div>
    </div>
  )
}
