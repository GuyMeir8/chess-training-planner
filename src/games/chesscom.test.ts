import { describe, expect, it } from 'vitest'
import { monthsToFetch, monthUrl, parseGames, recentFrom } from './chesscom'

const player = (username: string, result: string, rating = 1500) => ({ username, result, rating })
const game = (over: Record<string, unknown>) => ({
  url: 'https://www.chess.com/game/live/1',
  pgn: '[Event "Live Chess"]',
  time_control: '600+5',
  time_class: 'rapid',
  rules: 'chess',
  end_time: 1765800000, // 2025-12-15T12:00:00Z
  white: player('GuyM', 'win', 1612),
  black: player('Opponent', 'resigned', 1580),
  ...over,
})

describe('chess.com game source (§3.6)', () => {
  it('reads my side of each rapid game, ignoring other time classes and variants', () => {
    const json = {
      games: [
        game({}),
        game({ url: 'u2', white: player('Rival', 'win'), black: player('guym', 'checkmated', 1601) }),
        game({ url: 'u3', white: player('guym', 'agreed', 1605), black: player('X', 'agreed') }),
        game({ url: 'u4', time_class: 'blitz' }),
        game({ url: 'u5', rules: 'chess960' }),
        game({ url: 'u6', white: player('a', 'win'), black: player('b', 'timeout') }), // not my game
      ],
    }
    const games = parseGames(json, ' GuyM ')
    expect(games.map((g) => [g.url, g.colour, g.result, g.opponent, g.myRating])).toEqual([
      ['https://www.chess.com/game/live/1', 'white', 'win', 'Opponent', 1612],
      ['u2', 'black', 'loss', 'Rival', 1601],
      ['u3', 'white', 'draw', 'X', 1605],
    ])
    expect(games[0]).toMatchObject({ timeControl: '600+5', endTime: '2025-12-15T12:00:00.000Z', pgn: '[Event "Live Chess"]' })
  })

  it('maps every chess.com draw code to a draw', () => {
    for (const code of ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']) {
      const [g] = parseGames({ games: [game({ white: player('me', code) })] }, 'me')
      expect(g.result).toBe('draw')
    }
  })

  it('keeps games since the session date, newest first, without duplicates', () => {
    const at = (iso: string, id: string) => ({ id, url: id, timeControl: '600+5', endTime: iso, opponent: 'x', colour: 'white' as const, result: 'win' as const })
    const nov = [at('2025-11-30T22:00:00.000Z', 'old'), at('2025-12-01T09:00:00.000Z', 'a')]
    const dec = [at('2025-12-01T09:00:00.000Z', 'a'), at('2025-12-01T10:00:00.000Z', 'b')]
    expect(recentFrom([nov, dec], new Date('2025-12-01T00:00:00Z')).map((g) => g.id)).toEqual(['b', 'a'])
  })

  it('fetches the previous month too when the session started in it, or in the first days of a month', () => {
    expect(monthsToFetch(new Date(2026, 11, 10), new Date(2026, 11, 15))).toEqual([{ year: 2026, month: 12 }])
    expect(monthsToFetch(new Date(2026, 11, 2), new Date(2026, 11, 2))).toEqual([
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
    ])
    expect(monthsToFetch(new Date(2025, 11, 31), new Date(2026, 0, 10))).toEqual([
      { year: 2025, month: 12 },
      { year: 2026, month: 1 },
    ])
  })

  it('builds the month URL with a lower-case username and a two-digit month', () => {
    expect(monthUrl(' GuyM ', 2026, 3)).toBe('https://api.chess.com/pub/player/guym/games/2026/03')
  })
})
