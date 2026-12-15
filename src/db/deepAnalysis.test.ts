// Deep Analysis (SPEC.md §3.5), run against an in-memory IndexedDB.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { projectSessions } from '../core/plan'
import { DEEP_ANALYSIS, RAPID } from '../core/types'
import { PlannerDb } from './db'
import {
  cancelDeepAnalysis,
  completeDeepAnalysis,
  deepAnalysisInstead,
  editFlaggedGame,
  logOtbGame,
  queueDeepAnalysis,
  unflagGame,
  waitingGames,
} from './deepAnalysis'
import { completeSession, getOrCreateTodaySession, loadPlannerData, updateType } from './repo'
import { ensureSeeded } from './seed'
import { completeRapidSession } from './weightOps'

let db: PlannerDb
let n = 0
beforeEach(async () => {
  db = new PlannerDb(`da-${n++}`)
  await ensureSeeded(db)
})
afterEach(async () => {
  await db.delete()
})

const byName = async (name: string) => (await db.trainingTypes.toArray()).find((t) => t.name === name)!
const at = (day: number, hour = 8) => new Date(2026, 3, day, hour) // local time, April 2026
const targetOf = (s: { kind: string; trainingTypeId?: string }) => (s.kind === 'rapid' ? RAPID : s.trainingTypeId)

describe('flagged games backlog', () => {
  it('Log OTB game flags a game with its text and date; empty text is refused', async () => {
    await expect(logOtbGame(db, { text: '  ', date: '2026-04-01' })).rejects.toThrow()
    const id = await logOtbGame(db, { text: ' R3 vs Cohen, lost. Move-25 sacrifice ', date: '2026-04-01' })
    expect(await db.flaggedGames.get(id)).toMatchObject({ source: 'otb', text: 'R3 vs Cohen, lost. Move-25 sacrifice', date: '2026-04-01', status: 'pending' })
  })

  it('lists waiting games oldest first, leaving out analysed ones', async () => {
    const b = await logOtbGame(db, { text: 'B', date: '2026-04-05' })
    const a = await logOtbGame(db, { text: 'A', date: '2026-04-02' })
    const c = await logOtbGame(db, { text: 'C', date: '2026-04-03' })
    await db.flaggedGames.update(c, { status: 'analysed' })
    expect(waitingGames(await db.flaggedGames.toArray()).map((g) => g.id)).toEqual([a, b])
  })

  it('edits and unflags a game; a Rapid game stays in its session, unflagged', async () => {
    const tactics = await byName('Tactics')
    const s = await getOrCreateTodaySession(db, at(1)) // Rapid
    await completeRapidSession(
      db,
      s.id,
      { games: [{ link: '', note: 'Blundered a fork', flag: true }], summary: '', feedback: [{ split: [{ trainingTypeId: tactics.id, percent: 100 }], detail: '', gameIndexes: [] }] },
      at(1),
    )
    const [flagged] = await db.flaggedGames.toArray()
    await editFlaggedGame(db, flagged.id, { text: 'Missed a fork on move 18', date: flagged.date })
    expect((await db.flaggedGames.get(flagged.id))!.text).toBe('Missed a fork on move 18')

    await unflagGame(db, flagged.id)
    expect(await db.flaggedGames.count()).toBe(0)
    expect((await db.sessions.get(s.id))!.games![0]).toMatchObject({ note: 'Blundered a fork', flaggedGameId: undefined })
  })
})

