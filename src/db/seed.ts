// First-run data: SPEC.md §9. All types start with base weight 0.
import { DEFAULT_SETTINGS } from '../core/types'
import type { Block, TrainingType } from '../core/types'
import { isoNow } from '../lib/dates'
import { newId } from '../lib/id'
import type { PlannerDb } from './db'

const b = (minutes: number, activity: string): Block => ({ minutes, activity })

const SEED_TYPES: { name: string; blocks: Block[]; triggers: string[] }[] = [
  {
    name: 'Opening',
    blocks: [b(10, 'Review the Line Deeply'), b(20, 'Review Model Game from the Line'), b(20, 'Rapid Game from Line'), b(5, 'Analysis')],
    triggers: ['Out of the opening in a poor position', "Decent position out of the opening, but don't understand how to play it"],
  },
  { name: 'Positional', blocks: [b(55, 'Work with Book')], triggers: ['Clear lack of positional understanding in middlegame'] },
  { name: 'Attack', blocks: [b(55, 'Work with Book')], triggers: ['Attack that should have won either fizzled out or never came to be'] },
  { name: 'Defense', blocks: [b(55, 'Work with Book')], triggers: ['Failed to defend against an attack, let an attack become too strong'] },
  { name: 'Endgames', blocks: [b(55, 'Work with Book')], triggers: ['Failed to defend or convert an endgame position'] },
  {
    name: 'Tactics',
    blocks: [b(9, 'Puzzle Rush'), b(16, 'TacticOrNot'), b(30, 'Deeper Tactics')],
    triggers: ['Failed to see a winning tactic for myself', "Failed to see opponent's tactic"],
  },
  {
    name: 'Low Time Play',
    blocks: [b(15, 'TacticOrNot'), b(30, 'Blitz'), b(10, 'Analysis')],
    triggers: ['Played poorly when low on clock (beyond what is reasonable)'],
  },
  {
    name: 'Visualization/Calculation',
    blocks: [
      b(5, 'Square Location'),
      b(5, 'Bishop Path'),
      b(5, 'Knight Path'),
      b(5, 'Position Retention'),
      b(10, 'Deeper Tactics'),
      b(20, 'Blindfold Rapid Game'),
      b(5, 'Analysis'),
    ],
    triggers: [
      "Didn't visualize a position, which led to misses",
      'Poor calculation (inability to see far enough ahead)',
      'Calculation skills are too slow',
    ],
  },
]

/** Writes the seed data if this database has never been seeded. Safe to call on every start. */
export async function ensureSeeded(db: PlannerDb): Promise<void> {
  await db.transaction('rw', db.config, db.trainingTypes, async () => {
    if (await db.getConfig('seededAt')) return
    const now = isoNow()

    const types: TrainingType[] = SEED_TYPES.map((t, order) => ({
      id: newId(),
      name: t.name,
      blocks: t.blocks,
      triggers: t.triggers,
      description: '',
      baseWeight: 0,
      archived: false,
      order,
      createdAt: now,
    }))
    await db.trainingTypes.bulkAdd(types)

    await db.setConfig('settings', { ...DEFAULT_SETTINGS })
    await db.setConfig('rapid', {
      blocks: [b(3, 'Puzzle Rush'), b(40, '2 Rapid Games'), b(12, 'Analysis')],
      description: '',
    })
    await db.setConfig('deepAnalysis', {
      blocks: [b(55, 'Deeply Analyze Flagged Games')],
      description: 'After serious OTB rated games, or when I want to further analyse Rapids',
    })
    await db.setConfig('frame', {
      start: '5 minutes for SRS',
      end: 'Record the results and thoughts',
      generalNotes: 'All Rapid games are 10+5, Blitz is 3+2',
    })
    await db.setConfig('seededAt', now)
  })
}
