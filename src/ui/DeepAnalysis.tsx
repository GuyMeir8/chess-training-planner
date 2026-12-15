// Deep Analysis screens (SPEC.md §3.5): Log OTB game, the flagged games list and
// the Done form (games worked on, notes per game, optional feedback).
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import type { FeedbackDraft } from '../core/feedback'
import type { FlaggedGame, Session, TrainingType } from '../core/types'
import { db } from '../db/db'
import { completeDeepAnalysis, deepAnalysisDoneError, editFlaggedGame, logOtbGame, otbError, unflagGame } from '../db/deepAnalysis'
import type { AnalysedGameDraft } from '../db/deepAnalysis'
import { askConfirm } from '../lib/confirm'
import { isoDate } from '../lib/dates'
import { forgetAllDrafts, useStoredState } from '../lib/storedState'
import { FeedbackList } from './FeedbackForm'
import { useWaitingGames } from './useWaitingGames'

const RESULT_TEXT = { win: 'Win', draw: 'Draw', loss: 'Loss' } as const
const STATUS_TEXT = { pending: 'pending', partial: 'partly analysed', analysed: 'analysed' } as const

// ---------- Log OTB game ----------

/** Minimal on purpose: one text field and a date. The aim is 20 seconds on a tired evening. */
export function LogOtbForm({ onClose }: { onClose: () => void }) {
  const [text, setText] = useStoredState('otb:text', '')
  const [date, setDate] = useStoredState('otb:date', isoDate())
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  if (saved) {
    return (
      <div className="card">
        <p>Saved and flagged for deep analysis.</p>
        <button className="primary" onClick={onClose}>
          OK
        </button>
      </div>
    )
  }

  const save = async () => {
    const draft = { text, date }
    const e = otbError(draft)
    if (e) return setError(e)
    await logOtbGame(db, draft)
    setText('')
    setDate(isoDate())
    setSaved(true)
  }

  return (
    <div className="card">
      <h3>Log OTB Game</h3>
      <div className="field">
        <label htmlFor="otb-text">The game, and what to look at</label>
        <textarea
          id="otb-text"
          placeholder="R3 vs Cohen, lost. Look at the move-25 sacrifice"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="otb-date">Date</label>
        <input id="otb-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button data-back onClick={onClose}>Cancel</button>
        <button className="primary" onClick={save}>
          Save
        </button>
      </div>
    </div>
  )
}

// ---------- The flagged games list ----------

export function GameHeader({ game }: { game: FlaggedGame }) {
  return (
    <div className="row spread">
      <span className="small muted">
        {game.date} · {game.source === 'otb' ? 'OTB' : 'Rapid'}
        {game.result && ` · ${RESULT_TEXT[game.result]}`}
        {game.opponent && ` vs ${game.opponent}`}
      </span>
      {game.status !== 'pending' && <span className="badge">{STATUS_TEXT[game.status]}</span>}
    </div>
  )
}

function EarlierNotes({ game }: { game: FlaggedGame }) {
  if (game.analysisNotes.length === 0) return null
  return (
    <details className="small">
      <summary>Earlier Analysis Notes ({game.analysisNotes.length})</summary>
      {game.analysisNotes.map((n, i) => (
        <div key={i} style={{ marginTop: 6 }}>
          <div className="muted">{n.date}</div>
          <div className="pre">{n.text}</div>
        </div>
      ))}
    </details>
  )
}

