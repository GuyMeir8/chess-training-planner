// Today: SPEC.md §5.4 and §3.5. Shows the frozen pick (or a queued Deep Analysis)
// framed by the session start and end.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { RAPID } from '../core/types'
import type { Session, TrainingType } from '../core/types'
import { db } from '../db/db'
import { cancelDeepAnalysis, deepAnalysisInstead } from '../db/deepAnalysis'
import { getOrCreateTodaySession, replaceTodayPick } from '../db/repo'
import { DeepAnalysisDone, FlaggedGamesScreen, LogOtbForm } from './DeepAnalysis'
import { useWaitingGames } from './useWaitingGames'
import { RapidDone, TrainingDone } from './DoneScreens'
import { BlockList } from './editors'

type Mode = 'view' | 'done' | 'other' | 'otb'
/** Screens that take over all of Today. */
type FullScreen = null | 'rapidDone' | 'deepDone' | 'flagged'

export function TodayScreen() {
  // After Done, the next pick waits until asked for, so it is not frozen too early.
  const [finished, setFinished] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [full, setFull] = useState<FullScreen>(null)
  // Bumped when today's session is replaced (Deep analysis instead / cancelled), to load the new one.
  const [reload, setReload] = useState(0)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [full])

  useEffect(() => {
    if (finished) return
    let cancelled = false
    getOrCreateTodaySession(db)
      .then((s) => !cancelled && setSessionId(s.id))
      .catch((e: unknown) => !cancelled && setError(String(e)))
    return () => {
      cancelled = true
    }
  }, [finished, reload])

  const session = useLiveQuery(() => (sessionId ? db.sessions.get(sessionId) : undefined), [sessionId])
  const types = useLiveQuery(() => db.trainingTypes.orderBy('order').toArray(), [])
  const frame = useLiveQuery(() => db.getConfig('frame'), [])

  if (error) return <p className="error">Could not load today's session: {error}</p>

  if (finished) {
    return (
      <>
        <h1>Today</h1>
        <div className="card">
          <p>Session recorded. Well done.</p>
          <button className="primary" onClick={() => setFinished(false)}>
            Show next session
          </button>
        </div>
      </>
    )
  }

  if (!session || !types || !frame) return <p className="muted">Loading…</p>

  const finish = () => {
    setFull(null)
    setSessionId(null)
    setFinished(true)
  }
  const replaced = () => {
    setSessionId(null)
    setReload((n) => n + 1)
  }

  if (full === 'rapidDone' && session.kind === 'rapid') {
    return <RapidDone session={session} types={types} onBack={() => setFull(null)} onDone={finish} />
  }
  if (full === 'deepDone' && session.kind === 'deepAnalysis') {
    return <DeepAnalysisDone session={session} types={types} onBack={() => setFull(null)} onDone={finish} />
  }
  if (full === 'flagged') return <FlaggedGamesScreen onBack={() => setFull(null)} />

  return (
    <>
      <h1>Today</h1>
      <div className="card">
        <div className="label">Start</div>
        <div className="pre">{frame.start}</div>
      </div>

      <PickCard session={session} types={types} />
      <FlaggedLink onOpen={() => setFull('flagged')} />

      <div className="card">
        <div className="label">End</div>
        <div className="pre">{frame.end}</div>
      </div>

      <Actions
        session={session}
        types={types}
        onFinished={finish}
        onReplaced={replaced}
        onFullDone={() => setFull(session.kind === 'rapid' ? 'rapidDone' : 'deepDone')}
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
        {session.wasOverride && session.kind !== 'deepAnalysis' && <span className="badge">changed by you</span>}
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
  onReplaced,
  onFullDone,
}: {
  session: Session
  types: TrainingType[]
  onFinished: () => void
  /** Today's session was swapped for another record (Deep Analysis started or cancelled). */
  onReplaced: () => void
  /** Rapid and Deep Analysis have their own full-screen Done form. */
  onFullDone: () => void
}) {
  const [mode, setMode] = useState<Mode>('view')
  const [busy, setBusy] = useState(false)
  const waiting = useWaitingGames()

  const run = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true)
    try {
      await fn()
      after?.()
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'otb') return <LogOtbForm onClose={() => setMode('view')} />

  if (mode === 'done' && session.kind === 'training') {
    return <TrainingDone session={session} types={types} onBack={() => setMode('view')} onDone={onFinished} />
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

  const done = () => (session.kind === 'training' ? setMode('done') : onFullDone())
  const noGames = waiting !== undefined && waiting.length === 0

  if (session.kind === 'deepAnalysis') {
    return (
      <div className="actions" style={{ marginBottom: 12 }}>
        <button className="primary wide" onClick={done}>
          Done
        </button>
        <button
          disabled={busy}
          onClick={() => {
            if (window.confirm('Cancel this Deep Analysis? Today goes back to the normal schedule.')) {
              void run(() => cancelDeepAnalysis(db, session.id), onReplaced)
            }
          }}
        >
          Cancel deep analysis
        </button>
        <button onClick={() => setMode('otb')}>Log OTB game</button>
      </div>
    )
  }

  return (
    <>
      <div className="actions" style={{ marginBottom: noGames ? 4 : 12 }}>
        <button className="primary wide" onClick={done}>
          Done
        </button>
        <button className="wide" onClick={() => setMode('other')}>
          Do something else
        </button>
        <button disabled={busy} onClick={() => run(async () => void (await deepAnalysisInstead(db)), onReplaced)}>
          Deep analysis instead
        </button>
        <button onClick={() => setMode('otb')}>Log OTB game</button>
      </div>
      {noGames && <p className="small muted" style={{ marginBottom: 12 }}>No flagged games yet.</p>}
    </>
  )
}

/** "Flagged games (N pending)": the backlog is always one tap away (§3.5). */
function FlaggedLink({ onOpen }: { onOpen: () => void }) {
  const waiting = useWaitingGames()
  if (!waiting) return null
  return (
    <button className="linklike" onClick={onOpen}>
      Flagged games ({waiting.length === 0 ? 'none' : waiting.length} pending) ›
    </button>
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
