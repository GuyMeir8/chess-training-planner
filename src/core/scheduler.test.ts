// The worked examples of SPEC.md §5.7, plus a few checks of the rules behind them.
// Type ids are single letters so sequences read like the spec. 'rapid' prints as 'R'.
import { describe, expect, it } from 'vitest'
import {
  computeTargets,
  historyFromSessions,
  makeOverride,
  pickNext,
  project,
  sessionsSince,
  startingPointToSince,
} from './scheduler'
import type { SchedulerInput, TypeWeight } from './scheduler'
import { resolveToday } from './today'
import { RAPID } from './types'
import type { ScheduleTarget, Session } from './types'

/** [id, weight] pairs; order = position in the list. */
function typesOf(weights: [string, number][]): TypeWeight[] {
  return weights.map(([id, weight], order) => ({ id, weight, order }))
}

function input(weights: [string, number][], history: ScheduleTarget[] = []): SchedulerInput {
  return { types: typesOf(weights), threshold: 1, history, overrides: [] }
}

const letters = (picks: ScheduleTarget[]) => picks.map((p) => (p === RAPID ? 'R' : p)).join(', ')

describe('§5.7 sequences (first 15 picks)', () => {
  it('no weights: all Rapid', () => {
    expect(letters(project(input([]), 15))).toBe(Array(15).fill('R').join(', '))
  })

  it('only Endgames, weight 1', () => {
    expect(letters(project(input([['E', 1]]), 15))).toBe('E, R, E, E, R, E, E, R, E, E, R, E, E, R, E')
  })

  it('only Endgames, weight 7 (same sequence)', () => {
    expect(letters(project(input([['E', 7]]), 15))).toBe('E, R, E, E, R, E, E, R, E, E, R, E, E, R, E')
  })

  it('Tactics 4, Endgames 2, Calculation 2, Openings 1', () => {
    const picks = project(
      input([
        ['T', 4],
        ['E', 2],
        ['C', 2],
        ['O', 1],
      ]),
      15,
    )
    expect(letters(picks)).toBe('R, T, E, R, C, T, R, O, T, R, E, C, R, T, R')
  })

  it('Tactics 2, Endgames 1', () => {
    const picks = project(
      input([
        ['T', 2],
        ['E', 1],
      ]),
      15,
    )
    expect(letters(picks)).toBe('T, R, E, T, R, T, E, R, T, R, T, E, R, T, R')
  })

  it('new type: Openings 2 added "due now" after 40 sessions of Tactics 2, Endgames 1', () => {
    const before = input([
      ['T', 2],
      ['E', 1],
    ])
    const history = project(before, 40)

    const types = typesOf([
      ['T', 2],
      ['E', 1],
      ['O', 2],
    ])
    const target = computeTargets(types, 1).get('O')!
    const since = startingPointToSince({ kind: 'dueNow' }, 1 / target)
    const override = makeOverride('o1', 'O', since, history.length, '2026-12-14T08:00:00Z', 'newType')

    const picks = project({ types, threshold: 1, history, overrides: [override] }, 15)
    expect(letters(picks)).toBe('O, T, R, E, O, R, T, O, R, T, E, R, O, T, R')
  })
})

describe('§5.7 long-run check', () => {
  const weights: [string, number][] = [
    ['Opening', 3],
    ['Positional', 4],
    ['Attack', 2],
    ['Defense', 2],
    ['Endgames', 3],
    ['Tactics', 5],
    ['Visualization', 1],
    ['LowTime', 0.5],
  ]
  const all = project(input(weights), 360)
  const measured = all.slice(60) // 300 sessions after 60 warm-up sessions

  /** Positions (in the full sequence) of each pick of `id` inside the measured window. */
  const positions = (id: string) => all.map((p, i) => (p === id && i >= 60 ? i : -1)).filter((i) => i >= 0)
  const gaps = (id: string) => {
    const pos = positions(id)
    return pos.slice(1).map((p, i) => p - pos[i])
  }

  it('Low Time Play (below threshold) never comes up', () => {
    expect(all).not.toContain('LowTime')
  })

  it.each([
    [RAPID, 3],
    ['Tactics', 6],
    ['Positional', 7.5],
    ['Opening', 10],
    ['Endgames', 10],
    ['Attack', 15],
    ['Defense', 15],
    ['Visualization', 30],
  ])('%s appears every %d sessions', (id, interval) => {
    const count = measured.filter((p) => p === id).length
    expect(count).toBe(300 / interval)
    const g = gaps(id)
    const average = g.reduce((a, b) => a + b, 0) / g.length
    expect(average).toBeCloseTo(interval, 0)
  })

  it("Visualization's gaps are always exactly 30", () => {
    const g = gaps('Visualization')
    expect(g.length).toBeGreaterThan(0)
    expect(g.every((x) => x === 30)).toBe(true)
  })
})

