import { useLiveQuery } from 'dexie-react-hooks'
import type { FlaggedGame } from '../core/types'
import { db } from '../db/db'
import { waitingGames } from '../db/deepAnalysis'

/** Flagged games still waiting for analysis, oldest first (live). */
export function useWaitingGames(): FlaggedGame[] | undefined {
  return useLiveQuery(async () => waitingGames(await db.flaggedGames.toArray()), [])
}
