// Data layer tests, run against an in-memory IndexedDB.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { stalePick } from '../core/planner'
import { RAPID } from '../core/types'
import { PlannerDb } from './db'
import {
  addType,
  completeSession,
  deleteUnusedType,
  getOrCreateTodaySession,
  isTypeUsed,
  reorderTypes,
  replaceTodayPick,
  setArchived,
  skipSession,
  repickToday,
  loadPlannerData,
  updateType,
} from './repo'
import { ensureSeeded } from './seed'

let db: PlannerDb
let n = 0

beforeEach(async () => {
  db = new PlannerDb(`test-${n++}`)
  await ensureSeeded(db)
})
afterEach(async () => {
  await db.delete()
})

const byName = async (name: string) => (await db.trainingTypes.toArray()).find((t) => t.name === name)!
const day = (d: number) => new Date(Date.UTC(2026, 0, d, 8))

describe('seed data (§9)', () => {
  it('creates the 8 training types in order, all with base weight 0', async () => {
    const types = (await db.trainingTypes.orderBy('order').toArray()).map((t) => [t.name, t.baseWeight])
    expect(types).toEqual([
      ['Opening', 0],
      ['Positional', 0],
      ['Attack', 0],
      ['Defense', 0],
      ['Endgames', 0],
      ['Tactics', 0],
      ['Low Time Play', 0],
      ['Visualization/Calculation', 0],
    ])
    const tactics = await byName('Tactics')
    expect(tactics.blocks.reduce((s, b) => s + b.minutes, 0)).toBe(55)
    expect(tactics.triggers).toHaveLength(2)
  })

  it('creates Rapid, Deep Analysis, the session frame and default settings', async () => {
    expect((await db.getConfig('rapid'))!.blocks.map((b) => b.minutes)).toEqual([3, 40, 12])
    expect((await db.getConfig('deepAnalysis'))!.blocks).toEqual([{ minutes: 55, activity: 'Deeply Analyze Flagged Games' }])
    expect((await db.getConfig('frame'))!.start).toBe('5 minutes for SRS')
    expect((await db.getConfig('settings'))!.inclusionThreshold).toBe(1)
  })

  it('runs only once', async () => {
    await ensureSeeded(db)
    expect(await db.trainingTypes.count()).toBe(8)
  })
})

describe('Today (§5.4)', () => {
  it('with no weights the first pick is Rapid, and it stays frozen', async () => {
    const first = await getOrCreateTodaySession(db, day(1))
    expect(first.kind).toBe('rapid')
    expect(first.status).toBe('pending')
    expect(first.snapshot?.targets[RAPID]).toBe(1)

    // Raising a weight now does not change the frozen pick.
    const endgames = await byName('Endgames')
    await updateType(db, endgames.id, { ...endgames, baseWeight: 5 })
    const again = await getOrCreateTodaySession(db, day(1))
    expect(again.id).toBe(first.id)
    expect(await db.sessions.count()).toBe(1)
  })

  it('done records the session with its note, then the next pick follows the scheduler', async () => {
    const endgames = await byName('Endgames')
    await updateType(db, endgames.id, { ...endgames, baseWeight: 1 })

    const s1 = await getOrCreateTodaySession(db, day(1))
    expect(s1.trainingTypeId).toBe(endgames.id) // only Endgames, weight 1: E, R, E, E, ...
    await completeSession(db, s1.id, '  Two chapters of the book  ', day(1))
    expect(await db.sessions.get(s1.id)).toMatchObject({ status: 'done', note: 'Two chapters of the book' })

    const s2 = await getOrCreateTodaySession(db, day(2))
    expect(s2.kind).toBe('rapid')
  })

  it('a skip is not counted: the next pick is computed fresh as if it never happened', async () => {
    const endgames = await byName('Endgames')
    await updateType(db, endgames.id, { ...endgames, baseWeight: 1 })

    const s1 = await getOrCreateTodaySession(db, day(1))
    await skipSession(db, s1.id, day(1))
    const s2 = await getOrCreateTodaySession(db, day(2))
    expect(s2.id).not.toBe(s1.id)
    expect(s2.trainingTypeId).toBe(endgames.id)
  })

  it('"do something else" replaces the pick and counts as that session', async () => {
    const tactics = await byName('Tactics')
    const s1 = await getOrCreateTodaySession(db, day(1)) // Rapid
    await replaceTodayPick(db, s1.id, tactics.id)
    await completeSession(db, s1.id, undefined, day(1))
    expect(await db.sessions.get(s1.id)).toMatchObject({ kind: 'training', trainingTypeId: tactics.id, wasOverride: true, status: 'done' })
  })
})

