import type { IsoDate } from '../core/types'

/** The local calendar date as 'YYYY-MM-DD'. */
export function isoDate(d: Date = new Date()): IsoDate {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function isoNow(d: Date = new Date()): string {
  return d.toISOString()
}
