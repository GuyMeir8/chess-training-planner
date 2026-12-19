// Sync between devices through a remote store (Firebase in the app, a fake in tests).
//
// Each device keeps all its data locally, as before, so everything works offline.
// Every record (a type, a session, an entry, a config value…) is one remote record,
// keyed `table/id`. The `syncMeta` table holds the last synced copy of each record:
//   - local differs from that copy  → changed here: send it.
//   - remote differs from that copy → changed elsewhere: apply it here, unless it
//     was also changed here and not sent yet; then this device's change wins and is sent.
// Deletions are sent as records with no content, so other devices delete them too.
import type { PlannerDb } from '../db/db'
import { DATA_TABLES } from '../db/backup'
import type { TableName } from '../db/backup'

export interface RemoteRecord {
  key: string
  /** The record as stable JSON, or null if it was deleted. */
  json: string | null
}

export interface Remote {
  push(records: RemoteRecord[]): Promise<void>
}

const UID_KEY = '@uid'

/** JSON with object keys sorted, so equal records always give equal text. Drops undefined, like IndexedDB. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, (v as Record<string, unknown>)[k]]),
        )
      : v,
  )
}

const primaryKey = (table: TableName) => (table === 'config' ? 'key' : 'id')
const keyOf = (table: TableName, row: Record<string, unknown>) => `${table}/${String(row[primaryKey(table)])}`
function splitKey(key: string): { table: TableName; id: string } {
  const i = key.indexOf('/')
  return { table: key.slice(0, i) as TableName, id: key.slice(i + 1) }
}

/** Every local record as stable JSON, by key. */
export async function readLocal(db: PlannerDb): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const t of DATA_TABLES) {
    for (const row of (await db.table(t).toArray()) as Record<string, unknown>[]) out.set(keyOf(t, row), stableJson(row))
  }
  return out
}

async function readMeta(db: PlannerDb): Promise<Map<string, string>> {
  const rows = await db.syncMeta.toArray()
  return new Map(rows.filter((r) => !r.key.startsWith('@')).map((r) => [r.key, r.json]))
}

const allTables = (db: PlannerDb) => [...DATA_TABLES.map((t) => db.table(t)), db.syncMeta]

/** Changes made on this device since the last sync. */
export async function localChanges(db: PlannerDb): Promise<RemoteRecord[]> {
  const [local, meta] = await Promise.all([readLocal(db), readMeta(db)])
  const out: RemoteRecord[] = []
  for (const [key, json] of local) if (meta.get(key) !== json) out.push({ key, json })
  for (const key of meta.keys()) if (!local.has(key)) out.push({ key, json: null })
  return out
}

/** Sends this device's changes. Returns how many records were sent. */
export async function pushLocal(db: PlannerDb, remote: Remote): Promise<number> {
  const changes = await localChanges(db)
  if (changes.length === 0) return 0
  await remote.push(changes)
  // Remember what was sent. If the record changed again meanwhile, the next push sends that.
  await db.transaction('rw', db.syncMeta, async () => {
    for (const c of changes) {
      if (c.json === null) await db.syncMeta.delete(c.key)
      else await db.syncMeta.put({ key: c.key, json: c.json })
    }
  })
  return changes.length
}

/** Applies records changed on another device. Returns how many changed this device's data. */
export async function applyRemote(db: PlannerDb, records: RemoteRecord[]): Promise<number> {
  if (records.length === 0) return 0
  let applied = 0
  await db.transaction('rw', allTables(db), async () => {
    for (const r of records) {
      const { table, id } = splitKey(r.key)
      if (!DATA_TABLES.includes(table)) continue
      const row = (await db.table(table).get(id)) as Record<string, unknown> | undefined
      const localJson = row ? stableJson(row) : null
      const metaJson = (await db.syncMeta.get(r.key))?.json ?? null
      if (localJson !== metaJson && localJson !== r.json) continue // changed here too, not sent yet: this device wins
      if (localJson !== r.json) {
        if (r.json === null) await db.table(table).delete(id)
        else await db.table(table).put(JSON.parse(r.json))
        applied++
      }
      if (r.json === null) await db.syncMeta.delete(r.key)
      else await db.syncMeta.put({ key: r.key, json: r.json })
    }
  })
  return applied
}

// ---------- Joining: the first sync of this device with an account ----------

export type JoinState = 'joined' | 'upload' | 'useCloud' | 'choose'

/**
 * - joined: this device already syncs with this account.
 * - upload: the account has no data yet; this device's data becomes the account's.
 * - useCloud: the account has data and this device has nothing of its own yet (new
 *   install: only the starting types): take the account's data.
 * - choose: both have data; the user picks which to keep (see joinUseCloud / joinUseThisDevice).
 */
export async function joinState(db: PlannerDb, uid: string, remote: RemoteRecord[]): Promise<JoinState> {
  if ((await db.syncMeta.get(UID_KEY))?.json === uid) return 'joined'
  if (!remote.some((r) => r.json !== null)) return 'upload'
  return (await hasOwnData(db)) ? 'choose' : 'useCloud'
}

/** Anything recorded on this device: a finished session, a weight entry, a flagged game or a logged change. */
async function hasOwnData(db: PlannerDb): Promise<boolean> {
  const done = await db.sessions.where('status').equals('done').count()
  const counts = await Promise.all([db.weightEntries.count(), db.flaggedGames.count(), db.weightChanges.count(), db.lastDoneOverrides.count()])
  return done > 0 || counts.some((c) => c > 0)
}

/** Starts syncing with an empty account: sends everything on this device. */
export async function joinUpload(db: PlannerDb, uid: string, remote: Remote): Promise<void> {
  await db.transaction('rw', db.syncMeta, async () => {
    await db.syncMeta.clear()
    await db.syncMeta.put({ key: UID_KEY, json: uid })
  })
  await pushLocal(db, remote)
}

/** Replaces this device's data with the account's. */
export async function joinUseCloud(db: PlannerDb, uid: string, records: RemoteRecord[]): Promise<void> {
  const live = records.filter((r) => r.json !== null)
  await db.transaction('rw', allTables(db), async () => {
    for (const t of DATA_TABLES) await db.table(t).clear()
    await db.syncMeta.clear()
    for (const r of live) {
      const { table } = splitKey(r.key)
      if (!DATA_TABLES.includes(table)) continue
      await db.table(table).put(JSON.parse(r.json!))
      await db.syncMeta.put({ key: r.key, json: r.json! })
    }
    await db.syncMeta.put({ key: UID_KEY, json: uid })
  })
}

/** Replaces the account's data with this device's (records only in the account are deleted there). */
export async function joinUseThisDevice(db: PlannerDb, uid: string, records: RemoteRecord[], remote: Remote): Promise<void> {
  await db.transaction('rw', db.syncMeta, async () => {
    await db.syncMeta.clear()
    // Pretend the account's data is what was last synced; the push then sends exactly the differences.
    for (const r of records) if (r.json !== null) await db.syncMeta.put({ key: r.key, json: r.json })
    await db.syncMeta.put({ key: UID_KEY, json: uid })
  })
  await pushLocal(db, remote)
}
