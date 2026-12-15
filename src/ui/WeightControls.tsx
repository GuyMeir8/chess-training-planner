// The three manual weight changes for one type (SPEC.md §4.1): manual dated entry,
// temporary weight, permanent base weight. Used on the Plan screen and the type's page.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { round } from '../core/feedback'
import { planRows } from '../core/plan'
import { db } from '../db/db'
import { loadPlannerData } from '../db/repo'
import { addManualEntry, endTemporaryWeight, setBaseWeight, setTemporaryWeight } from '../db/weightOps'
import { isoDate } from '../lib/dates'
import { parseNum } from '../lib/num'
import { ManualEntryForm } from './ManualEntryForm'

type Open = null | 'manual' | 'temporary' | 'base'

export function WeightControls({ typeId, showBase = true }: { typeId: string; showBase?: boolean }) {
  const data = useLiveQuery(() => loadPlannerData(db), [])
  const [open, setOpen] = useState<Open>(null)
  if (!data) return null
  const today = isoDate()
  const row = planRows(data, today).find((r) => r.id === typeId)
  const type = data.types.find((t) => t.id === typeId)
  if (!row || !type || !row.weight) return null
  const w = row.weight
  const active = data.types.filter((t) => !t.archived).sort((a, b) => a.order - b.order)

  return (
    <div>
      <WeightLine row={row} />
      {row.temporary && (
        <div className="row spread small" style={{ marginTop: 4 }}>
          <span>
            Temporary weight {round(row.temporary.value)} until {row.temporary.endsAt} (computed weight {round(w.computed)})
          </span>
          <button type="button" onClick={() => endTemporaryWeight(db, row.temporary!.id)}>
            End Now
          </button>
        </div>
      )}

      {open === null && (
        <div className="chips" style={{ marginTop: 8 }}>
          <button type="button" className="chip" onClick={() => setOpen('manual')}>
            + Manual Entry
          </button>
          <button type="button" className="chip" onClick={() => setOpen('temporary')}>
            Temporary Weight
          </button>
          {showBase && (
            <button type="button" className="chip" onClick={() => setOpen('base')}>
              Base Weight
            </button>
          )}
        </div>
      )}

      {open === 'manual' && (
        <ManualEntryForm
          types={active}
          initialSplit={[{ trainingTypeId: typeId, percent: 100 }]}
          onCancel={() => setOpen(null)}
          onSave={async (d) => {
            await addManualEntry(db, d)
            setOpen(null)
          }}
        />
      )}
      {open === 'temporary' && <TemporaryForm typeId={typeId} onClose={() => setOpen(null)} />}
      {open === 'base' && <BaseForm typeId={typeId} current={type.baseWeight} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** "Weight 2.4 = base 1 + feedback 1.2 + manual 0.2" */
export function WeightLine({ row }: { row: ReturnType<typeof planRows>[number] }) {
  const w = row.weight
  if (!w) return null
  const parts = [`base ${round(w.base)}`, `feedback ${round(w.feedback)}`, `manual ${round(w.manual)}`]
  return (
    <div className="small">
      Weight <b>{round(w.effective)}</b>
      {w.temporary !== undefined ? ' (temporary)' : ` = ${parts.join(' + ')}`}
      {w.temporary === undefined && w.base + w.feedback + w.manual < 0 && ' (floored at 0)'}
    </div>
  )
}

function TemporaryForm({ typeId, onClose }: { typeId: string; onClose: () => void }) {
  const [valueText, setValueText] = useState('')
  const [endsAt, setEndsAt] = useState('')
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    try {
      await setTemporaryWeight(db, typeId, parseNum(valueText), endsAt)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="inline-form">
      <h3>Temporary Weight</h3>
      <p className="small muted">Replaces the computed weight until the end date (inclusive). You can end it early.</p>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="field">
          <label htmlFor="tval">Weight</label>
          <input id="tval" className="num" inputMode="decimal" value={valueText} onChange={(e) => setValueText(e.target.value)} />
        </div>
        <div className="field grow">
          <label htmlFor="tend">Until</label>
          <input id="tend" type="date" min={isoDate()} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" data-back onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" onClick={save}>
          Set
        </button>
      </div>
    </div>
  )
}

function BaseForm({ typeId, current, onClose }: { typeId: string; current: number; onClose: () => void }) {
  const [text, setText] = useState(String(current))
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    const v = parseNum(text)
    if (!Number.isFinite(v)) return setError('Base weight must be a number.')
    await setBaseWeight(db, typeId, v)
    onClose()
  }
  return (
    <div className="inline-form">
      <h3>Base Weight</h3>
      <p className="small muted">Permanent, never decays, applies from now until you change it again.</p>
      <input className="num" inputMode="decimal" aria-label="Base weight" value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p className="error">{error}</p>}
      <div className="actions" style={{ marginTop: 8 }}>
        <button type="button" data-back onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" onClick={save}>
          Save
        </button>
      </div>
    </div>
  )
}
