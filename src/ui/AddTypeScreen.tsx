// Add type (also used to restore an archived type): SPEC.md §5.6.
// Shows the current types, asks for the type, its starting weight and starting point,
// and a live projection of the next K sessions before saving.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { round } from '../core/feedback'
import { applyTypeDraft, newTypeDraftError, planRows, projectSessions } from '../core/plan'
import type { NewTypeDraft } from '../core/plan'
import type { PlannerData } from '../core/planner'
import type { StartingPoint } from '../core/scheduler'
import type { Block, TrainingType } from '../core/types'
import { db } from '../db/db'
import { loadPlannerData } from '../db/repo'
import { saveTypeDraft } from '../db/weightOps'
import { isoDate, isoNow } from '../lib/dates'
import { everyText, nameMap } from '../lib/format'
import { parseNum } from '../lib/num'
import { BlocksEditor, TextListEditor } from './editors'
import { ProjectionList } from './PlanScreen'

const PREVIEW_ID = '__new-type-preview__'

export function AddTypeScreen({ existing, onClose }: { existing?: TrainingType; onClose: () => void }) {
  const data = useLiveQuery(() => loadPlannerData(db), [])
  if (!data) return <p className="muted">Loading…</p>
  return <AddTypeForm data={data} existing={existing} onClose={onClose} />
}

