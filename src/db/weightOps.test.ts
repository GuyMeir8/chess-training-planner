// Phase 3 data operations, run against an in-memory IndexedDB.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { planRows } from '../core/plan'
import { RAPID } from '../core/types'
import { PlannerDb } from './db'
import { getOrCreateTodaySession, loadPlannerData, setArchived, skipSession } from './repo'
import { ensureSeeded } from './seed'
import {
  addManualEntry,
  completeRapidSession,
  completeTrainingSession,
  endTemporaryWeight,
  saveTypeDraft,
  setBaseWeight,
  setLastDone,
  setTemporaryWeight,
} from './weightOps'

let db: PlannerDb
let n = 0
beforeEach(async () => {
  db = new PlannerDb(`ops-${n++}`)
  await ensureSeeded(db)
})
afterEach(async () => {
  await db.delete()
})

const byName = async (name: string) => (await db.trainingTypes.toArray()).find((t) => t.name === name)!
const at = (day: number) => new Date(2026, 2, day, 8) // local time, March 2026
const game = (over = {}) => ({ link: '', note: '', flag: false, ...over })

describe('Rapid Done (§3.4)', () => {
  it('stores what chess.com filled in, and a flagged chess.com game keeps link, PGN, opponent and result', async () => {
    const tactics = await byName('Tactics')
    const s = await getOrCreateTodaySession(db, at(1))
    const fromSource = {
      id: 'u1',
      url: 'https://www.chess.com/game/live/1',
      pgn: '1. e4 e5',
      timeControl: '600+5',
      endTime: '2026-03-01T09:00:00.000Z',
      opponent: 'Rival',
      colour: 'black' as const,
      result: 'loss' as const,
      myRating: 1590,
    }
    await completeRapidSession(
      db,
      s.id,
      {
        games: [game({ link: fromSource.url, result: 'loss', flag: true, fromSource }), game()],
        summary: '',
        ratingAfter: 1590,
        feedback: [{ split: [{ trainingTypeId: tactics.id, percent: 100 }], detail: '', gameIndexes: [] }],
      },
      at(1),
    )
    const saved = (await db.sessions.get(s.id))!
    expect(saved.games![0]).toMatchObject({ source: 'chesscom', link: fromSource.url, pgn: '1. e4 e5', opponent: 'Rival', colour: 'black', myRating: 1590 })
    expect(saved.games![1]).toMatchObject({ source: 'manual' })
    expect(saved.ratingAfter).toBe(1590)
    const [flagged] = await db.flaggedGames.toArray()
    expect(flagged).toMatchObject({ link: fromSource.url, pgn: '1. e4 e5', opponent: 'Rival', result: 'loss' })
  })

  it('needs at least one feedback item', async () => {
    const s = await getOrCreateTodaySession(db, at(1))
    await expect(completeRapidSession(db, s.id, { games: [game(), game()], summary: '', feedback: [] }, at(1))).rejects.toThrow('at least one')
    expect((await db.sessions.get(s.id))!.status).toBe('pending')
  })

  it('records games, rating, summary, feedback entries and flagged games', async () => {
    const endgames = await byName('Endgames')
    const tactics = await byName('Tactics')
    const s = await getOrCreateTodaySession(db, at(1))
    expect(s.kind).toBe('rapid')

    await completeRapidSession(
      db,
      s.id,
      {
        games: [
          game({ link: 'https://www.chess.com/game/live/1', result: 'loss', note: 'Rook ending, should be a draw', flag: true }),
          game({ result: 'win' }),
        ],
        ratingAfter: 1510,
        summary: ' Good day ',
        feedback: [
          { split: [{ trainingTypeId: endgames.id, percent: 100 }], detail: 'Failed to defend or convert an endgame position', gameIndexes: [0] },
          { split: [{ trainingTypeId: endgames.id, percent: 80 }, { trainingTypeId: tactics.id, percent: 20 }], detail: '', gameIndexes: [] },
        ],
      },
      at(1),
    )

    const done = (await db.sessions.get(s.id))!
    expect(done).toMatchObject({ status: 'done', ratingAfter: 1510, note: 'Good day' })
    expect(done.games).toHaveLength(2)
    expect(done.games![0]).toMatchObject({ result: 'loss', link: 'https://www.chess.com/game/live/1', source: 'manual' })

    const entries = await db.weightEntries.toArray()
    expect(entries).toHaveLength(2)
    expect(entries.every((e) => e.source === 'feedback' && e.sessionId === s.id && e.date === '2026-03-01' && e.points === 1)).toBe(true)

    const flagged = await db.flaggedGames.toArray()
    expect(flagged).toHaveLength(1)
    expect(flagged[0]).toMatchObject({ source: 'rapidSession', text: 'Rook ending, should be a draw', status: 'pending', result: 'loss' })
    expect(done.games![0].flaggedGameId).toBe(flagged[0].id)

    // Endgames now has 1.8 points and Tactics 0.2: Endgames is scheduled, Tactics is not.
    const rows = planRows(await loadPlannerData(db), '2026-03-01')
    expect(rows.find((r) => r.id === endgames.id)).toMatchObject({ included: true })
    expect(rows.find((r) => r.id === endgames.id)!.weight!.feedback).toBeCloseTo(1.8)
    expect(rows.find((r) => r.id === tactics.id)).toMatchObject({ included: false })
    expect((await getOrCreateTodaySession(db, at(2))).trainingTypeId).toBe(endgames.id)
  })
})

