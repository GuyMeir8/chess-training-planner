// A source of recently played games (SPEC.md §3.6). chess.com is the only one for
// now; a Lichess source could implement the same interface later.

export interface RecentGame {
  /** Unique per source; the game's URL for chess.com. */
  id: string
  url: string
  pgn?: string
  timeControl: string
  /** When the game ended, ISO time. */
  endTime: string
  opponent: string
  colour: 'white' | 'black'
  result: 'win' | 'draw' | 'loss'
  myRating?: number
}

export interface GameSource {
  /** Rapid games that ended at or after `since`, newest first. `force` skips the short cache (Refresh). */
  fetchRecentGames(username: string, since: Date, opts?: { force?: boolean }): Promise<RecentGame[]>
}

/** A failure the screen can explain in one short line. */
export class GameSourceError extends Error {
  readonly kind: 'notFound' | 'rateLimited' | 'offline' | 'other'
  constructor(kind: GameSourceError['kind'], message: string) {
    super(message)
    this.kind = kind
  }
}
