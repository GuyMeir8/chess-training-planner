// Data model, following SPEC.md §8.
// Dates are stored as ISO calendar-date strings: 'YYYY-MM-DD'.
// Timestamps (pickedAt, completedAt, at) are full ISO date-time strings.

export type IsoDate = string

export interface Block {
  minutes: number
  activity: string
}

export interface TrainingType {
  id: string
  name: string
  blocks: Block[]
  triggers: string[]
  description: string
  baseWeight: number
  archived: boolean
  order: number
  createdAt: string
}

export interface RapidConfig {
  blocks: Block[]
  description: string
}

export interface DeepAnalysisConfig {
  blocks: Block[]
  description: string
}

export interface SessionFrame {
  start: string
  end: string
  generalNotes: string
}

export interface TemporaryWeight {
  id: string
  trainingTypeId: string
  value: number
  startsAt: IsoDate
  /** Last day (inclusive) the temporary weight applies. */
  endsAt: IsoDate
  /** If ended early: the day it stopped applying (exclusive). */
  endedEarlyAt?: IsoDate
}

export interface WeightChange {
  id: string
  trainingTypeId: string
  at: string
  kind: 'temporary' | 'base'
  oldValue: number
  newValue: number
  endsAt?: IsoDate
}

/** 'rapid' or a training type id. */
export type ScheduleTarget = string
export const RAPID = 'rapid'
/** Marks a queued Deep Analysis in the projection. Never a scheduler target (§3.5). */
export const DEEP_ANALYSIS = 'deepAnalysis' as const

export interface LastDoneOverride {
  id: string
  target: ScheduleTarget
  at: string
  /** since(x) at the moment the override was made. */
  sessionsSince: number
  /** Number of counted (training + Rapid, completed) sessions at that moment. */
  atSessionCount: number
  reason: 'newType' | 'restore' | 'manual'
  /** For manual edits: since(x) just before the edit, for the history log. */
  oldValue?: number
}

export type SessionKind = 'training' | 'rapid' | 'deepAnalysis'
export type SessionStatus = 'queued' | 'pending' | 'done' | 'skipped'

export interface GameRecord {
  link?: string
  result?: 'win' | 'draw' | 'loss'
  note?: string
  pgn?: string
  opponent?: string
  colour?: 'white' | 'black'
  myRating?: number
  endTime?: string
  source: 'manual' | 'chesscom'
  flaggedGameId?: string
}

export interface Session {
  id: string
  kind: SessionKind
  trainingTypeId?: string
  status: SessionStatus
  analysedGameIds?: string[]
  pickedAt: string
  completedAt?: string
  wasOverride: boolean
  note?: string
  games?: GameRecord[]
  ratingAfter?: number
  snapshot?: PickSnapshot
}

export interface Split {
  trainingTypeId: string
  /** Fraction 0..1; the splits of one entry sum to 1. */
  share: number
}

export interface WeightEntry {
  id: string
  source: 'feedback' | 'manual'
  sessionId?: string
  date: IsoDate
  points: number
  splits: Split[]
  detail: string
  gameIndexes?: number[]
}

export interface FlaggedGame {
  id: string
  source: 'rapidSession' | 'otb'
  sessionId?: string
  date: IsoDate
  text: string
  link?: string
  pgn?: string
  opponent?: string
  result?: 'win' | 'draw' | 'loss'
  status: 'pending' | 'partial' | 'analysed'
  analysisNotes: { sessionId: string; date: IsoDate; text: string }[]
}

export interface Settings {
  decayEnabled: boolean
  decayStartDays: number
  decayEndDays: number
  defaultBaseWeight: number
  pointsPerFeedback: number
  inclusionThreshold: number
  projectionLength: number
  rapidGamesPerSession: number
  chessComUsername?: string
}

export const DEFAULT_SETTINGS: Settings = {
  decayEnabled: true,
  decayStartDays: 30,
  decayEndDays: 90,
  defaultBaseWeight: 0,
  pointsPerFeedback: 1,
  inclusionThreshold: 1,
  projectionLength: 10,
  rapidGamesPerSession: 2,
}

/** What the scheduler saw when it made a pick (stored on the session, §8). */
export interface PickSnapshot {
  weights: Record<string, number>
  targets: Record<ScheduleTarget, number>
  since: Record<ScheduleTarget, number>
  scores: Record<ScheduleTarget, number>
  /** Which rule decided the pick. */
  rule: 'score' | 'noRepeat' | 'rapidGuarantee'
}