describe('starting a Deep Analysis', () => {
  it('"instead" replaces the frozen pick, which is not recorded and comes back afterwards', async () => {
    const pick = await getOrCreateTodaySession(db, at(1))
    const da = await deepAnalysisInstead(db, at(1, 9))
    expect(await db.sessions.get(pick.id)).toBeUndefined()
    expect((await getOrCreateTodaySession(db, at(1, 10))).id).toBe(da.id)

    await completeDeepAnalysis(db, da.id, { games: [], feedback: [] }, at(1, 11))
    const next = await getOrCreateTodaySession(db, at(2))
    expect(targetOf(next)).toBe(targetOf(pick))
  })

  it('queued ones come first on Today and in the projection, in press order, and can be cancelled', async () => {
    const frozen = await getOrCreateTodaySession(db, at(1))
    const q1 = await queueDeepAnalysis(db, at(1, 9))
    const q2 = await queueDeepAnalysis(db, at(1, 9)) // same moment: still after q1

    const projection = projectSessions(await loadPlannerData(db), '2026-04-01', 5)
    expect(projection.slice(0, 2)).toEqual([
      { target: DEEP_ANALYSIS, frozen: false, queuedId: q1.id },
      { target: DEEP_ANALYSIS, frozen: false, queuedId: q2.id },
    ])
    expect(projection[2].target).toBe(targetOf(frozen)) // picked again afresh, not "fixed"
    expect(projection[2].frozen).toBe(false)

    expect((await getOrCreateTodaySession(db, at(1, 10))).id).toBe(q1.id)
    await cancelDeepAnalysis(db, q1.id)
    expect((await getOrCreateTodaySession(db, at(1, 11))).id).toBe(q2.id)
  })

  it('"instead" is refused when a Deep Analysis is already up next', async () => {
    await queueDeepAnalysis(db, at(1))
    await expect(deepAnalysisInstead(db, at(1))).rejects.toThrow()
  })
})

describe('finishing a Deep Analysis', () => {
  it('sets statuses and appends notes, so two sessions on one game keep both', async () => {
    const g = await logOtbGame(db, { text: 'Club game', date: '2026-04-01' })
    const da1 = await deepAnalysisInstead(db, at(2))
    await completeDeepAnalysis(db, da1.id, { games: [{ gameId: g, status: 'partial', notes: 'Opening: 12.Nd5 was better' }], feedback: [] }, at(2))
    const da2 = await deepAnalysisInstead(db, at(3))
    await completeDeepAnalysis(db, da2.id, { games: [{ gameId: g, status: 'analysed', notes: 'Endgame: wrong rook' }], feedback: [] }, at(3))

    const game = (await db.flaggedGames.get(g))!
    expect(game.status).toBe('analysed')
    expect(game.analysisNotes.map((x) => [x.sessionId, x.date, x.text])).toEqual([
      [da1.id, '2026-04-02', 'Opening: 12.Nd5 was better'],
      [da2.id, '2026-04-03', 'Endgame: wrong rook'],
    ])
    expect((await db.sessions.get(da2.id))!).toMatchObject({ status: 'done', analysedGameIds: [g] })
  })

  it('optional feedback is dated the day of the analysis and linked to it', async () => {
    const endgames = await byName('Endgames')
    const da = await deepAnalysisInstead(db, at(4))
    await completeDeepAnalysis(
      db,
      da.id,
      { games: [], feedback: [{ split: [{ trainingTypeId: endgames.id, percent: 100 }], detail: 'Rook endings', gameIndexes: [] }] },
      at(4),
    )
    const [entry] = await db.weightEntries.toArray()
    expect(entry).toMatchObject({ source: 'feedback', sessionId: da.id, date: '2026-04-04', points: 1 })
  })

  it('is invisible to the scheduler: the queue resumes exactly where it was', async () => {
    const endgames = await byName('Endgames')
    await updateType(db, endgames.id, { ...endgames, baseWeight: 1 }) // only Endgames: E, R, E, E, R, ...
    const order: (string | undefined)[] = []
    for (let d = 1; d <= 3; d++) {
      const s = await getOrCreateTodaySession(db, at(d))
      order.push(targetOf(s))
      await completeSession(db, s.id, undefined, at(d))
      if (d === 2) {
        const da = await deepAnalysisInstead(db, at(d, 12))
        await completeDeepAnalysis(db, da.id, { games: [], feedback: [] }, at(d, 13))
      }
    }
    expect(order).toEqual([endgames.id, RAPID, endgames.id])
  })
})
