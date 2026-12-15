// History (SPEC.md §7): past sessions, flagged and analysed games, weight entries
// (filtered by type and date range, with the weight-over-time chart and feedback
// counts), and the log of manual changes.
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { round } from '../core/feedback'
import { addDays, changeLog, feedbackCounts, filterEntries, localDate, pastSessions, weightSeries } from '../core/history'
import type { LogItem } from '../core/history'
import type { PlannerData } from '../core/planner'
import type { FlaggedGame, IsoDate, Session, WeightChange, WeightEntry } from '../core/types'
import { db } from '../db/db'
import { loadPlannerData } from '../db/repo'
import { isoDate } from '../lib/dates'
import { nameMap, splitSummary } from '../lib/format'
import { GameHeader } from './DeepAnalysis'
import { WeightChart } from './WeightChart'

type Section = 'sessions' | 'games' | 'weights' | 'log'

interface HistoryData {
  data: PlannerData
  changes: WeightChange[]
  games: FlaggedGame[]
}

async function loadHistory(): Promise<HistoryData> {
  const [data, changes, games] = await Promise.all([loadPlannerData(db), db.weightChanges.toArray(), db.flaggedGames.toArray()])
  return { data, changes, games }
}

const RESULT = { win: 'Win', draw: 'Draw', loss: 'Loss' } as const
const longDate = (d: IsoDate) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

