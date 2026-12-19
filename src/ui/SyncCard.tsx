// Sync (SPEC.md §12): sign in with Google to keep the phone and computer in step.
import { useState } from 'react'
import { askConfirm } from '../lib/confirm'
import { checkAgain, chooseCloud, chooseThisDevice, signIn, signOut, syncNow, useSyncStatus } from '../sync/service'

const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function SyncCard() {
  const status = useSyncStatus()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await f()
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      // Closing the Google window isn't an error.
      if (!/cancel|closed|popup/i.test(msg)) setError(msg)
    } finally {
      setBusy(false)
    }
  }

  if (status.kind === 'unconfigured') {
    return (
      <div className="card">
        <p className="small muted" style={{ margin: 0 }}>
          Not set up yet: the Firebase project for this app hasn't been added.
        </p>
      </div>
    )
  }

  if (status.kind === 'starting') {
    return (
      <div className="card">
        <p className="small muted" style={{ margin: 0 }}>
          Checking sign-in…
        </p>
      </div>
    )
  }

  if (status.kind === 'signedOut') {
    return (
      <div className="card">
        <p className="small muted" style={{ marginTop: 0 }}>
          Sign in with the same Google account on your phone and computer, and each change shows up on the other within seconds. Everything still works offline and catches up later.
        </p>
        <button className="primary wide" disabled={busy} onClick={() => run(signIn)}>
          Sign In with Google
        </button>
        {error && <p className="error">{error}</p>}
      </div>
    )
  }

  const email = status.email ?? ''

  if (status.kind === 'notApproved') {
    return (
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Signed in as <strong>{email}</strong>, but this account isn't approved to sync with this copy of the app.
        </p>
        <p className="small muted">
          If you set up this app's Firebase project: in the Firebase console open <strong>Firestore Database</strong>, add a collection named{' '}
          <code>allowedUsers</code>, and add a document whose ID is this account's ID:
        </p>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <code className="grow" style={{ wordBreak: 'break-all' }}>
            {status.uid}
          </code>
          <button onClick={() => void navigator.clipboard?.writeText(status.uid)}>Copy</button>
        </div>
        <p className="small muted">
          If someone gave you this app: sync uses their Firebase project, so it can't sync for you. Your data is safe on this device. To sync, build your own copy with your own free Firebase project (docs/firebase-setup.md in the code).
        </p>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => run(checkAgain)}>
            Check Again
          </button>
          <button disabled={busy} onClick={() => run(signOut)}>
            Sign Out
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    )
  }

  if (status.kind === 'choose') {
    const useCloud = async () => {
      const ok = await askConfirm({
        title: 'Replace this device’s data with your account’s?',
        message: 'Everything on this device now is replaced by the synced data. A copy of it is kept, just in case.',
        confirmLabel: 'Use Account Data',
        danger: true,
      })
      if (ok) await run(chooseCloud)
    }
    const useDevice = async () => {
      const ok = await askConfirm({
        title: 'Replace your account’s data with this device’s?',
        message: 'Your other devices will then switch to this device’s data too. What only they have will be lost.',
        confirmLabel: 'Use This Device',
        danger: true,
      })
      if (ok) await run(chooseThisDevice)
    }
    return (
      <div className="card">
        <p style={{ marginTop: 0 }}>
          Signed in as <strong>{email}</strong>.
        </p>
        <p className="small">
          Your account already has synced data ({status.cloudCount} records), and so does this device. Which should both devices use from now on?
        </p>
        <p className="small muted">
          Usually: <strong>Use Account Data</strong> on a new device, or if your other device has the up-to-date data.
        </p>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={useCloud}>
            Use Account Data
          </button>
          <button disabled={busy} onClick={useDevice}>
            Use This Device
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    )
  }

  const line =
    status.kind === 'synced'
      ? `Synced at ${time(status.at)}.`
      : status.kind === 'syncing'
        ? 'Syncing…'
        : status.kind === 'offline'
          ? "Offline. Changes are kept on this device and sync when you're back online."
          : `Sync problem: ${status.message}`

  return (
    <div className="card">
      <p style={{ marginTop: 0 }}>
        Signed in as <strong>{email}</strong>.
      </p>
      <p className={status.kind === 'error' ? 'error' : 'small muted'}>{line}</p>
      <div className="actions">
        <button disabled={busy} onClick={syncNow}>
          Sync Now
        </button>
        <button
          disabled={busy}
          onClick={async () => {
            const ok = await askConfirm({
              title: 'Sign out of sync?',
              message: 'This device keeps its data but stops syncing until you sign in again.',
              confirmLabel: 'Sign Out',
            })
            if (ok) await run(signOut)
          }}
        >
          Sign Out
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
