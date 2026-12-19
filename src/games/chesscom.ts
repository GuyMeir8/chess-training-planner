// chess.com's free, read-only Published-Data API (SPEC.md §3.6). No login or token,
// only the username. On Android, Capacitor's native HTTP takes over fetch, which
// avoids CORS; in the browser chess.com allows the request directly.
import { Capacitor } from '@capacitor/core'
import { GameSourceError } from './source'
import type { GameSource, RecentGame } from './source'

const API = 'https://api.chess.com/pub/player'
const CACHE_MS = 60_000
/** Give up after this long, so the list never hangs (busy accounts' months can be over 1 MB). */
const TIMEOUT_MS = 30_000
/** Sent where the platform allows it (not from a browser), as chess.com asks. No personal details. */
const USER_AGENT = 'ChessTrainingPlanner/0.1 (personal training app)'

/** chess.com result codes that mean a draw; 'win' is a win; anything else is a loss. */
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])

interface ApiPlayer {
  username: string
  rating?: number
  result: string
}
interface ApiGame {
  url: string
  pgn?: string
  time_control: string
  time_class: string
  end_time: number
  rules?: string
  white: ApiPlayer
  black: ApiPlayer
}

/** The months to fetch: the current one, plus the previous one when `since` falls in it or it's the 1st–3rd. */
export function monthsToFetch(since: Date, now: Date): { year: number; month: number }[] {
  const current = { year: now.getFullYear(), month: now.getMonth() + 1 }
  const prev = current.month === 1 ? { year: current.year - 1, month: 12 } : { year: current.year, month: current.month - 1 }
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
  return since < startOfMonth || now.getDate() <= 3 ? [prev, current] : [current]
}

export function monthUrl(username: string, year: number, month: number): string {
  return `${API}/${encodeURIComponent(username.trim().toLowerCase())}/games/${year}/${String(month).padStart(2, '0')}`
}

/** My rapid games from one month's response, from my side of the board. */
export function parseGames(json: { games?: ApiGame[] }, username: string): RecentGame[] {
  const me = username.trim().toLowerCase()
  const out: RecentGame[] = []
  for (const g of json.games ?? []) {
    if (g.time_class !== 'rapid' || (g.rules && g.rules !== 'chess')) continue
    const white = g.white.username.toLowerCase() === me
    const black = g.black.username.toLowerCase() === me
    if (!white && !black) continue
    const mine = white ? g.white : g.black
    const theirs = white ? g.black : g.white
    out.push({
      id: g.url,
      url: g.url,
      pgn: g.pgn,
      timeControl: g.time_control,
      endTime: new Date(g.end_time * 1000).toISOString(),
      opponent: theirs.username,
      colour: white ? 'white' : 'black',
      result: mine.result === 'win' ? 'win' : DRAWS.has(mine.result) ? 'draw' : 'loss',
      myRating: mine.rating,
    })
  }
  return out
}

/** Rapid games ended at or after `since`, newest first, without duplicates. */
export function recentFrom(months: RecentGame[][], since: Date): RecentGame[] {
  const byId = new Map<string, RecentGame>()
  for (const g of months.flat()) if (new Date(g.endTime) >= since) byId.set(g.id, g)
  return [...byId.values()].sort((a, b) => (a.endTime < b.endTime ? 1 : -1))
}

/**
 * GET a URL. On Android it goes through the phone's native HTTP (no CORS limits,
 * and chess.com gets a User-Agent). That's done per request rather than by letting
 * Capacitor take over every fetch, which would also capture Firebase's connection.
 */
async function httpGet(url: string, signal: AbortSignal): Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }> {
  if (!Capacitor.isNativePlatform()) return fetch(url, { signal })
  const { CapacitorHttp } = await import('@capacitor/core')
  const r = await Promise.race([
    CapacitorHttp.get({ url, headers: { 'User-Agent': USER_AGENT }, connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS }),
    new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('timeout')))),
  ])
  const data = typeof r.data === 'string' ? (JSON.parse(r.data || '{}') as unknown) : (r.data as unknown)
  return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => data }
}

const cache = new Map<string, { at: number; json: { games?: ApiGame[] } }>()

async function fetchMonth(url: string, force: boolean): Promise<{ games?: ApiGame[] }> {
  const hit = cache.get(url)
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.json
  let res: { status: number; ok: boolean; json: () => Promise<unknown> }
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  try {
    res = await httpGet(url, abort.signal)
  } catch {
    if (abort.signal.aborted) throw new GameSourceError('offline', "chess.com didn't answer. Check the username in Settings, try Refresh, or fill in the games by hand.")
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new GameSourceError('offline', "You're offline. Fill in the games by hand, or try Refresh later.")
    }
    // In a browser, chess.com's "no such player" reply can't be read, so it looks like this.
    throw new GameSourceError('other', "Couldn't load games from chess.com. Check the username in Settings, or fill in the games by hand.")
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 404) throw new GameSourceError('notFound', 'chess.com has no player with that username. Check it in Settings.')
  if (res.status === 429) throw new GameSourceError('rateLimited', 'chess.com asked us to slow down. Try Refresh in a minute.')
  if (!res.ok) throw new GameSourceError('other', `chess.com answered with an error (${res.status}). Fill in the games by hand.`)
  const json = (await res.json()) as { games?: ApiGame[] }
  cache.set(url, { at: Date.now(), json })
  return json
}

export const chessComSource: GameSource = {
  async fetchRecentGames(username, since, opts) {
    const months = monthsToFetch(since, new Date())
    const responses = await Promise.all(months.map((m) => fetchMonth(monthUrl(username, m.year, m.month), opts?.force ?? false)))
    return recentFrom(
      responses.map((json) => parseGames(json, username)),
      since,
    )
  },
}
