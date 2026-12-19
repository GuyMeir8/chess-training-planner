// Local storage (IndexedDB through Dexie). Tables follow SPEC.md §8.
import { Dexie } from 'dexie'
import type { EntityTable } from 'dexie'
import type {
  DeepAnalysisConfig,
  FlaggedGame,
  LastDoneOverride,
  RapidConfig,
  Session,
  SessionFrame,
  Settings,
  TemporaryWeight,
  TrainingType,
  WeightChange,
  WeightEntry,
} from '../core/types'

/** Single-value records, stored in the `config` table by key. */
export interface ConfigValues {
  settings: Settings
  rapid: RapidConfig
  deepAnalysis: DeepAnalysisConfig
  frame: SessionFrame
  /** Set once the seed data has been written. */
  seededAt: string
}
export type ConfigKey = keyof ConfigValues

/** Sync bookkeeping (src/sync): the last synced copy of each record, and who is signed in. Never synced or backed up itself. */
export interface SyncMetaRow {
  /** `table/id`, or `@uid` for the account this device last synced with. */
  key: string
  json: string
}

interface ConfigRow {
  key: ConfigKey
  value: unknown
}

export class PlannerDb extends Dexie {
  trainingTypes!: EntityTable<TrainingType, 'id'>
  sessions!: EntityTable<Session, 'id'>
  weightEntries!: EntityTable<WeightEntry, 'id'>
  temporaryWeights!: EntityTable<TemporaryWeight, 'id'>
  weightChanges!: EntityTable<WeightChange, 'id'>
  lastDoneOverrides!: EntityTable<LastDoneOverride, 'id'>
  flaggedGames!: EntityTable<FlaggedGame, 'id'>
  config!: EntityTable<ConfigRow, 'key'>
  syncMeta!: EntityTable<SyncMetaRow, 'key'>

  constructor(name = 'chess-training-planner') {
    super(name)
    // Only indexed fields are listed here; every other field is stored too.
    this.version(1).stores({
      trainingTypes: 'id, order',
      sessions: 'id, status, pickedAt, completedAt, trainingTypeId',
      weightEntries: 'id, date, sessionId',
      temporaryWeights: 'id, trainingTypeId',
      weightChanges: 'id, trainingTypeId, at',
      lastDoneOverrides: 'id, target',
      flaggedGames: 'id, status, date',
      config: 'key',
    })
    // Version 2 (sync): adds the sync bookkeeping table. Existing data is untouched.
    this.version(2).stores({ syncMeta: 'key' })
  }

  async getConfig<K extends ConfigKey>(key: K): Promise<ConfigValues[K] | undefined> {
    const row = await this.config.get(key)
    return row?.value as ConfigValues[K] | undefined
  }

  async setConfig<K extends ConfigKey>(key: K, value: ConfigValues[K]): Promise<void> {
    await this.config.put({ key, value })
  }
}

/** The app's database. Tests create their own PlannerDb with a different name. */
export const db = new PlannerDb()
