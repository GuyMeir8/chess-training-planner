import { describe, expect, it } from 'vitest'
import type { GameDraft } from '../db/weightOps'
import type { RecentGame } from '../games/source'
import { ratingFromCards, toggleRecentGame } from './assignGames'

const recent = (id: string, endTime: string, myRating?: number): RecentGame => ({
  id,
  url: `https://www.chess.com/game/live/${id}`,
  timeControl: '600+5',
  endTime,
  opponent: `opp${id}`,
  colour: 'white',
  result: 'loss',
  myRating,
})
const empty = (): GameDraft => ({ link: '', note: '', flag: false })

describe('assigning recent games to cards (§3.6)', () => {
  it('fills the next empty card, keeping a note already typed there, then adds a card when all are full', () => {
    let cards: GameDraft[] = [{ ...empty(), note: 'Tilted', flag: true }, empty()]
    cards = toggleRecentGame(cards, recent('1', '2026-12-15T10:00:00Z', 1600))
    expect(cards[0]).toMatchObject({ link: 'https://www.chess.com/game/live/1', result: 'loss', note: 'Tilted', flag: true })
    cards = toggleRecentGame(cards, recent('2', '2026-12-15T11:00:00Z', 1590))
    cards = toggleRecentGame(cards, recent('3', '2026-12-15T09:00:00Z', 1610))
    expect(cards).toHaveLength(3)
    expect(cards.map((c) => c.fromSource?.id)).toEqual(['1', '2', '3'])
  })

  it('skips a card with a pasted link', () => {
    const cards = toggleRecentGame([{ ...empty(), link: 'https://lichess.org/abc' }, empty()], recent('1', '2026-12-15T10:00:00Z'))
    expect(cards[1].fromSource?.id).toBe('1')
  })

  it('tapping an assigned game again takes it off its card, keeping note and flag', () => {
    const g = recent('1', '2026-12-15T10:00:00Z')
    const once = toggleRecentGame([{ ...empty(), note: 'n', flag: true }], g)
    expect(toggleRecentGame(once, g)).toEqual([{ link: '', note: 'n', flag: true }])
  })

  it('rating after comes from the newest assigned game', () => {
    let cards = [empty(), empty()]
    expect(ratingFromCards(cards)).toBeUndefined()
    cards = toggleRecentGame(cards, recent('late', '2026-12-15T11:00:00Z', 1590))
    cards = toggleRecentGame(cards, recent('early', '2026-12-15T10:00:00Z', 1600))
    expect(ratingFromCards(cards)).toBe(1590)
  })
})
