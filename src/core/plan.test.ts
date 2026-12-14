// Feedback splits, Plan rows, projection with a frozen pick, and the Add type draft.
import { describe, expect, it } from 'vitest'
import { feedbackEntry, manualEntryError, splitError } from './feedback'
import { applyTypeDraft, newTypeDraftError, planRows, projectSessions, withLastDone } from './plan'
import type { NewTypeDraft } from './plan'
import type { PlannerData } from './planner'
import { project } from './scheduler'
import { DEFAULT_SETTINGS, RAPID } from './types'
import type { Session, TrainingType, WeightEntry } from './types'

const DATE = '2026-03-01'
let idCounter = 0
const newId = () => `id${idCounter++}`

function type(id: string, baseWeight: number, order: number): TrainingType {
  return { id, name: id, blocks: [], triggers: [], description: '', baseWeight, archived: false, order, createdAt: '2026-01-01' }
}

function done(i: number, target: string): Session {
  const t = `2026-02-01T08:${String(i).padStart(2, '0')}:00Z`
  return target === RAPID
    ? { id: `s${i}`, kind: 'rapid', status: 'done', pickedAt: t, completedAt: t, wasOverride: false }
    : { id: `s${i}`, kind: 'training', trainingTypeId: target, status: 'done', pickedAt: t, completedAt: t, wasOverride: false }
}

function data(types: TrainingType[], sessions: Session[] = [], entries: WeightEntry[] = []): PlannerData {
  return { types, entries, temporaryWeights: [], overrides: [], sessions, settings: { ...DEFAULT_SETTINGS } }
}

const letters = (targets: string[]) => targets.map((t) => (t === RAPID ? 'R' : t)).join(', ')

describe('feedback splits (§3.4)', () => {
  it('a split must add up to 100, with each type once', () => {
    expect(splitError([{ trainingTypeId: 'E', percent: 100 }])).toBeNull()
    expect(splitError([{ trainingTypeId: 'E', percent: 80 }, { trainingTypeId: 'T', percent: 20 }])).toBeNull()
    expect(splitError([])).toMatch(/at least one/)
    expect(splitError([{ trainingTypeId: 'E', percent: 80 }])).toMatch(/80, not 100/)
    expect(splitError([{ trainingTypeId: 'E', percent: 50 }, { trainingTypeId: 'E', percent: 50 }])).toMatch(/twice/)
  })

  it('an item is worth P points divided by the split', () => {
    const e = feedbackEntry(
      { split: [{ trainingTypeId: 'E', percent: 80 }, { trainingTypeId: 'T', percent: 20 }], detail: ' lost a rook ending ', gameIndexes: [1, 0] },
      { id: 'f', date: DATE, points: 1 },
    )
    expect(e.splits).toEqual([
      { trainingTypeId: 'E', share: 0.8 },
      { trainingTypeId: 'T', share: 0.2 },
    ])
    expect(e).toMatchObject({ source: 'feedback', detail: 'lost a rook ending', gameIndexes: [0, 1] })
  })

  it('a manual entry may be negative but not 0', () => {
    const split = [{ trainingTypeId: 'E', percent: 100 }]
    expect(manualEntryError({ points: -2, split, date: DATE, reason: '' })).toBeNull()
    expect(manualEntryError({ points: 0, split, date: DATE, reason: '' })).toMatch(/other than 0/)
  })
})

describe('Plan rows (§7)', () => {
  it('shows weight breakdown, target, interval, since and score; below-threshold types are not scheduled', () => {
    const d = data(
      [type('T', 2, 0), type('E', 0, 1), type('O', 0, 2)],
      [done(0, 'T'), done(1, RAPID)],
      [
        { id: 'f1', source: 'feedback', date: DATE, points: 1, splits: [{ trainingTypeId: 'E', share: 1 }], detail: '' },
        { id: 'm1', source: 'manual', date: DATE, points: 0.5, splits: [{ trainingTypeId: 'O', share: 1 }], detail: '' },
      ],
    )
    const rows = planRows(d, DATE)
    expect(rows.map((r) => r.id)).toEqual([RAPID, 'T', 'E', 'O'])

    const t = rows[1]
    expect(t.weight).toMatchObject({ base: 2, feedback: 0, manual: 0, effective: 2 })
    expect(t.target).toBeCloseTo(4 / 9)
    expect(t.interval).toBeCloseTo(2.25)
    expect(t.since).toBe(2)
    expect(t.score).toBeCloseTo(8 / 9)

    const o = rows[3]
    expect(o.included).toBe(false)
    expect(o.weight?.manual).toBe(0.5)
    expect(o.since).toBeUndefined()
  })
})

