// History (SPEC.md §7): past sessions, weight entries with filters, feedback counts,
// the log of manual changes, and each type's weight over time. Pure functions.
import type { PlannerData } from './planner'
import type { IsoDate, LastDoneOverride, ScheduleTarget, Session, TrainingType, WeightChange, WeightEntry } from './types'
import { computeWeights, daysBetween } from './weights'

export function addDays(date: IsoDate, n: number): IsoDate {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + n))
  return d.toISOString().slice(0, 10)
}

/** Local calendar date of an ISO timestamp. */
export function localDate(iso: string): IsoDate {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// ---------- Sessions ----------

/** Completed sessions, newest first (Deep Analysis listed like any other, §3.5). */
export function pastSessions(sessions: Session[]): Session[] {
  return sessions.filter((s) => s.status === 'done').sort((a, b) => ((a.completedAt ?? '') < (b.completedAt ?? '') ? 1 : -1))
}

// ---------- Weight entries ----------

export interface EntryFilter {
  typeId?: string
  from?: IsoDate
  to?: IsoDate
}

/** Weight entries matching the filter, newest first. */
export function filterEntries(entries: WeightEntry[], f: EntryFilter): WeightEntry[] {
  return entries
    .filter((e) => (!f.typeId || e.splits.some((s) => s.trainingTypeId === f.typeId)) && (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
}

/**
 * Feedback items per type over the last `days` days (or all time). An item split
 * between types counts once for each of them.
 */
export function feedbackCounts(entries: WeightEntry[], today: IsoDate, days: number | null): Map<string, number> {
  const counts = new Map<string, number>()
  for (const e of entries) {
    if (e.source !== 'feedback') continue
    const age = daysBetween(e.date, today)
    if (age < 0 || (days !== null && age >= days)) continue
    for (const id of new Set(e.splits.map((s) => s.trainingTypeId))) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

// ---------- Log of manual changes ----------

export type LogItem =
  | { kind: 'base' | 'temporary'; at: string; target: string; oldValue: number; newValue: number; endsAt?: IsoDate }
  | { kind: 'lastDone'; at: string; target: ScheduleTarget; oldValue?: number; newValue: number; reason: LastDoneOverride['reason'] }

/** Base and temporary weight changes plus "last done" edits, newest first. */
export function changeLog(changes: WeightChange[], overrides: LastDoneOverride[]): LogItem[] {
  const items: LogItem[] = [
    ...changes.map((c): LogItem => ({ kind: c.kind, at: c.at, target: c.trainingTypeId, oldValue: c.oldValue, newValue: c.newValue, endsAt: c.endsAt })),
    ...overrides.map((o): LogItem => ({ kind: 'lastDone', at: o.at, target: o.target, oldValue: o.oldValue, newValue: o.sessionsSince, reason: o.reason })),
  ]
  return items.sort((a, b) => (a.at < b.at ? 1 : -1))
}

// ---------- Weight over time ----------

/** A type's base weight as it was at the end of `date`, undoing later logged changes. */
export function baseAt(type: TrainingType, changes: WeightChange[], date: IsoDate): number {
  const later = changes
    .filter((c) => c.trainingTypeId === type.id && c.kind === 'base' && localDate(c.at) > date)
    .sort((a, b) => (a.at < b.at ? -1 : 1))
  return later.length ? later[0].oldValue : type.baseWeight
}

export interface WeightSeries {
  id: string
  name: string
  /** One value per date; null before the type existed. */
  values: (number | null)[]
}

/**
 * Each active type's weight (what the scheduler used: temporary if active) on every
 * day from `from` to `to`, using the base weight as it was on that day.
 */
export function weightSeries(data: PlannerData, changes: WeightChange[], from: IsoDate, to: IsoDate): { dates: IsoDate[]; series: WeightSeries[] } {
  const dates: IsoDate[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d)
  const active = data.types.filter((t) => !t.archived).sort((a, b) => a.order - b.order)
  const series: WeightSeries[] = active.map((t) => ({ id: t.id, name: t.name, values: [] }))
  for (const date of dates) {
    const typesThen = active.map((t) => ({ ...t, baseWeight: baseAt(t, changes, date) }))
    const weights = computeWeights(typesThen, data.entries, data.temporaryWeights, data.settings, date)
    active.forEach((t, i) => {
      series[i].values.push(localDate(t.createdAt) > date ? null : (weights.get(t.id)?.effective ?? 0))
    })
  }
  return { dates, series }
}
