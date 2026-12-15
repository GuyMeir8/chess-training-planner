// Done screens (SPEC.md §3.4): Rapid needs at least one feedback item; a training
// session takes a note and, optionally, a manual weight entry linked to it.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import type { FeedbackDraft } from '../core/feedback'
import { manualEntryError } from '../core/feedback'
import type { Session, TrainingType } from '../core/types'
import { db } from '../db/db'
import { completeRapidSession, completeTrainingSession, rapidDoneError } from '../db/weightOps'
import type { GameDraft } from '../db/weightOps'
import { parseNum } from '../lib/num'
import { FeedbackList } from './FeedbackForm'
import { emptyManualEntry, toManualDraft } from '../lib/manualEntry'
import { ManualEntryFields } from './ManualEntryForm'
import { forgetAllDrafts, useStoredState } from '../lib/storedState'
import { ratingFromCards, toggleRecentGame } from '../lib/assignGames'
import { RecentGames } from './RecentGames'

/** Unsaved input is remembered per session and per what it is (a switch with Do something else starts fresh). */
const draftKey = (s: Session) => `${s.id}:${s.kind}:${s.trainingTypeId ?? ''}`

const emptyGame = (): GameDraft => ({ link: '', note: '', flag: false })

export function RapidDone({ session, types, onBack, onDone }: { session: Session; types: TrainingType[]; onBack: () => void; onDone: () => void }) {
  const settings = useLiveQuery(() => db.getConfig('settings'), [])
  if (!settings) return <p className="muted">Loading…</p>
  return (
    <RapidDoneForm
      session={session}
      types={types}
      gamesPerSession={settings.rapidGamesPerSession}
      username={settings.chessComUsername?.trim() || undefined}
      points={settings.pointsPerFeedback}
      onBack={onBack}
      onDone={onDone}
    />
  )
}

