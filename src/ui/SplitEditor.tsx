// Edits a weight split: one or more training types with percentages adding up to 100.
import { round, splitError } from '../core/feedback'
import type { PercentSplit } from '../core/feedback'

export interface NamedType {
  id: string
  name: string
}

export function SplitEditor({ types, value, onChange }: { types: NamedType[]; value: PercentSplit[]; onChange: (v: PercentSplit[]) => void }) {
  const used = new Set(value.map((s) => s.trainingTypeId))
  const sum = value.reduce((a, s) => a + (Number.isFinite(s.percent) ? s.percent : 0), 0)
  const error = value.length > 0 ? splitError(value) : null

  const set = (i: number, patch: Partial<PercentSplit>) => onChange(value.map((s, k) => (k === i ? { ...s, ...patch } : s)))

  const addRow = () => {
    const next = types.find((t) => !used.has(t.id))
    if (!next) return
    const remaining = Math.round((100 - sum) * 100) / 100
    if (remaining > 0) return onChange([...value, { trainingTypeId: next.id, percent: remaining }])
    // Already at 100: take half of the last row for the new one.
    const last = value[value.length - 1]
    const half = Math.round((last.percent / 2) * 100) / 100
    onChange([...value.slice(0, -1), { ...last, percent: last.percent - half }, { trainingTypeId: next.id, percent: half }])
  }

  return (
    <div>
      {value.map((s, i) => (
        <div className="row" key={i} style={{ marginBottom: 6 }}>
          <select className="grow" aria-label="Training type" value={s.trainingTypeId} onChange={(e) => set(i, { trainingTypeId: e.target.value })}>
            {types
              .filter((t) => t.id === s.trainingTypeId || !used.has(t.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
          <input
            className="num"
            inputMode="decimal"
            aria-label="Percent"
            value={Number.isNaN(s.percent) ? '' : s.percent}
            onChange={(e) => set(i, { percent: e.target.value.trim() === '' ? NaN : Number(e.target.value.replace(',', '.')) })}
          />
          <span>%</span>
          {value.length > 1 && (
            <button type="button" className="icon danger" aria-label="Remove from split" onClick={() => onChange(value.filter((_, k) => k !== i))}>
              ✕
            </button>
          )}
        </div>
      ))}
      <div className="row spread">
        {value.length < types.length ? (
          <button type="button" onClick={addRow}>
            + Split with Another Type
          </button>
        ) : (
          <span />
        )}
        {value.length > 1 && <span className={error ? 'error small' : 'ok small'}>Total {round(sum)}%</span>}
      </div>
    </div>
  )
}
