import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { db } from './db/db'
import { ensureSeeded } from './db/seed'
import { setupBackButton } from './lib/backButton'
import { startSyncService } from './sync/service'
import { ConfirmHost } from './ui/ConfirmHost'
import { HistoryScreen } from './ui/HistoryScreen'
import { PlanScreen } from './ui/PlanScreen'
import { RefreshPrompt } from './ui/RefreshPrompt'
import { SettingsScreen } from './ui/SettingsScreen'
import { TodayScreen } from './ui/TodayScreen'

type Tab = 'today' | 'plan' | 'history' | 'settings'

export default function App() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('today')

  // The phone's back button: off another tab, it goes to Today (see lib/backButton).
  const tabRef = useRef(tab)
  useLayoutEffect(() => {
    tabRef.current = tab
  }, [tab])
  useEffect(
    () =>
      setupBackButton({
        isOnToday: () => tabRef.current === 'today',
        goToday: () => setTab('today'),
      }),
    [],
  )

  useEffect(() => {
    ensureSeeded(db)
      .then(() => {
        setReady(true)
        startSyncService()
      })
      .catch((e: unknown) => setError(String(e)))
  }, [])

  return (
    <>
      <main>
        {error && <p className="error">Could not open local storage: {error}</p>}
        {!ready && !error && <p className="muted">Loading…</p>}
        {ready && tab === 'today' && <TodayScreen />}
        {ready && tab === 'plan' && <PlanScreen />}
        {ready && tab === 'history' && <HistoryScreen />}
        {ready && tab === 'settings' && <SettingsScreen />}
      </main>
      {ready && <RefreshPrompt />}
      <ConfirmHost />
      <nav className="tabs">
        <button aria-current={tab === 'today' ? 'page' : undefined} onClick={() => setTab('today')}>
          Today
        </button>
        <button aria-current={tab === 'plan' ? 'page' : undefined} onClick={() => setTab('plan')}>
          Plan
        </button>
        <button aria-current={tab === 'history' ? 'page' : undefined} onClick={() => setTab('history')}>
          History
        </button>
        <button aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => setTab('settings')}>
          Settings
        </button>
      </nav>
    </>
  )
}
