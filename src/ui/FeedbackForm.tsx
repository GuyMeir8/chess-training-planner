// The feedback form (SPEC.md §3.4): pick the trigger that matches what happened,
// optionally split between types, and add detail. Deep Analysis is never a target.
import { useState } from 'react'
import { round, splitError } from '../core/feedback'
import type { FeedbackDraft } from '../core/feedback'
import type { TrainingType } from '../core/types'
import { splitSummary } from '../lib/format'
import { forgetStored, useStoredState } from '../lib/storedState'
import { SplitEditor } from './SplitEditor'

const emptyDraft = (): FeedbackDraft => ({ split: [], detail: '', gameIndexes: [] })

export function FeedbackList({
  items,
  onChange,
  types,
  gamesCount,
  points,
  persistKey,
  startOpen = true,
}: {
  items: FeedbackDraft[]
  onChange: (items: FeedbackDraft[]) => void
  types: TrainingType[]
  gamesCount: number
  points: number
  /** When given, the open editor and its half-filled item are remembered (see useStoredState). */
  persistKey?: string
  /** Open the "add item" editor straight away when there are no items (default). Off where feedback is optional. */
  startOpen?: boolean
}) {
  // null: not editing; -1: adding a new item; i: editing item i.
  const [editing, setEditing] = useStoredState<number | null>(persistKey && `${persistKey}:editing`, startOpen && items.length === 0 ? -1 : null)
  const itemKey = (i: number) => persistKey && `${persistKey}:item:${i}`
  const close = () => {
    if (editing !== null && persistKey) forgetStored(`${persistKey}:item:${editing}`)
    setEditing(null)
  }
  const names = new Map(types.map((t) => [t.id, t.name]))

  const save = (draft: FeedbackDraft) => {
    onChange(editing === -1 ? [...items, draft] : items.map((x, i) => (i === editing ? draft : x)))
    close()
  }

  return (
    <div>
      <p className="small muted">
        Each item is worth {round(points)} point{points === 1 ? '' : 's'}, divided by its split.
      </p>
      {items.map((item, i) =>
        editing === i ? (
          <FeedbackItemEditor key={i} types={types} gamesCount={gamesCount} initial={item} storeKey={itemKey(i)} onSave={save} onCancel={close} />
        ) : (
          <div className="item-summary row" key={i}>
            <div className="grow">
              <div>{splitSummary(item.split, names)}</div>
              {item.detail && <div className="small muted">{item.detail}</div>}
              {item.gameIndexes.length > 0 && <div className="small muted">Game {item.gameIndexes.map((g) => g + 1).join(', ')}</div>}
            </div>
            <button type="button" disabled={editing !== null} onClick={() => setEditing(i)}>
              Edit
            </button>
            <button type="button" className="icon danger" aria-label="Remove item" disabled={editing !== null} onClick={() => onChange(items.filter((_, k) => k !== i))}>
              ✕
            </button>
          </div>
        ),
      )}
      {editing === -1 ? (
        <FeedbackItemEditor types={types} gamesCount={gamesCount} initial={emptyDraft()} storeKey={itemKey(-1)} onSave={save} onCancel={close} />
      ) : (
        editing === null && (
          <button type="button" style={{ marginTop: 8 }} onClick={() => setEditing(-1)}>
            + Add Feedback Item
          </button>
        )
      )}
    </div>
  )
}

function FeedbackItemEditor({
  types,
  gamesCount,
  initial,
  storeKey,
  onSave,
  onCancel,
}: {
  types: TrainingType[]
  gamesCount: number
  initial: FeedbackDraft
  storeKey?: string
  onSave: (d: FeedbackDraft) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useStoredState<FeedbackDraft>(storeKey, initial)
  const [showErrors, setShowErrors] = useState(false)
  const allTriggers = new Set(types.flatMap((t) => t.triggers))
  const single = draft.split.length === 1 ? draft.split[0].trainingTypeId : null

  /** One tap: 100% to this type. A trigger also fills the detail, unless I've typed my own. */
  const choose = (typeId: string, trigger?: string) => {
    const keepDetail = draft.detail.trim() !== '' && !allTriggers.has(draft.detail)
    setDraft({ ...draft, split: [{ trainingTypeId: typeId, percent: 100 }], detail: trigger && !keepDetail ? trigger : draft.detail })
  }

  const toggleGame = (g: number) =>
    setDraft({ ...draft, gameIndexes: draft.gameIndexes.includes(g) ? draft.gameIndexes.filter((x) => x !== g) : [...draft.gameIndexes, g] })

  const error = splitError(draft.split)

  return (
    <div className="card preview">
      <h3>What Do I Most Need to Improve?</h3>
      <p className="small muted">Tap what happened. That gives 100% to its type.</p>
      {types.map((t) => (
        <div className="type-triggers" key={t.id}>
          <button type="button" className={`type-name ${single === t.id ? 'highlight' : ''}`} onClick={() => choose(t.id)}>
            {t.name}
          </button>
          {t.triggers.length > 0 && (
            <div className="chips">
              {t.triggers.map((tr) => (
                <button type="button" key={tr} className={`chip ${single === t.id && draft.detail === tr ? 'on' : ''}`} onClick={() => choose(t.id, tr)}>
                  {tr}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}

      {draft.split.length > 0 && (
        <div className="field" style={{ marginTop: 12 }}>
          <label>Weight split</label>
          <SplitEditor types={types} value={draft.split} onChange={(split) => setDraft({ ...draft, split })} />
        </div>
      )}

      <div className="field">
        <label htmlFor="detail">Detail (optional)</label>
        <textarea id="detail" style={{ minHeight: 60 }} value={draft.detail} onChange={(e) => setDraft({ ...draft, detail: e.target.value })} />
      </div>

      {gamesCount > 0 && (
        <div className="field">
          <label>From which game? (optional)</label>
          <div className="chips">
            {Array.from({ length: gamesCount }, (_, g) => (
              <button type="button" key={g} className={`chip ${draft.gameIndexes.includes(g) ? 'on' : ''}`} onClick={() => toggleGame(g)}>
                Game {g + 1}
              </button>
            ))}
          </div>
        </div>
      )}

      {showErrors && error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            if (error) return setShowErrors(true)
            onSave({ ...draft, gameIndexes: draft.gameIndexes.filter((g) => g < gamesCount) })
          }}
        >
          Save Item
        </button>
      </div>
    </div>
  )
}