export function FlaggedGamesScreen({ onBack }: { onBack: () => void }) {
  const games = useWaitingGames()
  const [logging, setLogging] = useState(false)
  const [editing, setEditing] = useState<{ id: string; text: string; date: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!games) return <p className="muted">Loading…</p>

  const remove = async (g: FlaggedGame) => {
    const ok = await askConfirm({
      title: 'Remove this game from the list?',
      message: 'Use this for a game flagged by mistake.',
      confirmLabel: 'Remove',
      danger: true,
    })
    if (!ok) return
    await unflagGame(db, g.id).catch((e: unknown) => setError(String(e)))
  }

  const saveEdit = async () => {
    if (!editing) return
    try {
      await editFlaggedGame(db, editing.id, { text: editing.text, date: editing.date })
      setEditing(null)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <>
      <h1>Flagged Games</h1>
      <p className="small muted">Waiting for deep analysis, oldest first. Analysed games will be in History.</p>

      {logging ? (
        <LogOtbForm onClose={() => setLogging(false)} />
      ) : (
        <button style={{ marginBottom: 12 }} onClick={() => setLogging(true)}>
          + Log OTB Game
        </button>
      )}

      {games.length === 0 && <p className="muted">No flagged games.</p>}
      {games.map((g) =>
        editing?.id === g.id ? (
          <div className="card" key={g.id}>
            <div className="field">
              <label htmlFor="edit-text">Text</label>
              <textarea id="edit-text" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="edit-date">Date</label>
              <input id="edit-date" type="date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} />
            </div>
            {error && <p className="error">{error}</p>}
            <div className="actions">
              <button onClick={() => setEditing(null)}>Cancel</button>
              <button className="primary" onClick={saveEdit}>
                Save
              </button>
            </div>
          </div>
        ) : (
          <div className="card" key={g.id}>
            <GameHeader game={g} />
            <div className="pre" style={{ margin: '6px 0' }}>
              {g.text}
            </div>
            {g.link && (
              <a href={g.link} target="_blank" rel="noreferrer" className="small">
                Open game
              </a>
            )}
            <EarlierNotes game={g} />
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <button onClick={() => setEditing({ id: g.id, text: g.text, date: g.date })}>Edit</button>
              {g.analysisNotes.length === 0 && (
                <button className="danger" onClick={() => remove(g)}>
                  Remove
                </button>
              )}
            </div>
          </div>
        ),
      )}
      {error && !editing && <p className="error">{error}</p>}

      <button data-back style={{ marginBottom: 12 }} onClick={onBack}>
        Back
      </button>
    </>
  )
}

// ---------- Done ----------

export function DeepAnalysisDone({
  session,
  types,
  onBack,
  onDone,
}: {
  session: Session
  types: TrainingType[]
  onBack: () => void
  onDone: () => void
}) {
  const games = useWaitingGames()
  const settings = useLiveQuery(() => db.getConfig('settings'), [])
  const key = `${session.id}:deepAnalysis`
  const [chosen, setChosen] = useStoredState<AnalysedGameDraft[]>(`${key}:games`, [])
  const [feedback, setFeedback] = useStoredState<FeedbackDraft[]>(`${key}:feedback`, [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!games || !settings) return <p className="muted">Loading…</p>
  const active = types.filter((t) => !t.archived)
  // Ignore any remembered choice for a game that has since left the list.
  const picks = chosen.filter((c) => games.some((g) => g.id === c.gameId))
  const pickOf = (id: string) => picks.find((c) => c.gameId === id)
  const setPick = (id: string, patch: Partial<AnalysedGameDraft> | null) =>
    setChosen(
      patch === null
        ? picks.filter((c) => c.gameId !== id)
        : pickOf(id)
          ? picks.map((c) => (c.gameId === id ? { ...c, ...patch } : c))
          : [...picks, { gameId: id, status: 'analysed', notes: '', ...patch }],
    )

  const save = async () => {
    const input = { games: picks, feedback }
    const e = deepAnalysisDoneError(input)
    if (e) return setError(e)
    setBusy(true)
    try {
      await completeDeepAnalysis(db, session.id, input)
      forgetAllDrafts()
      onDone()
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1>Deep Analysis: Done</h1>

      <h2>Games I Worked On</h2>
      {games.length === 0 && <p className="muted">No flagged games. You can still save, with or without feedback.</p>}
      {games.map((g) => {
        const pick = pickOf(g.id)
        return (
          <div className={`card ${pick ? 'preview' : ''}`} key={g.id}>
            <GameHeader game={g} />
            <div className="pre" style={{ margin: '6px 0' }}>
              {g.text}
            </div>
            <label className="check">
              <input type="checkbox" checked={pick !== undefined} onChange={(e) => setPick(g.id, e.target.checked ? {} : null)} />
              Worked on this game
            </label>
            {pick && (
              <>
                <div className="field">
                  <label>Status after this session</label>
                  <div className="seg-group">
                    <button type="button" className={`seg ${pick.status === 'partial' ? 'on' : ''}`} onClick={() => setPick(g.id, { status: 'partial' })}>
                      Partly Analysed
                    </button>
                    <button type="button" className={`seg ${pick.status === 'analysed' ? 'on' : ''}`} onClick={() => setPick(g.id, { status: 'analysed' })}>
                      Analysed
                    </button>
                  </div>
                </div>
                <EarlierNotes game={g} />
                <div className="field">
                  <label htmlFor={`notes-${g.id}`}>Analysis notes</label>
                  <textarea
                    id={`notes-${g.id}`}
                    className="roomy"
                    value={pick.notes}
                    onChange={(e) => setPick(g.id, { notes: e.target.value })}
                  />
                </div>
              </>
            )}
          </div>
        )
      })}

      <h2>Feedback (Optional)</h2>
      <div className="card">
        <p className="small muted">Adjust weights from what the analysis showed. Dated today.</p>
        <FeedbackList
          items={feedback}
          onChange={setFeedback}
          types={active}
          gamesCount={0}
          points={settings.pointsPerFeedback}
          persistKey={`${key}:fb`}
          startOpen={false}
        />
      </div>

      {error && <p className="error">{error}</p>}
      <div className="actions" style={{ marginBottom: 12 }}>
        <button type="button" data-back onClick={onBack}>
          Back
        </button>
        <button type="button" className="primary" disabled={busy} onClick={save}>
          Save as Done
        </button>
      </div>
    </>
  )
}
