// Today: SPEC.md §5.4. Shows the frozen pick framed by the session start and end.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { RAPID } from '../core/types'
import type { Session, TrainingType } from '../core/types'
import { db } from '../db/db'
import { getOrCreateTodaySession, replaceTodayPick, skipSession, undoSkip } from '../db/repo'
import { RapidDone, TrainingDone } from './DoneScreens'
import { BlockList } from './editors'

type Mode = 'view' | 'done' | 'other'

export function TodayScreen() {
  // After Done or Skip, the next pick waits until asked for, so it is not frozen too early.
  const [finished, setFinished] = useState<null | { how: 'done' | 'skipped'; id: string }>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rapidDone, setRapidDone] = useState(false)

  useEffect(() => {
    if (finished) return
    let cancelled = false
    getOrCreateTodaySession(db)
      .then((s) => !cancelled && setSessionId(s.id))
      .catch((e: unknown) => !cancelled && setError(String(e)))
    return () => {
      cancelled = true
    }
  }, [finished])

  const session = useLiveQuery(() => (sessionId ? db.sessions.get(sessionId) : undefined), [sessionId])
  const types = useLiveQuery(() => db.trainingTypes.orderBy('order').toArray(), [])
  const frame = useLiveQuery(() => db.getConfig('frame'), [])

  if (error) return <p className="error">Could not load today's session: {error}</p>

  if (finished) {
    return (
      <>
        <h1>Today</h1>
        <div className="card">
          <p>{finished.how === 'done' ? 'Session recorded. Well done.' : 'Skipped. It does not count as a session.'}</p>
          <div className="actions">
            <button className="primary wide" onClick={() => setFinished(null)}>
              Show next session
            </button>
            {finished.how === 'skipped' && (
              <button
                onClick={() =>
                  undoSkip(db, finished.id)
                    .then(() => setFinished(null))
                    .catch((e: unknown) => setError(String(e)))
                }
              >
                Undo skip
              </button>
            )}
          </div>
        </div>
      </>
    )
  }

  if (!session || !types || !frame) return <p className="muted">Loading…</p>

  const finish = (how: 'done' | 'skipped') => {
    setRapidDone(false)
    setSessionId(null)
    setFinished({ how, id: session.id })
  }

  if (rapidDone && session.kind === 'rapid') {
    return <RapidDone session={session} types={types} onBack={() => setRapidDone(false)} onDone={() => finish('done')} />
  }

  return (
    <>
      <h1>Today</h1>
      <div className="card">
        <div className="label">Start</div>
        <div className="pre">{frame.start}</div>
      </div>

      <PickCard session={session} types={types} />

      <div className="card">
        <div className="label">End</div>
        <div className="pre">{frame.end}</div>
      </div>

      <Actions
        session={session}
        types={types}
        onFinished={finish}
        onRapidDone={() => {
          setRapidDone(true)
          window.scrollTo(0, 0)
        }}
      />

      {frame.generalNotes && (
        <div className="card">
          <div className="label">General notes</div>
          <div className="pre small">{frame.generalNotes}</div>
        </div>
      )}

      <WhyThisPick session={session} types={types} />
    </>
  )
}

function PickCard({ session, types }: { session: Session; types: TrainingType[] }) {
  const rapid = useLiveQuery(() => db.getConfig('rapid'), [])
  const deep = useLiveQuery(() => db.getConfig('deepAnalysis'), [])

  let name = ''
  let blocks = rapid?.blocks ?? []
  let description = ''
  if (session.kind === 'rapid') {
    name = 'Rapid'
    description = rapid?.description ?? ''
  } else if (session.kind === 'deepAnalysis') {
    name = 'Deep Analysis'
    blocks = deep?.blocks ?? []
    description = deep?.description ?? ''
  } else {
    const t = types.find((x) => x.id === session.trainingTypeId)
    name = t?.name ?? 'Unknown type'
    blocks = t?.blocks ?? []
    description = t?.description ?? ''
  }

  return (
    <div className="card">
      <div className="row spread">
        <div className="label">Today's session</div>
        {session.wasOverride && <span className="badge">changed by you</span>}
      </div>
      <div className="pick-name">{name}</div>
      <BlockList blocks={blocks} />
      {description && <p className="pre muted">{description}</p>}
    </div>
  )
}

function Actions({
  session,
  types,
  onFinished,
  onRapidDone,
}: {
  session: Session
  types: TrainingType[]
  onFinished: (how: 'done' | 'skipped') => void
  onRapidDone: () => void
}) {
  const [mode, setMode] = useState<Mode>('view')
  const [busy, setBusy] = useState(false)

  const run = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true)
    try {
      await fn()
      after?.()
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'done' && session.kind !== 'rapid') {
    return <TrainingDone session={session} types={types} onBack={() => setMode('view')} onDone={() => onFinished('done')} />
  }

  if (mode === 'other') {
    const current = session.kind === 'rapid' ? RAPID : session.trainingTypeId
    const options = [{ id: RAPID, name: 'Rapid' }, ...types.filter((t) => !t.archived)]
    return (
      <div className="card">
        <h3>Do something else instead</h3>
        <p className="small muted">When you mark it done, it counts for your new choice, not for the original pick.</p>
        {options.map((o) => (
          <div className="list-item" key={o.id}>
            <span className="grow">{o.name}</span>
            <button
              disabled={busy || o.id === current}
              onClick={() => run(() => replaceTodayPick(db, session.id, o.id), () => setMode('view'))}
            >
              {o.id === current ? 'Current' : 'Choose'}
            </button>
          </div>
        ))}
        <button style={{ marginTop: 8 }} onClick={() => setMode('view')}>
          Cancel
        </button>
      </div>
    )
  }

  return (
    <div className="actions" style={{ marginBottom: 12 }}>
      <button className="primary wide" onClick={() => (session.kind === 'rapid' ? onRapidDone() : setMode('done'))}>
        Done
      </button>
      <button className="danger" disabled={busy} onClick={() => run(() => skipSession(db, session.id), () => onFinished('skipped'))}>
        Skip
      </button>
      <button onClick={() => setMode('other')}>Do something else</button>
    </div>
  )
}

/** The numbers the scheduler used for this pick (the session's snapshot, §8). */
function WhyThisPick({ session, types }: { session: Session; types: TrainingType[] }) {
  const snap = session.snapshot
  if (!snap) return null
  const nameOf = (id: string) => (id === RAPID ? 'Rapid' : (types.find((t) => t.id === id)?.name ?? '?'))
  const rows = Object.keys(snap.scores).sort((a, b) => snap.scores[b] - snap.scores[a])
  const ruleText = {
    score: 'highest overdue score',
    noRepeat: 'no repeats (the top score was the previous session)',
    rapidGuarantee: 'Rapid guarantee (neither of the last 2 sessions was Rapid)',
  }[snap.rule]
  return (
    <details className="card small">
      <summary>Why this session?</summary>
      <p>Picked by: {ruleText}.</p>
      <table className="scores">
        <thead>
          <tr>
            <th>Session</th>
            <th>Every ~N</th>
            <th>Since</th>
            <th>Score</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((id) => (
            <tr key={id}>
              <td>{nameOf(id)}</td>
              <td>{(1 / snap.targets[id]).toFixed(1)}</td>
              <td>{snap.since[id].toFixed(1)}</td>
              <td>{snap.scores[id].toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">Only types with weight at or above the threshold are listed. Score 1 = exactly due.</p>
    </details>
  )
}
