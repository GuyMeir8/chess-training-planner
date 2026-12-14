// Weight examples from SPEC.md §5.7 and the rules in §4.
import { describe, expect, it } from 'vitest'
import { computeTargets } from './scheduler'
import { computeWeights, daysBetween, decayFactor } from './weights'
import { DEFAULT_SETTINGS, RAPID } from './types'
import type { TemporaryWeight, TrainingType, WeightEntry } from './types'

function type(id: string, baseWeight = 0, order = 0): TrainingType {
  return { id, name: id, blocks: [], triggers: [], description: '', baseWeight, archived: false, order, createdAt: '2026-01-01' }
}

function entry(date: string, points: number, splits: [string, number][], source: WeightEntry['source'] = 'feedback'): WeightEntry {
  return { id: `${date}-${points}`, source, date, points, splits: splits.map(([trainingTypeId, share]) => ({ trainingTypeId, share })), detail: '' }
}

const settings = { ...DEFAULT_SETTINGS, decayStartDays: 30, decayEndDays: 90 }

describe('§5.7 decay', () => {
  it('X = 30, Y = 90, age 60 days → factor 0.5', () => {
    expect(decayFactor(60, settings)).toBe(0.5)
  })

  it('full weight up to X, zero from Y, and always 1 when decay is off', () => {
    expect(decayFactor(0, settings)).toBe(1)
    expect(decayFactor(30, settings)).toBe(1)
    expect(decayFactor(90, settings)).toBe(0)
    expect(decayFactor(400, settings)).toBe(0)
    expect(decayFactor(400, { ...settings, decayEnabled: false })).toBe(1)
  })

  it('applies to an entry counted from its date', () => {
    expect(daysBetween('2026-01-01', '2026-03-02')).toBe(60)
    const w = computeWeights([type('E')], [entry('2026-01-01', 2, [['E', 1]])], [], settings, '2026-03-02')
    expect(w.get('E')!.effective).toBe(1)
  })
})

describe('§5.7 threshold', () => {
  it('Tactics 3, Endgames 1.5, Openings 0.8 → Openings is not included', () => {
    const targets = computeTargets(
      [
        { id: 'T', weight: 3, order: 0 },
        { id: 'E', weight: 1.5, order: 1 },
        { id: 'O', weight: 0.8, order: 2 },
      ],
      1,
    )
    expect(targets.has('O')).toBe(false)
    expect(targets.get(RAPID)).toBeCloseTo(1 / 3)
    expect(targets.get('T')).toBeCloseTo(4 / 9)
    expect(targets.get('E')).toBeCloseTo(2 / 9)
  })
})

describe('§5.7 negative total', () => {
  it('entries summing below 0 give W = 0', () => {
    const w = computeWeights(
      [type('T')],
      [entry('2026-01-01', 1, [['T', 1]]), entry('2026-01-02', -3, [['T', 1]], 'manual')],
      [],
      settings,
      '2026-01-05',
    )
    expect(w.get('T')!.computed).toBe(0)
    expect(w.get('T')!.effective).toBe(0)
  })
})

describe('weights (§4)', () => {
  it('adds base, feedback with its split, and manual entries separately', () => {
    const w = computeWeights(
      [type('T', 0.5), type('E')],
      [entry('2026-01-01', 1, [['E', 0.8], ['T', 0.2]]), entry('2026-01-01', 2, [['T', 1]], 'manual')],
      [],
      settings,
      '2026-01-01',
    )
    expect(w.get('T')).toMatchObject({ base: 0.5, feedback: 0.2, manual: 2 })
    expect(w.get('T')!.effective).toBeCloseTo(2.7)
    expect(w.get('E')!.effective).toBeCloseTo(0.8)
  })

  it('base weight never decays', () => {
    const w = computeWeights([type('T', 2)], [entry('2025-01-01', 5, [['T', 1]])], [], settings, '2026-01-01')
    expect(w.get('T')!.effective).toBe(2)
  })

  it('ignores archived types and entries dated in the future', () => {
    const archived = { ...type('A'), archived: true }
    const w = computeWeights([type('T'), archived], [entry('2026-02-01', 5, [['T', 1]])], [], settings, '2026-01-01')
    expect(w.has('A')).toBe(false)
    expect(w.get('T')!.effective).toBe(0)
  })

  it('a temporary weight replaces W(t) until its end date, then the computed weight returns', () => {
    const tw: TemporaryWeight = { id: 'tw', trainingTypeId: 'P', value: 6, startsAt: '2026-01-01', endsAt: '2026-01-15' }
    const entries = [entry('2026-01-01', 1, [['P', 1]])]
    expect(computeWeights([type('P')], entries, [tw], settings, '2026-01-15').get('P')!.effective).toBe(6)
    expect(computeWeights([type('P')], entries, [tw], settings, '2026-01-16').get('P')!.effective).toBe(1)
  })

  it('a temporary weight can be ended early', () => {
    const tw: TemporaryWeight = { id: 'tw', trainingTypeId: 'P', value: 6, startsAt: '2026-01-01', endsAt: '2026-01-15', endedEarlyAt: '2026-01-05' }
    expect(computeWeights([type('P')], [], [tw], settings, '2026-01-04').get('P')!.effective).toBe(6)
    expect(computeWeights([type('P')], [], [tw], settings, '2026-01-05').get('P')!.effective).toBe(0)
  })
})