export function HistoryScreen() {
  const h = useLiveQuery(loadHistory, [])
  const [section, setSection] = useState<Section>('sessions')
  if (!h) return <p className="muted">Loading…</p>

  return (
    <>
      <h1>History</h1>
      <div className="seg-group" style={{ marginBottom: 12 }}>
        {(
          [
            ['sessions', 'Sessions'],
            ['games', 'Games'],
            ['weights', 'Weights'],
            ['log', 'Log'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className={`seg ${section === id ? 'on' : ''}`} onClick={() => setSection(id)}>
            {label}
          </button>
        ))}
      </div>
      {section === 'sessions' && <SessionsSection h={h} />}
      {section === 'games' && <GamesSection games={h.games} />}
      {section === 'weights' && <WeightsSection h={h} />}
      {section === 'log' && <LogSection h={h} />}
    </>
  )
}

// ---------- Sessions ----------

const PAGE = 30

function SessionsSection({ h }: { h: HistoryData }) {
  const [shown, setShown] = useState(PAGE)
  const sessions = pastSessions(h.data.sessions)
  const names = nameMap(h.data)
  if (sessions.length === 0) return <p className="muted">No sessions recorded yet.</p>
  return (
    <>
      <p className="small muted">{sessions.length} sessions, newest first.</p>
      {sessions.slice(0, shown).map((s) => (
        <SessionCard key={s.id} s={s} h={h} names={names} />
      ))}
      {shown < sessions.length && (
        <button style={{ marginBottom: 12 }} onClick={() => setShown(shown + PAGE)}>
          Show More
        </button>
      )}
    </>
  )
}

function SessionCard({ s, h, names }: { s: Session; h: HistoryData; names: Map<string, string> }) {
  const name = s.kind === 'rapid' ? 'Rapid' : s.kind === 'deepAnalysis' ? 'Deep Analysis' : (names.get(s.trainingTypeId ?? '') ?? 'Unknown type')
  const entries = h.data.entries.filter((e) => e.sessionId === s.id)
  const analysed = (s.analysedGameIds ?? []).map((id) => h.games.find((g) => g.id === id)).filter((g): g is FlaggedGame => g !== undefined)
  return (
    <div className="card">
      <div className="row spread">
        <strong>{name}</strong>
        <span className="small muted">{s.completedAt ? longDate(localDate(s.completedAt)) : ''}</span>
      </div>
      {s.games && s.games.length > 0 && (
        <div className="small" style={{ marginTop: 6 }}>
          {s.games.map((g, i) => (
            <div key={i}>
              Game {i + 1}
              {g.result && `: ${RESULT[g.result]}`}
              {g.opponent && ` vs ${g.opponent}`}
              {g.note && <span className="muted"> · {g.note}</span>}
              {g.link && (
                <>
                  {' '}
                  ·{' '}
                  <a href={g.link} target="_blank" rel="noreferrer">
                    open
                  </a>
                </>
              )}
              {g.flaggedGameId && <span className="badge" style={{ marginLeft: 6 }}>flagged</span>}
            </div>
          ))}
        </div>
      )}
      {s.ratingAfter !== undefined && <div className="small muted">Rating after: {s.ratingAfter}</div>}
      {analysed.length > 0 && (
        <div className="small" style={{ marginTop: 6 }}>
          Analysed: {analysed.map((g) => g.text).join(' · ')}
        </div>
      )}
      {s.note && (
        <div className="pre small" style={{ marginTop: 6 }}>
          {s.note}
        </div>
      )}
      {entries.length > 0 && (
        <div className="small" style={{ marginTop: 6 }}>
          {entries.map((e) => (
            <EntryLine key={e.id} e={e} names={names} />
          ))}
        </div>
      )}
    </div>
  )
}

function EntryLine({ e, names, showDate }: { e: WeightEntry; names: Map<string, string>; showDate?: boolean }) {
  const percentSplit = e.splits.map((s) => ({ trainingTypeId: s.trainingTypeId, percent: s.share * 100 }))
  return (
    <div className="entry-line">
      <div>
        {showDate && <span className="muted">{e.date} · </span>}
        <span className="badge">{e.source === 'feedback' ? 'feedback' : 'manual'}</span> {e.points > 0 ? '+' : ''}
        {round(e.points)} → {splitSummary(percentSplit, names)}
      </div>
      {e.detail && <div className="muted">{e.detail}</div>}
    </div>
  )
}

// ---------- Games ----------

function GamesSection({ games }: { games: FlaggedGame[] }) {
  const [show, setShow] = useState<'waiting' | 'analysed' | 'all'>('all')
  const list = games
    .filter((g) => show === 'all' || (show === 'analysed' ? g.status === 'analysed' : g.status !== 'analysed'))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
  return (
    <>
      <div className="seg-group" style={{ marginBottom: 12 }}>
        {(
          [
            ['all', 'All'],
            ['waiting', 'Waiting'],
            ['analysed', 'Analysed'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className={`seg ${show === id ? 'on' : ''}`} onClick={() => setShow(id)}>
            {label}
          </button>
        ))}
      </div>
      {list.length === 0 && <p className="muted">No games here.</p>}
      {list.map((g) => (
        <div className="card" key={g.id}>
          <GameHeader game={g} />
          <div className="pre" style={{ margin: '6px 0' }}>
            {g.text}
          </div>
          {g.link && (
            <a href={g.link} target="_blank" rel="noreferrer" className="small">
              Open game
            </a>
          )}
          {g.analysisNotes.map((n, i) => (
            <div key={i} className="small" style={{ marginTop: 8 }}>
              <div className="muted">Analysis, {n.date}</div>
              <div className="pre">{n.text}</div>
            </div>
          ))}
        </div>
      ))}
    </>
  )
}

// ---------- Weights ----------

const PRESETS = [
  ['30', '30 Days'],
  ['90', '90 Days'],
  ['365', '1 Year'],
  ['all', 'All'],
] as const

function earliestDate(h: HistoryData, today: IsoDate): IsoDate {
  const dates = [
    ...h.data.entries.map((e) => e.date),
    ...h.data.types.map((t) => localDate(t.createdAt)),
    ...h.data.sessions.filter((s) => s.completedAt).map((s) => localDate(s.completedAt!)),
  ].sort()
  const first = dates[0] ?? today
  const twoYears = addDays(today, -730)
  return first < twoYears ? twoYears : first
}

function WeightsSection({ h }: { h: HistoryData }) {
  const today = isoDate()
  const [typeId, setTypeId] = useState('')
  const [range, setRange] = useState<{ from: IsoDate; to: IsoDate; preset?: string }>({ from: addDays(today, -29), to: today, preset: '30' })
  const names = nameMap(h.data)
  const active = h.data.types.filter((t) => !t.archived).sort((a, b) => a.order - b.order)
  const slotOf = (id: string) => active.findIndex((t) => t.id === id)

  const setPreset = (p: string) =>
    setRange({ from: p === 'all' ? earliestDate(h, today) : addDays(today, -(Number(p) - 1)), to: today, preset: p })

  const from = range.from <= range.to ? range.from : range.to
  const { dates, series } = weightSeries(h.data, h.changes, from, range.to)
  // A chosen type shows alone; otherwise every type that had any weight in the range.
  const shown = series.filter((s) => (typeId ? s.id === typeId : s.values.some((v) => v !== null && v > 0)))
  const entries = filterEntries(h.data.entries, { typeId: typeId || undefined, from, to: range.to })

  return (
    <>
      {/* Filters: one row above everything they scope. */}
      <div className="card">
        <div className="field">
          <label htmlFor="hist-type">Type</label>
          <select id="hist-type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">All types</option>
            {active.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <div className="seg-group" style={{ marginBottom: 8 }}>
          {PRESETS.map(([id, label]) => (
            <button key={id} type="button" className={`seg ${range.preset === id ? 'on' : ''}`} onClick={() => setPreset(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <div className="field grow">
            <label htmlFor="hist-from">From</label>
            <input id="hist-from" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value, preset: undefined })} />
          </div>
          <div className="field grow">
            <label htmlFor="hist-to">To</label>
            <input id="hist-to" type="date" value={range.to} max={today} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value, preset: undefined })} />
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Weight Over Time</h3>
        {shown.length === 0 ? (
          <p className="small muted">{typeId ? 'This type had no weight in this range.' : 'No type had any weight in this range.'}</p>
        ) : (
          <WeightChart dates={dates} series={shown} slotOf={slotOf} />
        )}
      </div>

      <FeedbackCounts entries={h.data.entries} names={names} typeIds={active.map((t) => t.id)} today={today} />

      <div className="card">
        <h3>Weight Entries ({entries.length})</h3>
        {entries.length === 0 && <p className="small muted">No feedback or manual entries in this range.</p>}
        <div className="small">
          {entries.map((e) => (
            <EntryLine key={e.id} e={e} names={names} showDate />
          ))}
        </div>
      </div>
    </>
  )
}

function FeedbackCounts({ entries, names, typeIds, today }: { entries: WeightEntry[]; names: Map<string, string>; typeIds: string[]; today: IsoDate }) {
  const c30 = feedbackCounts(entries, today, 30)
  const c90 = feedbackCounts(entries, today, 90)
  const all = feedbackCounts(entries, today, null)
  return (
    <div className="card">
      <h3>Feedback Items per Type</h3>
      <table className="scores">
        <thead>
          <tr>
            <th>Type</th>
            <th>30 days</th>
            <th>90 days</th>
            <th>All</th>
          </tr>
        </thead>
        <tbody>
          {typeIds.map((id) => (
            <tr key={id}>
              <td>{names.get(id)}</td>
              <td>{c30.get(id) ?? 0}</td>
              <td>{c90.get(id) ?? 0}</td>
              <td>{all.get(id) ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">An item split between types counts for each of them.</p>
    </div>
  )
}

// ---------- Log ----------

function logText(item: LogItem): string {
  if (item.kind !== 'lastDone') {
    if (item.kind === 'base') return `Base weight ${round(item.oldValue)} → ${round(item.newValue)}`
    return item.endsAt
      ? `Temporary weight ${round(item.newValue)} until ${item.endsAt} (was ${round(item.oldValue)})`
      : `Temporary weight ended: ${round(item.oldValue)} → ${round(item.newValue)}`
  }
  const why = { manual: 'edited', newType: 'new type', restore: 'restored' }[item.reason]
  return item.oldValue !== undefined
    ? `Sessions since last done ${round(item.oldValue)} → ${round(item.newValue)} (${why})`
    : `Sessions since last done set to ${round(item.newValue)} (${why})`
}

function LogSection({ h }: { h: HistoryData }) {
  const names = nameMap(h.data)
  const log = changeLog(h.changes, h.data.overrides)
  if (log.length === 0) return <p className="muted">No manual weight changes or "last done" edits yet.</p>
  return (
    <div className="card small">
      {log.map((item, i) => (
        <div key={i} className="entry-line">
          <div className="row spread">
            <strong>{names.get(item.target) ?? '?'}</strong>
            <span className="muted">{longDate(localDate(item.at))}</span>
          </div>
          <div>{logText(item)}</div>
        </div>
      ))}
    </div>
  )
}
