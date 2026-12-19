// Today: SPEC.md §5.4 and §3.5. Shows the frozen pick (or a queued Deep Analysis)
// framed by the session start and end.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { RAPID } from '../core/types'
import type { Session, TrainingType } from '../core/types'
import { db } from '../db/db'
import { cancelDeepAnalysis, deepAnalysisInstead } from '../db/deepAnalysis'
import { getOrCreateTodaySession, keepTodayPick, replaceTodayPick } from '../db/repo'
import { pendingConflict } from '../core/today'
import { waitForFirstSync } from '../sync/service'
import { DeepAnalysisDone, FlaggedGamesScreen, LogOtbForm } from './DeepAnalysis'
import { useWaitingGames } from './useWaitingGames'
import { askConfirm } from '../lib/confirm'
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

  // null once loaded: the session was deleted, e.g. replaced on another device (sync).
  const session = useLiveQuery(async () => (sessionId ? ((await db.sessions.get(sessionId)) ?? null) : undefined), [sessionId])
  const gone = session === null

  useEffect(() => {
    if (finished) return
    let cancelled = false
    // With sync on, let the other device's latest data arrive first, so this one
    // doesn't make its own pick when there already is one.
    waitForFirstSync()
      .then(() => getOrCreateTodaySession(db))
      .then((s) => !cancelled && setSessionId(s.id))
      .catch((e: unknown) => !cancelled && setError(String(e)))
    return () => {
      cancelled = true
    }
  }, [finished, reload, gone])

  // Two open picks: both devices picked while they couldn't sync.
  const conflict = useLiveQuery(async () => pendingConflict(await db.sessions.toArray()), [])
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
            Show Next Session
          </button>
        </div>
      </>
    )
  }

  if (conflict && types) return <PickConflict sessions={conflict} types={types} onKept={(id) => setSessionId(id)} />

  if (!session || !types || !frame) return <p className="muted">Loading…</p>

  // Marked done on another device while this screen was open.
  if (session.status === 'done' && full === null) {
    return (
      <>
        <h1>Today</h1>
        <div className="card">
          <p>Today's session was recorded on your other device.</p>
          <button
            className="primary"
            onClick={() => {
              setSessionId(null)
              setReload((n) => n + 1)
            }}
          >
            Show Next Session
          </button>
        </div>
      </>
    )
  }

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
        onOpenFlagged={() => setFull('flagged')}
      />

      {frame.generalNotes && (
        <div className="card">
          <div className="label">General Notes</div>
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
        <div className="label">Today's Session</div>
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
  onOpenFlagged,
}: {
  session: Session
  types: TrainingType[]
  onFinished: () => void
  /** Today's session was swapped for another record (Deep Analysis started or cancelled). */
  onReplaced: () => void
  /** Rapid and Deep Analysis have their own full-screen Done form. */
  onFullDone: () => void
  onOpenFlagged: () => void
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
  const startDeepAnalysis = () => run(async () => void (await deepAnalysisInstead(db)), onReplaced)

  if (mode === 'done' && session.kind === 'training') {
    return <TrainingDone session={session} types={types} onBack={() => setMode('view')} onDone={onFinished} />
  }

  if (mode === 'other') {
    const current = session.kind === 'rapid' ? RAPID : session.trainingTypeId
    const options = [{ id: RAPID, name: 'Rapid' }, ...types.filter((t) => !t.archived)]
    return (
      <div className="card">
        <h3>Switch to Another Session</h3>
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
        <div className="list-item">
          <div className="grow">
            <div>Deep Analysis</div>
            <div className="small muted">Doesn't count for any type; today's pick stays due.</div>
          </div>
          <button disabled={busy} onClick={startDeepAnalysis}>
            Choose
          </button>
        </div>
        <button data-back style={{ marginTop: 8 }} onClick={() => setMode('view')}>
          Cancel
        </button>
      </div>
    )
  }

  const isDeep = session.kind === 'deepAnalysis'
  return (
    <>
      <div className="actions" style={{ marginBottom: 12 }}>
        <button className="primary wide" onClick={() => (session.kind === 'training' ? setMode('done') : onFullDone())}>
          Done
        </button>
        {isDeep ? (
          <button
            className="wide"
            disabled={busy}
            onClick={async () => {
              const ok = await askConfirm({
                title: 'Cancel this Deep Analysis?',
                message: 'Today goes back to the normal schedule.',
                confirmLabel: 'Cancel It',
                cancelLabel: 'Keep It',
                danger: true,
              })
              if (ok) await run(() => cancelDeepAnalysis(db, session.id), onReplaced)
            }}
          >
            Cancel Deep Analysis
          </button>
        ) : (
          <button className="wide" onClick={() => setMode('other')}>
            Switch Session
          </button>
        )}
      </div>

      <DeepAnalysisCard
        logging={mode === 'otb'}
        onLog={() => setMode(mode === 'otb' ? 'view' : 'otb')}
        onOpenFlagged={onOpenFlagged}
        onStart={isDeep ? undefined : startDeepAnalysis}
        busy={busy}
      />
    </>
  )
}

/** Everything Deep Analysis on Today (§3.5): the backlog one tap away, Log OTB game, and starting one. */
function DeepAnalysisCard({
  logging,
  onLog,
  onOpenFlagged,
  onStart,
  busy,
}: {
  logging: boolean
  onLog: () => void
  onOpenFlagged: () => void
  /** Missing when today's session already is a Deep Analysis. */
  onStart?: () => void
  busy: boolean
}) {
  const waiting = useWaitingGames()
  if (logging) return <LogOtbForm onClose={onLog} />
  const count = waiting?.length ?? 0
  return (
    <div className="card">
      <div className="label">Deep Analysis</div>
      <button className="linklike" onClick={onOpenFlagged}>
        Flagged Games ({count === 0 ? 'None' : count} Pending) ›
      </button>
      <div className="actions">
        {onStart && (
          <button disabled={busy} onClick={onStart}>
            Deep Analysis Instead
          </button>
        )}
        <button className={onStart ? undefined : 'wide'} onClick={onLog}>
          Log OTB Game
        </button>
      </div>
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
      <summary>Why This Session?</summary>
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

/** Both devices picked today's session before they could sync: the user keeps one (SPEC.md §12, sync). */
function PickConflict({ sessions, types, onKept }: { sessions: Session[]; types: TrainingType[]; onKept: (id: string) => void }) {
  const name = (s: Session) =>
    s.kind === 'rapid' ? 'Rapid' : s.kind === 'deepAnalysis' ? 'Deep Analysis' : (types.find((t) => t.id === s.trainingTypeId)?.name ?? 'Unknown type')
  const when = (s: Session) => new Date(s.pickedAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <h1>Today</h1>
      <div className="card">
        <h3>Two Sessions Were Picked</h3>
        <p className="small muted">
          Your devices each picked today's session while they couldn't sync. Keep one; the other is dropped on both devices and isn't counted.
        </p>
        {sessions.map((s) => (
          <div className="list-item" key={s.id}>
            <div className="grow">
              <div>{name(s)}</div>
              <div className="small muted">
                Picked {when(s)}
                {s.wasOverride ? ' · changed by you' : ''}
              </div>
            </div>
            <button
              className="primary"
              onClick={async () => {
                await keepTodayPick(db, s.id)
                onKept(s.id)
              }}
            >
              Keep {name(s)}
            </button>
          </div>
        ))}
      </div>
    </>
  )
}
