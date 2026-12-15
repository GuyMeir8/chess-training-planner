// "Recent games" on the Rapid Done screen (SPEC.md §3.6): my rapid games from
// chess.com since the session's date, newest first. Tap one to fill a game card.
// Manual entry always works: errors show one short line and the cards stay usable.
import { useEffect, useState } from 'react'
import { chessComSource } from '../games/chesscom'
import { GameSourceError } from '../games/source'
import type { RecentGame } from '../games/source'
import type { GameDraft } from '../db/weightOps'

const RESULT = { win: 'Win', draw: 'Draw', loss: 'Loss' } as const

/** "600+5" → "10+5"; leaves anything unusual as it is. */
function timeControlText(tc: string): string {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc)
  if (!m) return tc
  const base = Number(m[1])
  return `${base % 60 === 0 ? base / 60 : `${base}s`}+${m[2] ?? 0}`
}

function endText(iso: string): string {
  const d = new Date(iso)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`
}

export function RecentGames({
  username,
  since,
  cards,
  onToggle,
}: {
  username?: string
  since: Date
  cards: GameDraft[]
  onToggle: (game: RecentGame) => void
}) {
  const [games, setGames] = useState<RecentGame[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [refreshes, setRefreshes] = useState(0)
  const sinceMs = since.getTime()

  useEffect(() => {
    if (!username) return
    let cancelled = false
    // Kick off the request; its result arrives asynchronously.
    const run = async () => {
      setLoading(true)
      setError(null)
      try {
        const list = await chessComSource.fetchRecentGames(username, new Date(sinceMs), { force: refreshes > 0 })
        if (!cancelled) setGames(list)
      } catch (e) {
        if (!cancelled) setError(e instanceof GameSourceError ? e.message : "Couldn't load games from chess.com. Fill them in by hand.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [username, sinceMs, refreshes])

  if (!username) {
    return <p className="small muted">Add your chess.com username in Settings to pick games from a list instead of pasting links.</p>
  }

  const cardOf = (g: RecentGame) => cards.findIndex((c) => c.fromSource?.id === g.id)

  return (
    <div className="card">
      <div className="row spread">
        <h3 style={{ margin: 0 }}>Recent Games</h3>
        <button className="icon" disabled={loading} onClick={() => setRefreshes((n) => n + 1)}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
      {!error && games && games.length === 0 && (
        <p className="small muted">No rapid games on chess.com since this session started. New games can take a few minutes to appear: try Refresh.</p>
      )}
      {games && games.length > 0 && <p className="small muted">Tap a game to fill the next empty card. Tap again to take it off.</p>}
      {games?.map((g) => {
        const at = cardOf(g)
        return (
          <button key={g.id} className={`recent-game ${at >= 0 ? 'on' : ''}`} onClick={() => onToggle(g)}>
            <span className="grow">
              <span>vs {g.opponent}</span>
              <span className="small muted">
                {' '}
                · {g.colour === 'white' ? 'White' : 'Black'} · {RESULT[g.result]} · {timeControlText(g.timeControl)} · {endText(g.endTime)}
              </span>
            </span>
            {at >= 0 && <span className="badge">Game {at + 1}</span>}
          </button>
        )
      })}
    </div>
  )
}