describe('training Done with a manual entry (§3.4, §4.1)', () => {
  it('links the manual entry to the session, dated today', async () => {
    const positional = await byName('Positional')
    await setBaseWeight(db, positional.id, 1)
    const s = await getOrCreateTodaySession(db, at(3))
    expect(s.trainingTypeId).toBe(positional.id)
    await completeTrainingSession(db, s.id, 'Hard chapter', { points: 2, split: [{ trainingTypeId: positional.id, percent: 100 }], reason: 'Struggled' }, at(3))
    const [entry] = await db.weightEntries.toArray()
    expect(entry).toMatchObject({ source: 'manual', sessionId: s.id, date: '2026-03-03', points: 2, detail: 'Struggled' })
    expect((await db.sessions.get(s.id))!.note).toBe('Hard chapter')
  })
})

describe('manual weight changes (§4.1)', () => {
  it('a manual dated entry can boost or reduce, and decays from its date', async () => {
    const tactics = await byName('Tactics')
    await addManualEntry(db, { points: 3, split: [{ trainingTypeId: tactics.id, percent: 100 }], date: '2026-01-01', reason: 'boost' })
    await addManualEntry(db, { points: -1, split: [{ trainingTypeId: tactics.id, percent: 100 }], date: '2026-03-01', reason: 'enough for now' })
    const data = await loadPlannerData(db)
    // Jan 1 → Mar 2 is 60 days: the +3 is at half strength.
    const row = planRows(data, '2026-03-02').find((r) => r.id === tactics.id)!
    expect(row.weight!.manual).toBeCloseTo(0.5)
  })

  it('a temporary weight replaces the weight until its end date, can be ended early, and is logged', async () => {
    const positional = await byName('Positional')
    await setTemporaryWeight(db, positional.id, 6, '2026-03-15', at(1))
    let data = await loadPlannerData(db)
    expect(planRows(data, '2026-03-15').find((r) => r.id === positional.id)!.weight!.effective).toBe(6)
    expect(planRows(data, '2026-03-16').find((r) => r.id === positional.id)!.weight!.effective).toBe(0)

    const [tw] = await db.temporaryWeights.toArray()
    await endTemporaryWeight(db, tw.id, at(5))
    data = await loadPlannerData(db)
    expect(planRows(data, '2026-03-05').find((r) => r.id === positional.id)!.weight!.effective).toBe(0)
    expect(planRows(data, '2026-03-04').find((r) => r.id === positional.id)!.weight!.effective).toBe(6)

    const log = (await db.weightChanges.toArray()).map((c) => [c.kind, c.oldValue, c.newValue, c.endsAt])
    expect(log).toEqual([
      ['temporary', 0, 6, '2026-03-15'],
      ['temporary', 6, 0, undefined],
    ])
  })

  it('setting a new temporary weight ends the active one', async () => {
    const positional = await byName('Positional')
    await setTemporaryWeight(db, positional.id, 6, '2026-03-15', at(1))
    await setTemporaryWeight(db, positional.id, 2, '2026-03-20', at(3))
    const data = await loadPlannerData(db)
    expect(planRows(data, '2026-03-10').find((r) => r.id === positional.id)!.weight!.effective).toBe(2)
  })

  it('rejects an end date in the past', async () => {
    const positional = await byName('Positional')
    await expect(setTemporaryWeight(db, positional.id, 6, '2026-02-01', at(1))).rejects.toThrow('today or later')
  })

  it('a base weight change is permanent and logged', async () => {
    const attack = await byName('Attack')
    await setBaseWeight(db, attack.id, 1.5)
    expect((await db.trainingTypes.get(attack.id))!.baseWeight).toBe(1.5)
    expect(await db.weightChanges.toArray()).toEqual([expect.objectContaining({ kind: 'base', oldValue: 0, newValue: 1.5 })])
  })
})

