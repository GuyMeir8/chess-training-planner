// Shown on every tab when a weight change means today's frozen pick is no longer
// the one the scheduler would make (SPEC.md §5.4). Only appears when it really changed.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { stalePick } from '../core/planner'
import { RAPID } from '../core/types'
import { db } from '../db/db'
import { loadPlannerData, repickToday } from '../db/repo'
import { isoDate } from '../lib/dates'

export function RefreshPrompt() {
  const data = useLiveQuery(() => loadPlannerData(db), [])
  const [kept, setKept] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!data) return null

  const stale = stalePick(data, isoDate())
  if (!stale) return null
  const key = `${stale.session.id}:${stale.fresh}`
  if (kept === key) return null

  const nameOf = (id: string) => (id === RAPID ? 'Rapid' : (data.types.find((t) => t.id === id)?.name ?? '?'))

  return (
    <>
      {/* Extra scroll room so the prompt never hides the bottom of a screen. */}
      <div style={{ height: 150 }} aria-hidden />
      <div className="refresh-prompt" role="status">
        <p>
          Your next optimal session has changed: <strong>{nameOf(stale.fresh)}</strong> instead of{' '}
          {nameOf(stale.current)}. Refresh today's session?
        </p>
        <div className="actions">
          <button
            className="primary wide"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              repickToday(db, stale.session.id).finally(() => setBusy(false))
            }}
          >
            Refresh
          </button>
          <button onClick={() => setKept(key)}>Keep {nameOf(stale.current)}</button>
        </div>
      </div>
    </>
  )
}
