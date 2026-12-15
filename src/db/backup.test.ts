import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyDraft, settingsErrors, toDraft } from '../core/settings'
import { DEFAULT_SETTINGS } from '../core/types'
import { BackupError, exportBackup, importBackup, parseBackup, summarise } from './backup'
import { PlannerDb } from './db'
import { completeSession, getOrCreateTodaySession } from './repo'
import { ensureSeeded } from './seed'

let n = 0
let a: PlannerDb
let b: PlannerDb
beforeEach(async () => {
  a = new PlannerDb(`bk-a-${n}`)
  b = new PlannerDb(`bk-b-${n++}`)
  await ensureSeeded(a)
  await ensureSeeded(b)
})
afterEach(async () => {
  await a.delete()
  await b.delete()
})

describe('backup (§6)', () => {
  it('round-trips everything: export from one device, import on another replaces its data', async () => {
    const s = await getOrCreateTodaySession(a)
    await completeSession(a, s.id, 'good session')
    await a.setConfig('settings', { ...DEFAULT_SETTINGS, inclusionThreshold: 2.5 })
    await b.trainingTypes.clear() // b has different data, which must disappear

    const file = JSON.stringify(await exportBackup(a))
    const backup = parseBackup(file)
    expect(summarise(backup)).toMatchObject({ types: 8, sessions: 1 })
    await importBackup(b, backup)

    expect(await b.trainingTypes.count()).toBe(8)
    expect((await b.sessions.get(s.id))?.note).toBe('good session')
    expect((await b.getConfig('settings'))?.inclusionThreshold).toBe(2.5)
    expect(JSON.stringify(await exportBackup(b, new Date(0))).length).toBe(JSON.stringify(await exportBackup(a, new Date(0))).length)
  })

  it('refuses files that are not backups, are damaged or are from a newer version', async () => {
    const good = await exportBackup(a)
    expect(() => parseBackup('not json')).toThrow(BackupError)
    expect(() => parseBackup('{"hello":1}')).toThrow(/isn't a Chess Training Planner backup/)
    expect(() => parseBackup(JSON.stringify({ ...good, format: 99 }))).toThrow(/newer version/)
    expect(() => parseBackup(JSON.stringify({ ...good, tables: { ...good.tables, sessions: 'x' } }))).toThrow(/sessions/)
    expect(() => parseBackup(JSON.stringify({ ...good, tables: { ...good.tables, config: [] } }))).toThrow(/settings/)
  })

  it('leaves the data untouched if the import fails part-way', async () => {
    const backup = await exportBackup(a)
    // Two rows with the same id make bulkAdd fail after earlier tables were cleared.
    const bad = { ...backup, tables: { ...backup.tables, flaggedGames: [{ id: 'x' }, { id: 'x' }] } }
    await expect(importBackup(b, bad)).rejects.toThrow()
    expect(await b.trainingTypes.count()).toBe(8)
    expect(await b.getConfig('settings')).toBeTruthy()
  })
})

describe('settings form (§6)', () => {
  const draft = toDraft(DEFAULT_SETTINGS)

  it('accepts the defaults and decimals with a comma', () => {
    expect(settingsErrors(draft)).toEqual({})
    expect(applyDraft(DEFAULT_SETTINGS, { ...draft, inclusionThreshold: '0,5' }).inclusionThreshold).toBe(0.5)
  })

  it('requires decay start before decay end, and sensible numbers', () => {
    expect(settingsErrors({ ...draft, decayStartDays: '90', decayEndDays: '90' })).toEqual({ decayEndDays: 'Must be later than the decay start.' })
    const e = settingsErrors({ ...draft, pointsPerFeedback: '0', inclusionThreshold: '-1', projectionLength: '2.5', rapidGamesPerSession: '' })
    expect(Object.keys(e).sort()).toEqual(['inclusionThreshold', 'pointsPerFeedback', 'projectionLength', 'rapidGamesPerSession'])
  })

  it('keeps the chess.com username when saving', () => {
    expect(applyDraft({ ...DEFAULT_SETTINGS, chessComUsername: 'me' }, draft).chessComUsername).toBe('me')
  })
})