describe('"last done" edits (§5.6)', () => {
  it('replaces since(x), logs the old value, and is dropped once x is done', async () => {
    const tactics = await byName('Tactics')
    await setBaseWeight(db, tactics.id, 2)
    await setLastDone(db, tactics.id, 0.5, at(1))
    const [o] = await db.lastDoneOverrides.toArray()
    expect(o).toMatchObject({ target: tactics.id, sessionsSince: 0.5, reason: 'manual', oldValue: 1.5 })

    const rows = planRows(await loadPlannerData(db), '2026-03-01')
    expect(rows.find((r) => r.id === tactics.id)).toMatchObject({ since: 0.5, sinceEdited: true })
  })

  it('works for Rapid too', async () => {
    await setLastDone(db, RAPID, 5, at(1))
    const rows = planRows(await loadPlannerData(db), '2026-03-01')
    expect(rows[0]).toMatchObject({ id: RAPID, since: 5, sinceEdited: true })
  })
})

describe('Add type screen (§5.6)', () => {
  const draft = {
    name: 'Studies',
    blocks: [{ minutes: 55, activity: 'Composed studies' }],
    triggers: ['Missed a study-like win'],
    description: '',
    baseWeight: 2,
    manualPoints: 0,
    manualDate: '2026-03-01',
    manualReason: '',
    start: { kind: 'dueNow' as const },
  }

  it('saves a new type with its starting point; it comes up next', async () => {
    const id = await saveTypeDraft(db, draft, undefined, at(1))
    expect((await db.trainingTypes.get(id))!.order).toBe(8)
    expect(await db.lastDoneOverrides.where('target').equals(id).count()).toBe(1)
    expect((await getOrCreateTodaySession(db, at(1))).trainingTypeId).toBe(id)
  })

  it('refuses a new type with no starting weight', async () => {
    await expect(saveTypeDraft(db, { ...draft, baseWeight: 0 }, undefined, at(1))).rejects.toThrow('starting weight')
  })

  it('restores an archived type through the same screen', async () => {
    const attack = await byName('Attack')
    await setArchived(db, attack.id, true)
    const s = await getOrCreateTodaySession(db, at(1))
    await skipSession(db, s.id, at(1))

    await saveTypeDraft(db, { ...draft, name: 'Attack', baseWeight: 1, start: { kind: 'dueIn', sessions: 1 } }, attack.id, at(2))
    const restored = (await db.trainingTypes.get(attack.id))!
    expect(restored).toMatchObject({ archived: false, baseWeight: 1, order: attack.order })
    const [o] = await db.lastDoneOverrides.toArray()
    expect(o).toMatchObject({ target: attack.id, reason: 'restore', sessionsSince: 0.5 }) // interval 1.5, due in 1
  })
})