describe('projection (§5.5)', () => {
  it('starts with the frozen pick, then continues as the scheduler would', () => {
    const types = [type('T', 2, 0), type('E', 1, 1)]
    const frozen: Session = { id: 'p', kind: 'training', trainingTypeId: 'T', status: 'pending', pickedAt: '2026-03-01T08:00Z', wasOverride: false }
    const projected = projectSessions(data(types, [frozen]), DATE, 6)
    expect(projected[0]).toEqual({ target: 'T', frozen: true })
    expect(letters(projected.map((p) => p.target))).toBe('T, R, E, T, R, T')
  })

  it('a "last done" edit changes the projection (preview before saving)', () => {
    const types = [type('T', 2, 0), type('E', 1, 1)]
    const base = data(types)
    expect(projectSessions(base, DATE, 1)[0].target).toBe('T')
    // "I did Tactics on my own yesterday": since(T) = 1 → Tactics is no longer the most due.
    const { data: preview, override } = withLastDone(base, 'T', 1, { id: 'o', at: 'now', oldValue: 2.25 })
    expect(override).toMatchObject({ target: 'T', sessionsSince: 1, atSessionCount: 0, reason: 'manual', oldValue: 2.25 })
    expect(projectSessions(preview, DATE, 1)[0].target).not.toBe('T')
  })
})

describe('Add type draft (§5.6)', () => {
  const draft = (over: Partial<NewTypeDraft> = {}): NewTypeDraft => ({
    name: 'O',
    blocks: [{ minutes: 55, activity: 'Book' }],
    triggers: [],
    description: '',
    baseWeight: 2,
    manualPoints: 0,
    manualDate: DATE,
    manualReason: '',
    start: { kind: 'dueNow' },
    ...over,
  })

  it('a new type needs a base weight or a manual entry', () => {
    expect(newTypeDraftError(draft({ baseWeight: 0 }), false)).toMatch(/starting weight/)
    expect(newTypeDraftError(draft({ baseWeight: 0, manualPoints: 2 }), false)).toBeNull()
    expect(newTypeDraftError(draft({ baseWeight: 0 }), true)).toBeNull() // restoring: history may carry weight
  })

  it('matches the §5.7 "new type" example: Openings 2, due now, after 40 sessions of Tactics 2, Endgames 1', () => {
    const types = [type('T', 2, 0), type('E', 1, 1)]
    const history = project({ types: types.map((t) => ({ id: t.id, weight: t.baseWeight, order: t.order })), threshold: 1, history: [], overrides: [] }, 40)
    const before = data(types, history.map((t, i) => done(i, t)))

    const result = applyTypeDraft(before, draft(), { typeId: 'O', date: DATE, now: 'now', newId })
    expect(result.override).toMatchObject({ target: 'O', atSessionCount: 40, reason: 'newType' })
    expect(result.override!.sessionsSince).toBeCloseTo(3.75)
    const next = projectSessions(result.data, DATE, 15).map((p) => p.target)
    expect(letters(next)).toBe('O, T, R, E, O, R, T, O, R, T, E, R, O, T, R')
  })

  it('adds the manual entry and temporary boost, and logs the boost', () => {
    const result = applyTypeDraft(data([type('T', 2, 0)]), draft({ baseWeight: 0, manualPoints: 3, manualReason: 'new course', temporary: { value: 6, endsAt: '2026-04-01' } }), {
      typeId: 'P',
      date: DATE,
      now: 'now',
      newId,
    })
    expect(result.type).toMatchObject({ id: 'P', order: 1, archived: false })
    expect(result.entry).toMatchObject({ source: 'manual', points: 3, detail: 'new course', splits: [{ trainingTypeId: 'P', share: 1 }] })
    expect(result.temporaryWeight).toMatchObject({ value: 6, startsAt: DATE, endsAt: '2026-04-01' })
    expect(result.weightChanges).toEqual([expect.objectContaining({ kind: 'temporary', oldValue: 3, newValue: 6 })])
    expect(planRows(result.data, DATE).find((r) => r.id === 'P')?.weight?.effective).toBe(6)
  })

  it('"due in N sessions" and "last done N ago" set since accordingly', () => {
    const d = data([type('T', 2, 0)])
    const dueIn = applyTypeDraft(d, draft({ start: { kind: 'dueIn', sessions: 2 } }), { typeId: 'X', date: DATE, now: 'now', newId })
    // O and T both weight 2 → each target 1/3 → interval 3; due in 2 → since 1.
    expect(dueIn.override!.sessionsSince).toBeCloseTo(1)
    const ago = applyTypeDraft(d, draft({ start: { kind: 'lastDone', sessions: 5 } }), { typeId: 'X', date: DATE, now: 'now', newId })
    expect(ago.override!.sessionsSince).toBe(5)
  })

  it('restoring keeps the type id, order and creation date, and logs a base weight change', () => {
    const archived = { ...type('A', 0, 3), archived: true }
    const result = applyTypeDraft(data([type('T', 2, 0), archived]), draft({ name: 'A', baseWeight: 1 }), { typeId: 'A', existing: archived, date: DATE, now: 'now', newId })
    expect(result.type).toMatchObject({ id: 'A', order: 3, archived: false, createdAt: '2026-01-01' })
    expect(result.override?.reason).toBe('restore')
    expect(result.weightChanges).toEqual([expect.objectContaining({ kind: 'base', oldValue: 0, newValue: 1 })])
    expect(result.data.types.filter((t) => t.id === 'A')).toHaveLength(1)
  })
})