describe('refresh after weight changes, and repeated manual choices', () => {
  it('flags a frozen pick that the current weights would no longer make, and re-picks it', async () => {
    const tactics = await byName('Tactics')
    const s1 = await getOrCreateTodaySession(db, day(1)) // Rapid: no type has weight yet
    await completeSession(db, s1.id, undefined, day(1))
    const s2 = await getOrCreateTodaySession(db, day(2)) // Rapid again, still nothing included
    expect(s2.kind).toBe('rapid')
    expect(stalePick(await loadPlannerData(db), '2026-01-02')).toBeNull()

    await updateType(db, tactics.id, { ...tactics, baseWeight: 3 })
    const stale = stalePick(await loadPlannerData(db), '2026-01-02')
    expect(stale).toMatchObject({ current: RAPID, fresh: tactics.id })

    await repickToday(db, s2.id, day(2))
    expect(await db.sessions.get(s2.id)).toMatchObject({ status: 'pending', kind: 'training', trainingTypeId: tactics.id })
    expect(stalePick(await loadPlannerData(db), '2026-01-02')).toBeNull()
  })

  it('never second-guesses a session you chose yourself', async () => {
    const tactics = await byName('Tactics')
    const positional = await byName('Positional')
    const s1 = await getOrCreateTodaySession(db, day(1))
    await replaceTodayPick(db, s1.id, positional.id)
    await updateType(db, tactics.id, { ...tactics, baseWeight: 3 })
    expect(stalePick(await loadPlannerData(db), '2026-01-01')).toBeNull()
  })

  it('the same type can be chosen by hand two sessions in a row, and both count for it', async () => {
    const tactics = await byName('Tactics')
    const positional = await byName('Positional')
    await updateType(db, tactics.id, { ...tactics, baseWeight: 3 })
    await updateType(db, positional.id, { ...positional, baseWeight: 1 })
    for (const d of [1, 2]) {
      const s = await getOrCreateTodaySession(db, day(d))
      await replaceTodayPick(db, s.id, positional.id)
      await completeSession(db, s.id, undefined, day(d))
    }
    const done = (await db.sessions.toArray()).filter((s) => s.status === 'done')
    expect(done.map((s) => s.trainingTypeId)).toEqual([positional.id, positional.id])
  })
})

describe('training types (§3.1)', () => {
  it('adds a type at the end of the order, trimming empty blocks and triggers', async () => {
    const id = await addType(db, {
      name: ' Studies ',
      blocks: [{ minutes: 30, activity: 'Composed studies' }, { minutes: 0, activity: '' }],
      triggers: ['Missed a study-like win', '  '],
      description: '',
      baseWeight: 0,
    })
    const t = (await db.trainingTypes.get(id))!
    expect(t).toMatchObject({ name: 'Studies', order: 8, archived: false, triggers: ['Missed a study-like win'] })
    expect(t.blocks).toHaveLength(1)
  })

  it('logs a base weight change with old and new value', async () => {
    const t = await byName('Positional')
    await updateType(db, t.id, { ...t, baseWeight: 2 })
    await updateType(db, t.id, { ...t, baseWeight: 2, name: 'Positional play' })
    const log = await db.weightChanges.toArray()
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ trainingTypeId: t.id, kind: 'base', oldValue: 0, newValue: 2 })
  })

  it('archived types leave scheduling; restoring brings them back', async () => {
    const t = await byName('Tactics')
    await updateType(db, t.id, { ...t, baseWeight: 3 })
    await setArchived(db, t.id, true)
    const s1 = await getOrCreateTodaySession(db, day(1))
    expect(s1.kind).toBe('rapid') // no active type has weight
    await skipSession(db, s1.id)

    await setArchived(db, t.id, false)
    const s2 = await getOrCreateTodaySession(db, day(2))
    expect(s2.trainingTypeId).toBe(t.id)
  })

  it('only never-used types can be deleted', async () => {
    const unused = await byName('Attack')
    await deleteUnusedType(db, unused.id)
    expect(await db.trainingTypes.get(unused.id)).toBeUndefined()

    const used = await byName('Tactics')
    const s = await getOrCreateTodaySession(db, day(1))
    await replaceTodayPick(db, s.id, used.id)
    expect(await isTypeUsed(db, used.id)).toBe(true)
    await expect(deleteUnusedType(db, used.id)).rejects.toThrow('Archive it instead')
    expect(await db.trainingTypes.get(used.id)).toBeDefined()
  })

  it('reorders active types by drag, leaving archived ones in place', async () => {
    const all = await db.trainingTypes.orderBy('order').toArray()
    const attack = all.find((t) => t.name === 'Attack')!
    await setArchived(db, attack.id, true)
    const active = all.filter((t) => t.id !== attack.id)
    const moved = [active[3], ...active.slice(0, 3), ...active.slice(4)] // drag the 4th to the top
    await reorderTypes(db, moved.map((t) => t.id))
    const after = await db.trainingTypes.orderBy('order').toArray()
    expect(after.filter((t) => !t.archived).map((t) => t.id)).toEqual(moved.map((t) => t.id))
    expect((await db.trainingTypes.get(attack.id))!.order).toBe(attack.order)
    await expect(reorderTypes(db, moved.slice(1).map((t) => t.id))).rejects.toThrow()
  })
})