function RapidDoneForm({
  session,
  types,
  gamesPerSession,
  username,
  points,
  onBack,
  onDone,
}: {
  session: Session
  types: TrainingType[]
  gamesPerSession: number
  username?: string
  points: number
  onBack: () => void
  onDone: () => void
}) {
  const key = draftKey(session)
  const [games, setGames] = useStoredState<GameDraft[]>(`${key}:games`, () => Array.from({ length: gamesPerSession }, emptyGame))
  const [ratingText, setRatingText] = useStoredState(`${key}:rating`, '')
  const [summary, setSummary] = useStoredState(`${key}:summary`, '')
  const [feedback, setFeedback] = useStoredState<FeedbackDraft[]>(`${key}:feedback`, [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = types.filter((t) => !t.archived)

  const setGame = (i: number, patch: Partial<GameDraft>) =>
    setGames(
      games.map((g, k) => {
        if (k !== i) return g
        const next = { ...g, ...patch }
        // Editing the link by hand detaches the chess.com game (and its PGN) from this card.
        if (patch.link !== undefined && g.fromSource && patch.link !== g.fromSource.url) delete next.fromSource
        return next
      }),
    )

  // Recent games from chess.com: since the start of the day this session was picked (§3.6).
  const since = new Date(session.pickedAt)
  since.setHours(0, 0, 0, 0)
  const toggleGame = (g: Parameters<typeof toggleRecentGame>[1]) => {
    const next = toggleRecentGame(games, g)
    setGames(next)
    const rating = ratingFromCards(next)
    if (rating !== undefined) setRatingText(String(rating))
  }

  const removeGame = (i: number) => {
    setGames(games.filter((_, k) => k !== i))
    // Keep feedback game tags pointing at the same games.
    setFeedback(feedback.map((f) => ({ ...f, gameIndexes: f.gameIndexes.filter((g) => g !== i).map((g) => (g > i ? g - 1 : g)) })))
  }

  const save = async () => {
    const rating = ratingText.trim() === '' ? undefined : parseNum(ratingText)
    const input = { games, ratingAfter: rating, summary, feedback }
    const e = rapidDoneError(input)
    if (e) return setError(e)
    setBusy(true)
    try {
      await completeRapidSession(db, session.id, input)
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
      <h1>Rapid: Done</h1>

      <h2>Games</h2>
      <RecentGames username={username} since={since} cards={games} onToggle={toggleGame} />
      {games.map((g, i) => (
        <div className="card" key={i}>
          <div className="row spread">
            <h3>Game {i + 1}</h3>
            <button type="button" className="icon danger" aria-label={`Remove game ${i + 1}`} onClick={() => removeGame(i)}>
              ✕
            </button>
          </div>
          {g.fromSource && (
            <p className="small muted" style={{ marginTop: 0 }}>
              From chess.com: vs {g.fromSource.opponent}, {g.fromSource.colour}
              {g.fromSource.pgn ? ', PGN saved' : ''}
            </p>
          )}
          <div className="field">
            <label htmlFor={`link${i}`}>Link (optional)</label>
            <input id={`link${i}`} type="url" inputMode="url" placeholder="https://www.chess.com/game/..." value={g.link} onChange={(e) => setGame(i, { link: e.target.value })} />
          </div>
          <div className="field">
            <label>Result</label>
            <div className="seg-group">
              {(['win', 'draw', 'loss'] as const).map((r) => (
                <button type="button" key={r} className={`seg ${g.result === r ? 'on' : ''}`} onClick={() => setGame(i, { result: g.result === r ? undefined : r })}>
                  {r[0].toUpperCase() + r.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor={`gnote${i}`}>Note (optional)</label>
            <input id={`gnote${i}`} value={g.note} onChange={(e) => setGame(i, { note: e.target.value })} />
          </div>
          <label className="check">
            <input type="checkbox" checked={g.flag} onChange={(e) => setGame(i, { flag: e.target.checked })} />
            Flag for deep analysis
          </label>
        </div>
      ))}
      <button type="button" onClick={() => setGames([...games, emptyGame()])}>
        + Add Game
      </button>

      <h2>Session</h2>
      <div className="card">
        <div className="field">
          <label htmlFor="rating">Rating after (optional)</label>
          <input id="rating" className="num" inputMode="numeric" value={ratingText} onChange={(e) => setRatingText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="summary">Summary (optional)</label>
          <textarea id="summary" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>
      </div>

      <h2>Feedback (At Least One)</h2>
      <div className="card">
        <FeedbackList items={feedback} onChange={setFeedback} types={active} gamesCount={games.length} points={points} persistKey={`${key}:fb`} />
      </div>

      {error && <p className="error">{error}</p>}
      <div className="actions" style={{ marginBottom: 12 }}>
        <button type="button" data-back onClick={onBack}>
          Back
        </button>
        <button type="button" className="primary" disabled={busy || feedback.length === 0} onClick={save}>
          Save as Done
        </button>
      </div>
    </>
  )
}

export function TrainingDone({ session, types, onBack, onDone }: { session: Session; types: TrainingType[]; onBack: () => void; onDone: () => void }) {
  const key = draftKey(session)
  const [note, setNote] = useStoredState(`${key}:note`, '')
  const [adjust, setAdjust] = useStoredState(`${key}:adjust`, false)
  const [manual, setManual] = useStoredState(`${key}:manual`, () => emptyManualEntry(session.trainingTypeId ? [{ trainingTypeId: session.trainingTypeId, percent: 100 }] : []))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const active = types.filter((t) => !t.archived)

  const save = async () => {
    const draft = adjust ? toManualDraft(manual) : undefined
    if (draft) {
      const e = manualEntryError(draft)
      if (e) return setError(e)
    }
    setBusy(true)
    try {
      await completeTrainingSession(db, session.id, note, draft && { points: draft.points, split: draft.split, reason: draft.reason })
      forgetAllDrafts()
      onDone()
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <div className="field">
        <label htmlFor="note">What I did / how it went (optional)</label>
        <textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <label className="check">
        <input type="checkbox" checked={adjust} onChange={(e) => setAdjust(e.target.checked)} />
        Adjust weights after this session
      </label>
      {adjust && (
        <div className="inline-form">
          <ManualEntryFields types={active} value={manual} onChange={setManual} showDate={false} />
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" data-back onClick={onBack}>
          Back
        </button>
        <button type="button" className="primary" disabled={busy} onClick={save}>
          Save as Done
        </button>
      </div>
    </div>
  )
}
