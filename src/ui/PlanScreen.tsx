// Plan (SPEC.md §7): projection, every type's numbers, manual weight changes and
// "last done" edits, all updating live.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { round } from '../core/feedback'
import { planRows, projectSessions, withLastDone } from '../core/plan'
import type { ProjectedSession } from '../core/plan'
import type { PlannerData } from '../core/planner'
import { DEEP_ANALYSIS, RAPID } from '../core/types'
import { db } from '../db/db'
import { cancelDeepAnalysis, queueDeepAnalysis } from '../db/deepAnalysis'
import { loadPlannerData } from '../db/repo'
import { addManualEntry, setLastDone } from '../db/weightOps'
import { isoDate } from '../lib/dates'
import { everyText, nameMap } from '../lib/format'
import { parseNum } from '../lib/num'
import { LogOtbForm } from './DeepAnalysis'
import { ManualEntryForm } from './ManualEntryForm'
import { useWaitingGames } from './useWaitingGames'
import { WeightControls, WeightLine } from './WeightControls'

export function PlanScreen() {
  const data = useLiveQuery(() => loadPlannerData(db), [])
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [addingEntry, setAddingEntry] = useState(false)
  const [loggingOtb, setLoggingOtb] = useState(false)
  const waiting = useWaitingGames()

  if (!data) return <p className="muted">Loading…</p>
  const today = isoDate()

  // While a "last done" value is being edited, everything shows the preview.
  const previewSince = editing ? parseNum(editing.text) : NaN
  const previewing = editing !== null && Number.isFinite(previewSince) && previewSince >= 0
  const shown: PlannerData = previewing ? withLastDone(data, editing.id, previewSince, { id: 'preview', at: '' }).data : data

  const rows = planRows(shown, today)
  const projection = projectSessions(shown, today)
  const names = nameMap(data)
  const active = data.types.filter((t) => !t.archived).sort((a, b) => a.order - b.order)

  const confirmEdit = async () => {
    if (!editing || !previewing) return
    await setLastDone(db, editing.id, previewSince)
    setEditing(null)
  }

  return (
    <>
      <h1>Plan</h1>

      <div className={`card ${previewing ? 'preview' : ''}`}>
        <div className="row spread">
          <h3>Next {projection.length} sessions</h3>
          {previewing && <span className="badge">preview</span>}
        </div>
        <ProjectionList projection={projection} names={names} onCancelQueued={(id) => void cancelDeepAnalysis(db, id)} />
        <p className="small muted">A forecast, assuming each session gets done and weights stay as they are today.</p>
      </div>

      {loggingOtb ? (
        <LogOtbForm onClose={() => setLoggingOtb(false)} />
      ) : (
        <div className="actions" style={{ marginBottom: waiting?.length === 0 ? 4 : 12 }}>
          <button onClick={() => void queueDeepAnalysis(db)}>Deep Analysis Next</button>
          <button onClick={() => setLoggingOtb(true)}>Log OTB Game</button>
        </div>
      )}
      {!loggingOtb && waiting?.length === 0 && (
        <p className="small muted" style={{ marginBottom: 12 }}>
          No flagged games yet.
        </p>
      )}

      {addingEntry ? (
        <div className="card">
          <ManualEntryForm
            types={active}
            initialSplit={active.length ? [{ trainingTypeId: active[0].id, percent: 100 }] : []}
            onCancel={() => setAddingEntry(false)}
            onSave={async (d) => {
              await addManualEntry(db, d)
              setAddingEntry(false)
            }}
          />
        </div>
      ) : (
        <button type="button" onClick={() => setAddingEntry(true)} disabled={active.length === 0}>
          + Manual Weight Entry (Any Split)
        </button>
      )}

      <h2>Sessions</h2>
      <p className="small muted">Scheduled when the weight is at least {round(data.settings.inclusionThreshold)}. Score 1 = exactly due, above 1 = overdue.</p>
      {rows.map((row) => (
        <div className="card plan-row" key={row.id}>
          <div className="row spread">
            <h3 style={{ margin: 0 }}>{row.name}</h3>
            {!row.included && <span className="badge">not scheduled</span>}
          </div>
          {row.id !== RAPID && <WeightLine row={row} />}
          {row.included && (
            <div className="stats">
              <span>{everyText(row.interval!)}</span>
              <span>{round(row.target! * 100)}% of sessions</span>
              <span>
                since last done: <b>{round(row.since!)}</b>
                {row.sinceEdited && ' (edited)'}
              </span>
              <span>score {round(row.score!)}</span>
            </div>
          )}

          {editing?.id === row.id ? (
            <div className="inline-form">
              <label htmlFor="since">Sessions since last done</label>
              <div className="row">
                <input id="since" className="num" inputMode="decimal" autoFocus value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
                <span className="small muted grow">Projection above updates as you type.</span>
              </div>
              <p className="small">
                Next sessions with this change: <ProjectionInline projection={projection} names={names} />
              </p>
              <div className="actions">
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="button" className="primary" disabled={!previewing} onClick={confirmEdit}>
                  Confirm
                </button>
              </div>
            </div>
          ) : (
            <div className="chips" style={{ marginTop: 8 }}>
              {row.included && (
                <button type="button" className="chip" disabled={editing !== null} onClick={() => setEditing({ id: row.id, text: String(round(row.since!)) })}>
                  Edit "Since Last Done"
                </button>
              )}
              {row.id !== RAPID && (
                <button type="button" className="chip" onClick={() => setExpanded(expanded === row.id ? null : row.id)}>
                  {expanded === row.id ? 'Hide Weight Controls' : 'Change Weight'}
                </button>
              )}
            </div>
          )}
          {expanded === row.id && row.id !== RAPID && (
            <div className="inline-form">
              <WeightControls typeId={row.id} />
            </div>
          )}
        </div>
      ))}
    </>
  )
}

export function ProjectionList({
  projection,
  names,
  highlight,
  onCancelQueued,
}: {
  projection: ProjectedSession[]
  names: Map<string, string>
  highlight?: string
  /** When given, queued Deep Analyses get a Cancel button. */
  onCancelQueued?: (sessionId: string) => void
}) {
  return (
    <ol className="projection">
      {projection.map((p, i) => (
        <li key={p.queuedId ?? i} className={p.target === highlight ? 'highlight' : undefined}>
          {names.get(p.target) ?? '?'}
          {p.frozen && <span className="muted small"> (today, fixed)</span>}
          {p.target === DEEP_ANALYSIS && <span className="muted small"> (queued)</span>}
          {p.queuedId && onCancelQueued && (
            <button className="linklike inline" onClick={() => onCancelQueued(p.queuedId!)}>
              Cancel
            </button>
          )}
        </li>
      ))}
    </ol>
  )
}

function ProjectionInline({ projection, names }: { projection: ProjectedSession[]; names: Map<string, string> }) {
  return <span className="muted">{projection.map((p) => names.get(p.target) ?? '?').join(', ')}</span>
}

