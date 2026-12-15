// Tapping a recent chess.com game fills the next empty game card (SPEC.md §3.6).
import type { RecentGame } from '../games/source'
import type { GameDraft } from '../db/weightOps'

/** A card is empty when it has no link and no chess.com game yet. Notes and flags don't count. */
const isEmpty = (g: GameDraft) => !g.link.trim() && !g.fromSource

/**
 * Assign `game` to the next empty card, or add a card if all are full. Tapping a game
 * that's already assigned takes it back off its card (the card keeps your note and flag).
 */
export function toggleRecentGame(cards: GameDraft[], game: RecentGame): GameDraft[] {
  const at = cards.findIndex((c) => c.fromSource?.id === game.id)
  if (at >= 0) {
    return cards.map((c, i) => (i === at ? { link: '', note: c.note, flag: c.flag } : c))
  }
  const filled: GameDraft = { link: game.url, note: '', flag: false, result: game.result, fromSource: game }
  const free = cards.findIndex(isEmpty)
  if (free < 0) return [...cards, filled]
  return cards.map((c, i) => (i === free ? { ...c, link: game.url, result: game.result, fromSource: game } : c))
}

/** Rating after = my rating in the newest assigned game, if any has one. */
export function ratingFromCards(cards: GameDraft[]): number | undefined {
  const rated = cards
    .map((c) => c.fromSource)
    .filter((g): g is RecentGame => g?.myRating !== undefined)
    .sort((a, b) => (a.endTime < b.endTime ? 1 : -1))
  return rated[0]?.myRating
}
