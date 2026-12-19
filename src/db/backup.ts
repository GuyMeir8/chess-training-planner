// Backup (SPEC.md §6): every table to one JSON file, and back. Import replaces
// everything, in one transaction, so a bad file can never leave half the data.
import type { PlannerDb } from './db'

export const BACKUP_APP = 'chess-training-planner'
/** Bump when the stored shape changes in a way old files need converting for. */
export const BACKUP_FORMAT = 1

export const DATA_TABLES = [
  'trainingTypes',
  'sessions',
  'weightEntries',
  'temporaryWeights',
  'weightChanges',
  'lastDoneOverrides',
  'flaggedGames',
  'config',
] as const
export type TableName = (typeof DATA_TABLES)[number]

export interface Backup {
  app: typeof BACKUP_APP
  format: number
  exportedAt: string
  tables: Record<TableName, unknown[]>
}

export interface BackupSummary {
  exportedAt: string
  types: number
  sessions: number
  entries: number
  games: number
}

export async function exportBackup(db: PlannerDb, now = new Date()): Promise<Backup> {
  const tables = {} as Record<TableName, unknown[]>
  await db.transaction('r', DATA_TABLES.map((t) => db.table(t)), async () => {
    for (const t of DATA_TABLES) tables[t] = await db.table(t).toArray()
  })
  return { app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: now.toISOString(), tables }
}

export function backupFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `chess-training-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
}

export class BackupError extends Error {}

const hasId = (key: string) => (row: unknown) => typeof row === 'object' && row !== null && typeof (row as Record<string, unknown>)[key] === 'string'

/** Reads and checks a backup file's text. Throws BackupError with a readable reason. */
export function parseBackup(text: string): Backup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BackupError("This file isn't a backup: it isn't valid JSON.")
  }
  const b = raw as Partial<Backup>
  if (!b || typeof b !== 'object' || b.app !== BACKUP_APP || !b.tables || typeof b.tables !== 'object') {
    throw new BackupError("This file isn't a Chess Training Planner backup.")
  }
  if (typeof b.format !== 'number' || b.format > BACKUP_FORMAT) {
    throw new BackupError('This backup was made by a newer version of the app. Update the app first.')
  }
  for (const t of DATA_TABLES) {
    const rows = b.tables[t]
    if (!Array.isArray(rows) || !rows.every(hasId(t === 'config' ? 'key' : 'id'))) {
      throw new BackupError(`This backup is damaged (the "${t}" part is missing or broken).`)
    }
  }
  const config = b.tables.config as { key: string; value: unknown }[]
  if (!config.some((r) => r.key === 'settings') || !config.some((r) => r.key === 'seededAt')) {
    throw new BackupError('This backup is damaged (its settings are missing).')
  }
  return b as Backup
}

export function summarise(b: Backup): BackupSummary {
  const sessions = b.tables.sessions as { status?: string }[]
  return {
    exportedAt: b.exportedAt,
    types: b.tables.trainingTypes.length,
    sessions: sessions.filter((s) => s.status === 'done').length,
    entries: b.tables.weightEntries.length,
    games: b.tables.flaggedGames.length,
  }
}

/** Replaces all data with the backup's. All or nothing. */
export async function importBackup(db: PlannerDb, b: Backup): Promise<void> {
  await db.transaction('rw', DATA_TABLES.map((t) => db.table(t)), async () => {
    for (const t of DATA_TABLES) {
      await db.table(t).clear()
      await db.table(t).bulkAdd(b.tables[t])
    }
  })
}
