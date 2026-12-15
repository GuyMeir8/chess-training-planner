// The number settings of SPEC.md §6, as typed in the form, and their checks.
import type { Settings } from './types'
import { parseNum } from '../lib/num'

export interface SettingsDraft {
  decayEnabled: boolean
  decayStartDays: string
  decayEndDays: string
  defaultBaseWeight: string
  pointsPerFeedback: string
  inclusionThreshold: string
  projectionLength: string
  rapidGamesPerSession: string
}

export function toDraft(s: Settings): SettingsDraft {
  return {
    decayEnabled: s.decayEnabled,
    decayStartDays: String(s.decayStartDays),
    decayEndDays: String(s.decayEndDays),
    defaultBaseWeight: String(s.defaultBaseWeight),
    pointsPerFeedback: String(s.pointsPerFeedback),
    inclusionThreshold: String(s.inclusionThreshold),
    projectionLength: String(s.projectionLength),
    rapidGamesPerSession: String(s.rapidGamesPerSession),
  }
}

/** Field → problem, for every field that is wrong. Empty when the draft can be saved. */
export function settingsErrors(d: SettingsDraft): Partial<Record<keyof SettingsDraft, string>> {
  const e: Partial<Record<keyof SettingsDraft, string>> = {}
  const whole = (k: keyof SettingsDraft, min: number, max: number) => {
    const n = parseNum(d[k] as string)
    if (!Number.isInteger(n) || n < min || n > max) e[k] = `A whole number from ${min} to ${max}.`
  }
  const atLeast = (k: keyof SettingsDraft, min: number, strict = false) => {
    const n = parseNum(d[k] as string)
    if (Number.isNaN(n) || (strict ? n <= min : n < min)) e[k] = strict ? `A number above ${min}.` : `A number, ${min} or more.`
  }
  // Decay days are checked even when decay is off, so turning it on later can't break.
  whole('decayStartDays', 0, 3650)
  whole('decayEndDays', 1, 3650)
  if (!e.decayStartDays && !e.decayEndDays && parseNum(d.decayStartDays) >= parseNum(d.decayEndDays)) {
    e.decayEndDays = 'Must be later than the decay start.'
  }
  atLeast('defaultBaseWeight', 0)
  atLeast('pointsPerFeedback', 0, true)
  atLeast('inclusionThreshold', 0)
  whole('projectionLength', 1, 50)
  whole('rapidGamesPerSession', 1, 10)
  return e
}

/** Applies a valid draft on top of the stored settings (keeps the chess.com username). */
export function applyDraft(s: Settings, d: SettingsDraft): Settings {
  return {
    ...s,
    decayEnabled: d.decayEnabled,
    decayStartDays: parseNum(d.decayStartDays),
    decayEndDays: parseNum(d.decayEndDays),
    defaultBaseWeight: parseNum(d.defaultBaseWeight),
    pointsPerFeedback: parseNum(d.pointsPerFeedback),
    inclusionThreshold: parseNum(d.inclusionThreshold),
    projectionLength: parseNum(d.projectionLength),
    rapidGamesPerSession: parseNum(d.rapidGamesPerSession),
  }
}
