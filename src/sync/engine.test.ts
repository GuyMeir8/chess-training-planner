// Two devices syncing through an in-memory stand-in for Firebase.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PlannerDb } from '../db/db'
import { completeSession, getOrCreateTodaySession, keepTodayPick } from '../db/repo'
import { ensureSeeded } from '../db/seed'
import { pendingConflict } from '../core/today'
import { applyRemote, joinState, joinUpload, joinUseCloud, joinUseThisDevice, localChanges, pushLocal } from './engine'
import type { Remote, RemoteRecord } from './engine'

/** The cloud: a map of records; each device reads what changed since it last looked. */
class FakeCloud {
  records = new Map<string, string | null>()
  log: RemoteRecord[] = []
  remote(): Remote {
    return {
      push: async (recs) => {
        for (const r of recs) {
          this.records.set(r.key, r.json)
          this.log.push(r)
        }
      },
    }
  }
  all(): RemoteRecord[] {
    return [...this.records].map(([key, json]) => ({ key, json }))
  }
}

let n = 0
let phone: PlannerDb
let pc: PlannerDb
let cloud: FakeCloud
const UID = 'guy'

/** One device's sync round: send its changes, then take everyone else's. */
async function sync(db: PlannerDb) {
  await pushLocal(db, cloud.remote())
  await applyRemote(db, cloud.all())
}

beforeEach(async () => {
  phone = new PlannerDb(`sync-phone-${n}`)
  pc = new PlannerDb(`sync-pc-${n++}`)
  cloud = new FakeCloud()
  await ensureSeeded(phone)
  await ensureSeeded(pc) // seeded separately: different ids for the same types
})
afterEach(async () => {
  await phone.delete()
  await pc.delete()
})

describe('sync between two devices', () => {
  it('first device uploads; second chooses the cloud data and ends up identical', async () => {
    expect(await joinState(phone, UID, cloud.all())).toBe('upload')
    await joinUpload(phone, UID, cloud.remote())
    expect(cloud.records.size).toBeGreaterThan(8)

    // The computer is a fresh install (only the starting types): it simply takes the account's data.
    expect(await joinState(pc, UID, cloud.all())).toBe('useCloud')
    const s = await getOrCreateTodaySession(pc)
    await completeSession(pc, s.id) // now it has data of its own: ask
    expect(await joinState(pc, UID, cloud.all())).toBe('choose')
    await joinUseCloud(pc, UID, cloud.all())
    expect((await pc.trainingTypes.toArray()).map((t) => t.id).sort()).toEqual((await phone.trainingTypes.toArray()).map((t) => t.id).sort())
    expect(await localChanges(pc)).toEqual([])
    expect(await joinState(pc, UID, cloud.all())).toBe('joined')
  })

  it('a session done on the phone appears on the computer; an edit on the computer comes back', async () => {
    await joinUpload(phone, UID, cloud.remote())
    await joinUseCloud(pc, UID, cloud.all())

    const s = await getOrCreateTodaySession(phone)
    await completeSession(phone, s.id, 'from phone')
    await sync(phone)
    await sync(pc)
    expect((await pc.sessions.get(s.id))?.note).toBe('from phone')

    const settings = (await pc.getConfig('settings'))!
    await pc.setConfig('settings', { ...settings, inclusionThreshold: 3 })
    await sync(pc)
    await sync(phone)
    expect((await phone.getConfig('settings'))?.inclusionThreshold).toBe(3)
    expect(await localChanges(phone)).toEqual([]) // applying remote changes doesn't echo them back
  })

  it('deletions travel too', async () => {
    await joinUpload(phone, UID, cloud.remote())
    await joinUseCloud(pc, UID, cloud.all())
    const id = (await phone.trainingTypes.toArray())[0].id
    await phone.trainingTypes.delete(id)
    await sync(phone)
    await sync(pc)
    expect(await pc.trainingTypes.get(id)).toBeUndefined()
  })

  it('an unsent change on this device is not overwritten by the other device', async () => {
    await joinUpload(phone, UID, cloud.remote())
    await joinUseCloud(pc, UID, cloud.all())
    const t = (await phone.trainingTypes.toArray())[0]
    await pc.trainingTypes.update(t.id, { name: 'PC name' })
    await phone.trainingTypes.update(t.id, { name: 'Phone name' })
    await sync(phone) // phone's change reaches the cloud first
    await applyRemote(pc, cloud.all()) // pc hasn't sent its own yet: it keeps it…
    expect((await pc.trainingTypes.get(t.id))?.name).toBe('PC name')
    await sync(pc) // …and sends it, so the later sync wins everywhere
    await sync(phone)
    expect((await phone.trainingTypes.get(t.id))?.name).toBe('PC name')
  })

  it("'use this device' makes the cloud match this device, deleting what only the cloud had", async () => {
    await joinUpload(phone, UID, cloud.remote())
    await joinUseThisDevice(pc, UID, cloud.all(), cloud.remote())
    const live = cloud.all().filter((r) => r.json !== null)
    expect(live.filter((r) => r.key.startsWith('trainingTypes/')).length).toBe(8)
    const pcTypeIds = new Set((await pc.trainingTypes.toArray()).map((t) => `trainingTypes/${t.id}`))
    expect(live.filter((r) => r.key.startsWith('trainingTypes/')).every((r) => pcTypeIds.has(r.key))).toBe(true)
    // The phone follows: the old phone-only types are deleted there.
    await sync(phone)
    expect((await phone.trainingTypes.toArray()).map((t) => t.id).sort()).toEqual([...pcTypeIds].map((k) => k.slice(14)).sort())
  })

  it("both devices picking today's session offline gives a conflict to resolve; keeping one removes the other everywhere", async () => {
    await joinUpload(phone, UID, cloud.remote())
    await joinUseCloud(pc, UID, cloud.all())
    const a = await getOrCreateTodaySession(phone, new Date('2026-12-19T08:00:00'))
    const b = await getOrCreateTodaySession(pc, new Date('2026-12-19T09:00:00'))
    await sync(phone)
    await sync(pc)
    expect(pendingConflict(await pc.sessions.toArray())?.map((s) => s.id)).toEqual([a.id, b.id])

    await keepTodayPick(pc, a.id)
    expect(pendingConflict(await pc.sessions.toArray())).toBeNull()
    await sync(pc)
    await sync(phone)
    expect(await phone.sessions.get(b.id)).toBeUndefined()
    expect(pendingConflict(await phone.sessions.toArray())).toBeNull()
  })
})
