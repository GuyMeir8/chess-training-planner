import { describe, expect, it } from 'vitest'
import { addDays, baseAt, changeLog, feedbackCounts, filterEntries, pastSessions, weightSeries } from './history'
import type { PlannerData } from './planner'
import { DEFAULT_SETTINGS } from './types'
import type { Session, TrainingType, WeightChange, WeightEntry } from './types'

const type = (id: string, baseWeight: number, order: number, createdAt = '2026-01-01T08:00:00'): TrainingType => ({
  id,
  name: id.toUpperCase(),
  blocks: [],
  triggers: [],
  description: '',
  baseWeight,
  archived: false,
  order,
  createdAt,
})
const entry = (id: string, date: string, splits: [string, number][], source: 'feedback' | 'manual' = 'feedback', points = 1): WeightEntry => ({
  id,
  source,
  date,
  points,
  splits: splits.map(([trainingTypeId, share]) => ({ trainingTypeId, share })),
  detail: '',
})
const data = (types: TrainingType[], entries: WeightEntry[] = []): PlannerData => ({
  types,
  entries,
  temporaryWeights: [],
  overrides: [],
  sessions: [],
  settings: DEFAULT_SETTINGS,
})
// Local-time timestamps, so local dates are what they look like.
const at = (date: string, time = '12:00:00') => new Date(`${date}T${time}`).toISOString()

describe('history (§7)', () => {
  it('lists completed sessions newest first, Deep Analysis included, open ones left out', () => {
    const s = (id: string, status: Session['status'], completedAt?: string, kind: Session['kind'] = 'training'): Session => ({
      id,
      kind,
      status,
      pickedAt: '2026-01-01T00:00:00Z',
      completedAt,
      wasOverride: false,
    })
    const list = pastSessions([s('a', 'done', '2026-01-02T10:00:00Z'), s('b', 'pending'), s('c', 'done', '2026-01-03T10:00:00Z', 'deepAnalysis'), s('d', 'queued')])
    expect(list.map((x) => x.id)).toEqual(['c', 'a'])
  })

  it('filters weight entries by type and date range, newest first', () => {
    const entries = [entry('1', '2026-01-05', [['t', 1]]), entry('2', '2026-01-10', [['e', 0.8], ['t', 0.2]]), entry('3', '2026-01-20', [['e', 1]], 'manual')]
    expect(filterEntries(entries, {}).map((e) => e.id)).toEqual(['3', '2', '1'])
    expect(filterEntries(entries, { typeId: 't' }).map((e) => e.id)).toEqual(['2', '1'])
    expect(filterEntries(entries, { from: '2026-01-06', to: '2026-01-20' }).map((e) => e.id)).toEqual(['3', '2'])
  })

  it('counts feedback items per type over 30 / 90 / all days; a split item counts for each type, manual entries not at all', () => {
    const entries = [
      entry('1', '2026-03-30', [['t', 1]]),
      entry('2', '2026-03-01', [['t', 0.5], ['e', 0.5]]),
      entry('3', '2025-12-01', [['e', 1]]),
      entry('4', '2026-03-30', [['e', 1]], 'manual'),
    ]
    const today = '2026-03-31'
    expect(Object.fromEntries(feedbackCounts(entries, today, 30))).toEqual({ t: 1 })
    expect(Object.fromEntries(feedbackCounts(entries, today, 90))).toEqual({ t: 2, e: 1 })
    expect(Object.fromEntries(feedbackCounts(entries, today, null))).toEqual({ t: 2, e: 2 })
  })

  it('merges weight changes and last-done edits into one log, newest first', () => {
    const changes: WeightChange[] = [{ id: 'c1', trainingTypeId: 't', at: '2026-01-02T10:00:00Z', kind: 'base', oldValue: 0, newValue: 2 }]
    const log = changeLog(changes, [
      { id: 'o1', target: 'e', at: '2026-01-03T10:00:00Z', sessionsSince: 4, atSessionCount: 3, reason: 'manual', oldValue: 1 },
    ])
    expect(log.map((l) => [l.kind, l.target, l.oldValue, l.newValue])).toEqual([
      ['lastDone', 'e', 1, 4],
      ['base', 't', 0, 2],
    ])
  })

  it('knows the base weight on a past day by undoing later changes', () => {
    const t = type('t', 3, 0)
    const changes: WeightChange[] = [
      { id: '1', trainingTypeId: 't', at: at('2026-01-10'), kind: 'base', oldValue: 0, newValue: 1 },
      { id: '2', trainingTypeId: 't', at: at('2026-01-20'), kind: 'base', oldValue: 1, newValue: 3 },
    ]
    expect(baseAt(t, changes, '2026-01-09')).toBe(0)
    expect(baseAt(t, changes, '2026-01-10')).toBe(1) // changed that day: the day ends with the new value
    expect(baseAt(t, changes, '2026-01-19')).toBe(1)
    expect(baseAt(t, changes, '2026-01-25')).toBe(3)
  })

  it('draws each type day by day: feedback adds, then decays; nothing before the type existed', () => {
    const settings = { ...DEFAULT_SETTINGS, decayStartDays: 2, decayEndDays: 4 }
    const d = { ...data([type('t', 0, 0), type('n', 1, 1, '2026-01-03T09:00:00')], [entry('1', '2026-01-02', [['t', 1]], 'feedback', 2)]), settings }
    const { dates, series } = weightSeries(d, [], '2026-01-01', '2026-01-07')
    expect(dates).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-06', '2026-01-07'])
    // Entry on the 2nd: full for 2 days of age, then linear to 0 at 4 days.
    expect(series[0].values).toEqual([0, 2, 2, 2, 1, 0, 0])
    expect(series[1].values).toEqual([null, null, 1, 1, 1, 1, 1])
  })

  it('adds days across month ends', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})
