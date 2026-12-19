// Runs sync while the app is open: follows sign-in, applies other devices' changes
// as they arrive, and sends this device's changes a moment after each one. Screens
// read its status with useSyncStatus().
import { liveQuery } from 'dexie'
import { useSyncExternalStore } from 'react'
import { DATA_TABLES, exportBackup } from '../db/backup'
import { db } from '../db/db'
import { applyRemote, joinState, joinUpload, joinUseCloud, joinUseThisDevice, pushLocal } from './engine'
import type { Remote, RemoteRecord } from './engine'
import { firebaseConfig } from './firebaseConfig'

export type SyncStatus =
  | { kind: 'unconfigured' }
  | { kind: 'starting' }
  | { kind: 'signedOut' }
  | { kind: 'choose'; email: string; cloudCount: number }
  | { kind: 'syncing'; email: string }
  | { kind: 'synced'; email: string; at: Date }
  | { kind: 'offline'; email: string }
  | { kind: 'error'; email?: string; message: string }
  /** Signed in, but this account isn't approved to sync with this app's Firebase project. */
  | { kind: 'notApproved'; email: string; uid: string }

let status: SyncStatus = firebaseConfig ? { kind: 'starting' } : { kind: 'unconfigured' }
const listeners = new Set<() => void>()
function setStatus(s: SyncStatus) {
  status = s
  listeners.forEach((l) => l())
}
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => status,
  )
}

// ---------- First sync of this app start ----------

let markReady: () => void = () => {}
const ready = new Promise<void>((resolve) => {
  markReady = resolve
})
if (!firebaseConfig) markReady()

/**
 * Resolves once the first sync after opening the app has been applied (or there's
 * nothing to wait for: sync off, offline, or it takes too long). Today waits for
 * this before making a new pick, so it doesn't pick when the other device already has.
 */
export function waitForFirstSync(maxMs = 5000): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve()
  return Promise.race([ready, new Promise<void>((r) => setTimeout(r, maxMs))])
}

// ---------- The running session ----------

interface Running {
  uid: string
  email: string
  remote: Remote
  joined: boolean
  cloud: Map<string, string | null>
  stop: () => void
}
let running: Running | null = null
/** Remote changes and pushes run one at a time, in order. */
let queue: Promise<unknown> = Promise.resolve()
const serial = <T>(f: () => Promise<T>) => {
  const p = queue.then(f)
  queue = p.catch(() => undefined)
  return p
}

const online = () => typeof navigator === 'undefined' || navigator.onLine
const fail = (e: unknown) => {
  if ((e as { code?: string }).code === 'permission-denied' && running) {
    setStatus({ kind: 'notApproved', email: running.email, uid: running.uid })
    markReady()
    return
  }
  setStatus({ kind: 'error', email: running?.email, message: e instanceof Error ? e.message : String(e) })
  markReady()
}

let pushTimer: ReturnType<typeof setTimeout> | undefined
function schedulePush(delay = 800) {
  clearTimeout(pushTimer)
  pushTimer = setTimeout(() => {
    const r = running
    if (!r?.joined) return
    void serial(async () => {
      if (running !== r) return
      if (!online()) return setStatus({ kind: 'offline', email: r.email })
      setStatus({ kind: 'syncing', email: r.email })
      await pushLocal(db, r.remote)
      setStatus({ kind: 'synced', email: r.email, at: new Date() })
    }).catch(fail)
  }, delay)
}

async function begin(uid: string, email: string) {
  const fb = await import('./firebase')
  if (!(await fb.isApproved(uid))) {
    setStatus({ kind: 'notApproved', email, uid })
    markReady()
    return
  }
  const r: Running = { uid, email, remote: fb.firestoreRemote(uid), joined: false, cloud: new Map(), stop: () => {} }
  running = r
  setStatus({ kind: 'syncing', email })

  const stopRecords = fb.watchRecords(
    uid,
    (records, initial) => {
      for (const rec of records) r.cloud.set(rec.key, rec.json)
      void serial(async () => {
        if (running !== r) return
        if (initial) {
          const state = await joinState(db, uid, cloudRecords(r))
          if (state === 'upload') {
            await joinUpload(db, uid, r.remote)
            r.joined = true
          } else if (state === 'useCloud') {
            await joinUseCloud(db, uid, cloudRecords(r))
            r.joined = true
          } else if (state === 'joined') {
            r.joined = true
            await applyRemote(db, records)
          } else {
            setStatus({ kind: 'choose', email, cloudCount: cloudRecords(r).filter((x) => x.json !== null).length })
            markReady()
            return
          }
          markReady()
          schedulePush(0)
        } else if (r.joined) {
          await applyRemote(db, records)
          setStatus({ kind: 'synced', email, at: new Date() })
        }
      }).catch(fail)
    },
    fail,
  )

  // Any local change (from any screen) triggers a push shortly after.
  const sub = liveQuery(() => Promise.all(DATA_TABLES.map((t) => db.table(t).toArray()))).subscribe({
    next: () => schedulePush(),
  })
  const onOnline = () => schedulePush(0)
  const onOffline = () => r.joined && setStatus({ kind: 'offline', email })
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)

  r.stop = () => {
    stopRecords()
    sub.unsubscribe()
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
  }
}

const cloudRecords = (r: Running): RemoteRecord[] => [...r.cloud].map(([key, json]) => ({ key, json }))

function end() {
  running?.stop()
  running = null
  clearTimeout(pushTimer)
}

/** Called once when the app starts. */
export function startSyncService(): void {
  if (!firebaseConfig) return
  void import('./firebase')
    .then((fb) =>
      fb.watchUser((user) => {
        end()
        if (!user) {
          setStatus({ kind: 'signedOut' })
          markReady()
          return
        }
        begin(user.uid, user.email ?? 'your Google account').catch(fail)
      }),
    )
    .catch(fail)
}

// ---------- Actions for the Settings card ----------

export async function signIn(): Promise<void> {
  const fb = await import('./firebase')
  await fb.signIn()
}

export async function signOut(): Promise<void> {
  const fb = await import('./firebase')
  end()
  await fb.signOut()
}

/** First sync, both sides have data: keep the account's (this device's data is replaced). */
export async function chooseCloud(): Promise<void> {
  const r = running
  if (!r) return
  // A safety copy of this device's data, in case the choice was a mistake.
  try {
    localStorage.setItem('pre-sync-backup', JSON.stringify(await exportBackup(db)))
  } catch {
    /* too big for local storage: skip the safety copy */
  }
  await serial(async () => {
    await joinUseCloud(db, r.uid, cloudRecords(r))
    r.joined = true
    setStatus({ kind: 'synced', email: r.email, at: new Date() })
  })
}

/** First sync, both sides have data: keep this device's (the account's data is replaced). */
export async function chooseThisDevice(): Promise<void> {
  const r = running
  if (!r) return
  await serial(async () => {
    setStatus({ kind: 'syncing', email: r.email })
    await joinUseThisDevice(db, r.uid, cloudRecords(r), r.remote)
    r.joined = true
    setStatus({ kind: 'synced', email: r.email, at: new Date() })
  })
}

/** After approving the account in the Firebase console: try again without signing out. */
export async function checkAgain(): Promise<void> {
  const fb = await import('./firebase')
  const user = fb.currentUser()
  if (!user) return
  end()
  setStatus({ kind: 'starting' })
  await begin(user.uid, user.email ?? 'your Google account').catch(fail)
}

export function syncNow(): void {
  schedulePush(0)
}
