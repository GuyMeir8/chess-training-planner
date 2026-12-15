// The number settings of SPEC.md §6: scheduling, feedback and decay, Rapid games.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { applyDraft, settingsErrors, toDraft } from '../core/settings'
import type { SettingsDraft } from '../core/settings'
import { DEFAULT_SETTINGS } from '../core/types'
import { db } from '../db/db'

type NumKey = Exclude<keyof SettingsDraft, 'decayEnabled'>

export function GeneralSettings() {
  const settings = useLiveQuery(() => db.getConfig('settings'), [])
  const [draft, setDraft] = useState<SettingsDraft | null>(null)
  const [saved, setSaved] = useState(false)
  if (!settings) return null

  const d = draft ?? toDraft(settings)
  const errors = settingsErrors(d)
  const changed = JSON.stringify(d) !== JSON.stringify(toDraft(settings))
  const set = (patch: Partial<SettingsDraft>) => {
    setDraft({ ...d, ...patch })
    setSaved(false)
  }

  const save = async () => {
    const latest = (await db.getConfig('settings')) ?? settings
    await db.setConfig('settings', applyDraft(latest, d))
    setDraft(null)
    setSaved(true)
  }

  const num = (k: NumKey, label: string, hint?: string) => (
    <div className="field">
      <label htmlFor={`set-${k}`}>{label}</label>
      <input id={`set-${k}`} inputMode="decimal" value={d[k]} onChange={(e) => set({ [k]: e.target.value })} />
      {errors[k] ? <div className="error small">{errors[k]}</div> : hint && <div className="small muted">{hint}</div>}
    </div>
  )

  return (
    <div className="card">
      <h3>Scheduling</h3>
      {num('inclusionThreshold', 'Inclusion threshold', 'A type is scheduled only while its weight is at least this. Decimals allowed.')}
      {num('projectionLength', 'Sessions shown on Plan', 'How many upcoming sessions the projection lists.')}

      <h3>Feedback</h3>
      {num('pointsPerFeedback', 'Points per feedback item', 'Added to a type each time a Rapid game shows a weakness in it.')}
      {num('defaultBaseWeight', 'Default base weight for new types')}

      <h3>Fading of Old Feedback</h3>
      <label className="check">
        <input type="checkbox" checked={d.decayEnabled} onChange={(e) => set({ decayEnabled: e.target.checked })} />
        Old feedback fades out
      </label>
      <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
        <div className="grow">{num('decayStartDays', 'Start (days)')}</div>
        <div className="grow">{num('decayEndDays', 'End (days)')}</div>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        {d.decayEnabled
          ? `A feedback item keeps its full points for ${d.decayStartDays || 'X'} days, then fades to nothing by day ${d.decayEndDays || 'Y'}.`
          : 'Off: feedback keeps its full points forever.'}
      </p>

      <h3>Rapid</h3>
      {num('rapidGamesPerSession', 'Games per Rapid session', 'How many game cards the Rapid Done screen starts with.')}

      <div className="row" style={{ gap: 8 }}>
        <button className="primary" disabled={!changed || Object.keys(errors).length > 0} onClick={save}>
          Save
        </button>
        {changed && (
          <button type="button" onClick={() => setDraft(null)}>
            Undo Changes
          </button>
        )}
        {!changed && JSON.stringify(toDraft(settings)) !== JSON.stringify(toDraft(DEFAULT_SETTINGS)) && (
          <button type="button" className="linklike inline" onClick={() => set(toDraft({ ...DEFAULT_SETTINGS }))}>
            Back to Defaults
          </button>
        )}
        {saved && !changed && <span className="small muted">Saved.</span>}
      </div>
      <p className="small muted">Changes apply to the next pick and the projection. Today's session stays as it is.</p>
    </div>
  )
}
