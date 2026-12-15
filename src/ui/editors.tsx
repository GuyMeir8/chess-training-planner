// Small reusable pieces: block list display, blocks editor, list-of-text editor.
import type { Block } from '../core/types'

import { totalMinutes } from '../lib/blocks'

export function BlockList({ blocks }: { blocks: Block[] }) {
  return (
    <>
      <ul className="blocks">
        {blocks.map((b, i) => (
          <li key={i}>
            <span className="min">{b.minutes} min</span>
            <span>{b.activity}</span>
          </li>
        ))}
      </ul>
      <div className="total">Total {totalMinutes(blocks)} min</div>
    </>
  )
}

function move<T>(list: T[], i: number, direction: -1 | 1): T[] {
  const j = i + direction
  if (j < 0 || j >= list.length) return list
  const copy = [...list]
  ;[copy[i], copy[j]] = [copy[j], copy[i]]
  return copy
}

export function BlocksEditor({ blocks, onChange }: { blocks: Block[]; onChange: (blocks: Block[]) => void }) {
  const set = (i: number, patch: Partial<Block>) => onChange(blocks.map((b, k) => (k === i ? { ...b, ...patch } : b)))
  return (
    <div>
      {blocks.map((b, i) => (
        <div className="block-edit" key={i}>
          <input aria-label="Activity" placeholder="Activity" value={b.activity} onChange={(e) => set(i, { activity: e.target.value })} />
          <div className="row">
            <input
              className="num"
              type="number"
              inputMode="numeric"
              min={0}
              aria-label="Minutes"
              value={Number.isNaN(b.minutes) ? '' : b.minutes}
              onChange={(e) => set(i, { minutes: e.target.value === '' ? NaN : Number(e.target.value) })}
            />
            <span className="grow muted">min</span>
            <button type="button" className="icon" aria-label="Move up" disabled={i === 0} onClick={() => onChange(move(blocks, i, -1))}>
              ↑
            </button>
            <button type="button" className="icon" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => onChange(move(blocks, i, 1))}>
              ↓
            </button>
            <button type="button" className="icon danger" aria-label="Remove block" onClick={() => onChange(blocks.filter((_, k) => k !== i))}>
              ✕
            </button>
          </div>
        </div>
      ))}
      <div className="row spread">
        <button type="button" onClick={() => onChange([...blocks, { minutes: 10, activity: '' }])}>
          + Add Block
        </button>
        <span className="total">Total {totalMinutes(blocks)} min</span>
      </div>
    </div>
  )
}

export function TextListEditor({
  items,
  onChange,
  placeholder,
  addLabel,
}: {
  items: string[]
  onChange: (items: string[]) => void
  placeholder: string
  addLabel: string
}) {
  return (
    <div>
      {items.map((t, i) => (
        <div className="row" key={i} style={{ marginBottom: 6 }}>
          <input className="grow" placeholder={placeholder} value={t} onChange={(e) => onChange(items.map((x, k) => (k === i ? e.target.value : x)))} />
          <button type="button" className="icon danger" aria-label="Remove" onClick={() => onChange(items.filter((_, k) => k !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...items, ''])}>
        {addLabel}
      </button>
    </div>
  )
}