function AddTypeForm({ data, existing, onClose }: { data: PlannerData; existing?: TrainingType; onClose: () => void }) {
  const today = isoDate()
  const [name, setName] = useState(existing?.name ?? '')
  const [blocks, setBlocks] = useState<Block[]>(existing?.blocks ?? [{ minutes: 55, activity: '' }])
  const [triggers, setTriggers] = useState<string[]>(existing?.triggers ?? [''])
  const [description, setDescription] = useState(existing?.description ?? '')
  const [baseText, setBaseText] = useState(String(existing?.baseWeight ?? data.settings.defaultBaseWeight))
  const [manualText, setManualText] = useState('')
  const [manualDate, setManualDate] = useState(today)
  const [manualReason, setManualReason] = useState('')
  const [tempOn, setTempOn] = useState(false)
  const [tempText, setTempText] = useState('')
  const [tempEnd, setTempEnd] = useState('')
  const [startKind, setStartKind] = useState<StartingPoint['kind']>('dueNow')
  const [startText, setStartText] = useState('3')
  const [saveError, setSaveError] = useState<string | null>(null)

  const start: StartingPoint = startKind === 'dueNow' ? { kind: 'dueNow' } : { kind: startKind, sessions: parseNum(startText) }
  const manualPoints = manualText.trim() === '' ? 0 : parseNum(manualText)
  const draft: NewTypeDraft = {
    name,
    blocks,
    triggers,
    description,
    baseWeight: parseNum(baseText),
    manualPoints,
    manualDate,
    manualReason,
    temporary: tempOn ? { value: parseNum(tempText), endsAt: tempEnd } : undefined,
    start,
  }
  const error = newTypeDraftError(draft, existing !== undefined)

  // The preview uses exactly the code that saving uses.
  const typeId = existing?.id ?? PREVIEW_ID
  const preview = error
    ? null
    : applyTypeDraft(data, draft, { typeId, existing, date: today, now: isoNow(), newId: previewIdMaker() })
  const previewNames = nameMap(preview?.data ?? data)
  const newRow = preview ? planRows(preview.data, today).find((r) => r.id === typeId) : undefined
  const currentRows = planRows(data, today)

  const save = async () => {
    if (error) return setSaveError(error)
    try {
      await saveTypeDraft(db, draft, existing?.id)
      onClose()
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <>
      <h1>{existing ? `Restore ${existing.name}` : 'Add Type'}</h1>

      <h2>Current Sessions</h2>
      <div className="card">
        <table className="scores">
          <thead>
            <tr>
              <th>Session</th>
              <th>Weight</th>
              <th>Share</th>
              <th>Every ~N</th>
              <th>Since</th>
            </tr>
          </thead>
          <tbody>
            {currentRows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{r.weight ? round(r.weight.effective) : '–'}</td>
                <td>{r.target ? `${round(r.target * 100)}%` : '–'}</td>
                <td>{r.interval ? round(r.interval) : '–'}</td>
                <td>{r.since !== undefined ? round(r.since) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>The Type</h2>
      <div className="card">
        <div className="field">
          <label htmlFor="name">Name</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>Blocks</label>
          <BlocksEditor blocks={blocks} onChange={setBlocks} />
        </div>
        <div className="field">
          <label>Comes up when</label>
          <TextListEditor items={triggers} onChange={setTriggers} placeholder="e.g. Missed a study-like win" addLabel="+ Add Trigger" />
        </div>
        <div className="field">
          <label htmlFor="desc">Description (optional)</label>
          <textarea id="desc" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>

      <h2>Starting Weight</h2>
      <div className="card">
        <p className="small muted">{existing ? 'Its old feedback still counts (with decay). Add more if you like.' : 'A base weight, a manual entry, or both.'}</p>
        <div className="field">
          <label htmlFor="base">Base weight (permanent)</label>
          <input id="base" className="num" inputMode="decimal" value={baseText} onChange={(e) => setBaseText(e.target.value)} />
        </div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field">
            <label htmlFor="mpts">Manual entry points</label>
            <input id="mpts" className="num" inputMode="decimal" placeholder="0" value={manualText} onChange={(e) => setManualText(e.target.value)} />
          </div>
          <div className="field grow">
            <label htmlFor="mdate">dated</label>
            <input id="mdate" type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="mreason">Reason (optional)</label>
          <input id="mreason" value={manualReason} onChange={(e) => setManualReason(e.target.value)} />
        </div>
        <label className="check">
          <input type="checkbox" checked={tempOn} onChange={(e) => setTempOn(e.target.checked)} />
          Temporary boost until a date
        </label>
        {tempOn && (
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="field">
              <label htmlFor="tval">Weight</label>
              <input id="tval" className="num" inputMode="decimal" value={tempText} onChange={(e) => setTempText(e.target.value)} />
            </div>
            <div className="field grow">
              <label htmlFor="tend">Until</label>
              <input id="tend" type="date" min={today} value={tempEnd} onChange={(e) => setTempEnd(e.target.value)} />
            </div>
          </div>
        )}
      </div>

      <h2>Starting Point</h2>
      <div className="card">
        <label className="check">
          <input type="radio" name="start" checked={startKind === 'dueNow'} onChange={() => setStartKind('dueNow')} />
          Due now
        </label>
        <label className="check">
          <input type="radio" name="start" checked={startKind === 'dueIn'} onChange={() => setStartKind('dueIn')} />
          Due in{' '}
          {startKind === 'dueIn' ? <input className="num" inputMode="decimal" aria-label="Due in sessions" value={startText} onChange={(e) => setStartText(e.target.value)} /> : 'N'}{' '}
          sessions
        </label>
        <label className="check">
          <input type="radio" name="start" checked={startKind === 'lastDone'} onChange={() => setStartKind('lastDone')} />
          Last done{' '}
          {startKind === 'lastDone' ? <input className="num" inputMode="decimal" aria-label="Last done sessions ago" value={startText} onChange={(e) => setStartText(e.target.value)} /> : 'N'}{' '}
          sessions ago
        </label>
      </div>

      <h2>Preview</h2>
      <div className="card preview">
        {preview ? (
          <>
            {newRow?.included ? (
              <p className="small">
                <b>{name.trim()}</b>: weight {round(newRow.weight!.effective)}, {everyText(newRow.interval!)} ({round(newRow.target! * 100)}%).
              </p>
            ) : (
              <p className="small error">
                Weight {round(newRow?.weight?.effective ?? 0)} is below the threshold ({round(data.settings.inclusionThreshold)}), so it won't be scheduled yet.
              </p>
            )}
            <ProjectionList projection={projectSessions(preview.data, today)} names={previewNames} highlight={typeId} />
          </>
        ) : (
          <p className="small muted">{error}</p>
        )}
      </div>

      {saveError && <p className="error">{saveError}</p>}
      <div className="actions" style={{ marginBottom: 12 }}>
        <button type="button" data-back onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="primary" disabled={error !== null} onClick={save}>
          {existing ? 'Restore' : 'Add Type'}
        </button>
      </div>
    </>
  )
}

/** Ids for preview-only objects (never saved). */
function previewIdMaker(): () => string {
  let n = 0
  return () => `preview-${n++}`
}