describe('§5.7 Deep Analysis is invisible', () => {
  it('Deep Analysis sessions after picks 5 and 9 change nothing', () => {
    const types = typesOf([
      ['T', 2],
      ['E', 1],
    ])
    const sessions: Session[] = []
    let clock = 0
    const stamp = () => new Date(Date.UTC(2026, 0, 1) + clock++ * 60_000).toISOString()
    const addDone = (kind: Session['kind'], trainingTypeId?: string) => {
      const t = stamp()
      sessions.push({
        id: `s${sessions.length}`,
        kind,
        trainingTypeId,
        status: 'done',
        pickedAt: t,
        completedAt: t,
        wasOverride: false,
      })
    }

    const picks: ScheduleTarget[] = []
    for (let i = 1; i <= 15; i++) {
      const { pick } = pickNext({ types, threshold: 1, history: historyFromSessions(sessions), overrides: [] })
      picks.push(pick)
      if (pick === RAPID) addDone('rapid')
      else addDone('training', pick)
      if (i === 5 || i === 9) addDone('deepAnalysis')
    }

    expect(sessions.filter((s) => s.kind === 'deepAnalysis')).toHaveLength(2)
    expect(letters(picks)).toBe('T, R, E, T, R, T, E, R, T, R, T, E, R, T, R')
  })

  it('skipped sessions are not counted either', () => {
    const skipped: Session = { id: 'x', kind: 'training', trainingTypeId: 'T', status: 'skipped', pickedAt: 'a', wasOverride: false }
    const done: Session = { id: 'y', kind: 'rapid', status: 'done', pickedAt: 'b', completedAt: 'b', wasOverride: false }
    expect(historyFromSessions([skipped, done])).toEqual([RAPID])
  })
})

describe('§5.7 queue order', () => {
  it('2 queued Deep Analyses come before the frozen Endgames, then the scheduler picks Endgames again', () => {
    const types = typesOf([
      ['T', 2],
      ['E', 1],
    ])
    const history: ScheduleTarget[] = ['T', RAPID] // with this history, the scheduler picks Endgames
    expect(pickNext({ types, threshold: 1, history, overrides: [] }).pick).toBe('E')

    let sessions: Session[] = [
      { id: 's1', kind: 'training', trainingTypeId: 'T', status: 'done', pickedAt: '2026-01-01T08:00Z', completedAt: '2026-01-01T09:00Z', wasOverride: false },
      { id: 's2', kind: 'rapid', status: 'done', pickedAt: '2026-01-02T08:00Z', completedAt: '2026-01-02T09:00Z', wasOverride: false },
      { id: 'frozen', kind: 'training', trainingTypeId: 'E', status: 'pending', pickedAt: '2026-01-03T08:00Z', wasOverride: false },
      { id: 'da1', kind: 'deepAnalysis', status: 'queued', pickedAt: '2026-01-03T10:00Z', wasOverride: false },
      { id: 'da2', kind: 'deepAnalysis', status: 'queued', pickedAt: '2026-01-03T10:01Z', wasOverride: false },
    ]
    const shown: string[] = []

    // Simulate the Today screen: show, then mark done, three times.
    for (let day = 4; day <= 6; day++) {
      const view = resolveToday(sessions)
      const doneAt = `2026-01-0${day}T09:00Z`
      if (view.kind === 'queued') {
        if (view.displaced) sessions = sessions.filter((s) => s.id !== view.displaced!.id) // not recorded
        shown.push('DA')
        sessions = sessions.map((s) => (s.id === view.session.id ? { ...s, status: 'done', completedAt: doneAt } : s))
      } else if (view.kind === 'frozen') {
        shown.push(view.session.trainingTypeId ?? RAPID)
      } else {
        const { pick } = pickNext({ types, threshold: 1, history: historyFromSessions(sessions), overrides: [] })
        shown.push(pick === RAPID ? 'R' : pick)
      }
    }
    expect(shown).toEqual(['DA', 'DA', 'E'])
  })
})

describe('scheduler rules', () => {
  it('since(x) is 1 when x was the most recent session', () => {
    expect(sessionsSince('T', ['E', 'T'], [], 99)).toBe(1)
    expect(sessionsSince('E', ['E', 'T'], [], 99)).toBe(2)
  })

  it('never done and no override → since = ideal interval (due now)', () => {
    expect(sessionsSince('T', [], [], 7.5)).toBe(7.5)
  })

  it('a manual "last done" override grows with each session and is dropped once done', () => {
    const o = makeOverride('m', 'T', 4, 2, 'now', 'manual')
    expect(sessionsSince('T', ['T', 'R'], [o], 6)).toBe(4)
    expect(sessionsSince('T', ['T', 'R', 'E'], [o], 6)).toBe(5)
    expect(sessionsSince('T', ['T', 'R', 'E', 'T'], [o], 6)).toBe(1)
  })

  it('starting points', () => {
    expect(startingPointToSince({ kind: 'dueNow' }, 10)).toBe(10)
    expect(startingPointToSince({ kind: 'dueIn', sessions: 3 }, 10)).toBe(7)
    expect(startingPointToSince({ kind: 'lastDone', sessions: 2 }, 10)).toBe(2)
  })

  it('Rapid guarantee does not apply with fewer than 2 sessions of history', () => {
    // Without the guarantee, E (target 2/3) wins the first pick.
    expect(pickNext(input([['E', 1]], [])).pick).toBe('E')
  })

  it('snapshot records why the pick was made', () => {
    const { snapshot } = pickNext(input([['E', 1]], ['E', 'E']))
    expect(snapshot.rule).toBe('rapidGuarantee')
    expect(snapshot.targets[RAPID]).toBeCloseTo(1 / 3)
  })
})
