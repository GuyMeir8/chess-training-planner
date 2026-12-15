// Backup (SPEC.md §6): save everything to a JSON file, or replace everything from one.
// In a browser the file is downloaded. In the Android app there is no downloads
// folder to write to, so the file goes to the share sheet (Drive, Gmail, Quick Share…).
import { Capacitor } from '@capacitor/core'
import { useRef, useState } from 'react'
import { backupFileName, BackupError, exportBackup, importBackup, parseBackup, summarise } from '../db/backup'
import { db } from '../db/db'
import { askConfirm } from '../lib/confirm'
import { forgetAllDrafts } from '../lib/storedState'

const LAST_KEY = 'last-backup-at'
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

async function saveFile(name: string, text: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 })
    await Share.share({ title: 'Chess Training Planner backup', files: [uri], dialogTitle: 'Save the backup to…' })
    return
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const when = (iso: string) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

export function BackupCard() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [last, setLast] = useState(() => localStorage.getItem(LAST_KEY))
  const fileRef = useRef<HTMLInputElement>(null)

  const doExport = async () => {
    setBusy(true)
    setMessage(null)
    try {
      const now = new Date()
      const backup = await exportBackup(db, now)
      await saveFile(backupFileName(now), JSON.stringify(backup, null, 1))
      localStorage.setItem(LAST_KEY, now.toISOString())
      setLast(now.toISOString())
    } catch (e) {
      // Closing the share sheet without picking anything is not an error.
      if (!/cancel/i.test(String(e))) setMessage({ text: `Couldn't save the backup: ${e instanceof Error ? e.message : String(e)}`, error: true })
    } finally {
      setBusy(false)
    }
  }

  const doImport = async (file: File) => {
    setMessage(null)
    try {
      const backup = parseBackup(await file.text())
      const s = summarise(backup)
      const ok = await askConfirm({
        title: 'Replace all data with this backup?',
        message: `Backup from ${when(s.exportedAt)}: ${count(s.types, 'type')}, ${count(s.sessions, 'session')}, ${count(s.entries, 'weight entry', 'weight entries')}, ${count(s.games, 'flagged game')}. Everything on this device now is deleted and can't be brought back, unless you save a backup of it first.`,
        confirmLabel: 'Replace Everything',
        danger: true,
      })
      if (!ok) return
      setBusy(true)
      await importBackup(db, backup)
      forgetAllDrafts()
      // Start fresh so every screen reads the new data.
      location.reload()
    } catch (e) {
      setMessage({ text: e instanceof BackupError ? e.message : `Couldn't import: ${e instanceof Error ? e.message : String(e)}. Nothing was changed.`, error: true })
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <p className="small muted" style={{ marginTop: 0 }}>
        One file with everything: types, sessions, feedback, games and settings. Use it to move between phone and computer, or to keep a copy safe.
      </p>
      <div className="row" style={{ gap: 8 }}>
        <button className="primary grow" disabled={busy} onClick={doExport}>
          Save Backup
        </button>
        <button className="grow" disabled={busy} onClick={() => fileRef.current?.click()}>
          Import Backup
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void doImport(f)
        }}
      />
      <p className="small muted">{last ? `Last backup from this device: ${when(last)}.` : 'No backup saved from this device yet.'}</p>
      {message && <p className={message.error ? 'error' : 'small muted'}>{message.text}</p>}
    </div>
  )
}
