// Deep Analysis (SPEC.md §3.5): the flagged games backlog, Log OTB game, starting a
// Deep Analysis (instead of today's pick, or queued next) and finishing one.
// Deep Analysis is invisible to the scheduler: it never appears in its history.
import { feedbackEntry, splitError } from '../core/feedback'
import type { FeedbackDraft } from '../core/feedback'
import type { FlaggedGame, IsoDate, Session } from '../core/types'
import { isoDate, isoNow } from '../lib/dates'
import { newId } from '../lib/id'
import type { PlannerDb } from './db'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Games still waiting for analysis (pending or partly analysed), oldest first. */
export function waitingGames(games: FlaggedGame[]): FlaggedGame[] {
  return games
    .filter((g) => g.status !== 'analysed')
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1))
}

// ---------- The backlog ----------

export interface OtbDraft {
  text: string
  date: IsoDate
}

export function otbError(d: OtbDraft): string | null {
  if (!d.text.trim()) return 'Write something about the game.'
  if (!ISO_DATE.test(d.date)) return 'Pick a date.'
  return null
}

/** Log OTB game: one text field and a date; the game is flagged when saved. */
export async function logOtbGame(db: PlannerDb, d: OtbDraft): Promise<string> {
  const e = otbError(d)
  if (e) throw new Error(e)
  const game: FlaggedGame = { id: newId(), source: 'otb', date: d.date, text: d.text.trim(), status: 'pending', analysisNotes: [] }
  await db.flaggedGames.add(game)
  return game.id
}

/** Fix a flagged game's text or date. */
export async function editFlaggedGame(db: PlannerDb, id: string, d: OtbDraft): Promise<void> {
  const e = otbError(d)
  if (e) throw new Error(e)
  await db.flaggedGames.update(id, { text: d.text.trim(), date: d.date })
}

/**
 * Remove a game from the backlog (flagged by mistake). Not allowed once it has
 * analysis notes, since those are the main record. A Rapid game stays in its
 * session, just no longer flagged.
 */
export async function unflagGame(db: PlannerDb, id: string): Promise<void> {
  await db.transaction('rw', db.flaggedGames, db.sessions, async () => {
    const g = await db.flaggedGames.get(id)
    if (!g) return
    if (g.analysisNotes.length > 0) throw new Error('This game has analysis notes, so it stays.')
    if (g.sessionId) {
      const s = await db.sessions.get(g.sessionId)
      if (s?.games) {
        await db.sessions.update(s.id, {
          games: s.games.map((x) => (x.flaggedGameId === id ? { ...x, flaggedGameId: undefined } : x)),
        })
      }
    }
    await db.flaggedGames.delete(id)
  })
}

// ---------- Starting one ----------

function newDeepAnalysis(now: Date): Session {
  return { id: newId(), kind: 'deepAnalysis', status: 'queued', pickedAt: isoNow(now), wasOverride: true }
}

/**
 * Today's "Deep analysis instead": replaces the frozen pick, which is discarded
 * (not recorded), so it stays due.
 */
export async function deepAnalysisInstead(db: PlannerDb, now = new Date()): Promise<Session> {
  return db.transaction('rw', db.sessions, async () => {
    const all = await db.sessions.toArray()
    const open = all.filter((s) => s.status === 'pending' || s.status === 'queued')
    if (open.some((s) => s.kind === 'deepAnalysis')) throw new Error('A Deep Analysis is already up next.')
    await db.sessions.bulkDelete(open.map((s) => s.id))
    const session = newDeepAnalysis(now)
    await db.sessions.add(session)
    return session
  })
}

/** Plan's "Deep analysis next": queues one more, shown on Today before the scheduler's pick. */
export async function queueDeepAnalysis(db: PlannerDb, now = new Date()): Promise<Session> {
  return db.transaction('rw', db.sessions, async () => {
    // Keep the queue in press order even if two presses share a millisecond.
    const queued = (await db.sessions.where('status').equals('queued').toArray()).map((s) => s.pickedAt).sort()
    const last = queued[queued.length - 1]
    const at = last && last >= isoNow(now) ? new Date(new Date(last).getTime() + 1) : now
    const session = newDeepAnalysis(at)
    await db.sessions.add(session)
    return session
  })
}

/** Cancel a Deep Analysis that hasn't been done. The scheduler carries on as if it never happened. */
export async function cancelDeepAnalysis(db: PlannerDb, id: string): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    const s = await db.sessions.get(id)
    if (s?.kind === 'deepAnalysis' && s.status === 'queued') await db.sessions.delete(id)
  })
}

// ---------- Finishing one ----------

export interface AnalysedGameDraft {
  gameId: string
  status: 'partial' | 'analysed'
  notes: string
}

export interface DeepAnalysisDoneInput {
  games: AnalysedGameDraft[]
  feedback: FeedbackDraft[]
}

export function deepAnalysisDoneError(input: DeepAnalysisDoneInput): string | null {
  for (const f of input.feedback) {
    const e = splitError(f.split)
    if (e) return e
  }
  return null
}

/**
 * Done: sets each chosen game's status and appends this session's notes to it
 * (a game analysed over two sessions keeps both). Feedback is optional and dated today.
 */
export async function completeDeepAnalysis(db: PlannerDb, sessionId: string, input: DeepAnalysisDoneInput, now = new Date()): Promise<void> {
  const error = deepAnalysisDoneError(input)
  if (error) throw new Error(error)
  const date = isoDate(now)
  await db.transaction('rw', db.sessions, db.flaggedGames, db.weightEntries, db.config, async () => {
    const session = await db.sessions.get(sessionId)
    if (!session || session.kind !== 'deepAnalysis' || session.status !== 'queued') throw new Error('This is not an open Deep Analysis.')
    const points = (await db.getConfig('settings'))?.pointsPerFeedback ?? 1

    for (const g of input.games) {
      const game = await db.flaggedGames.get(g.gameId)
      if (!game) throw new Error('A chosen game no longer exists.')
      const text = g.notes.trim()
      await db.flaggedGames.update(g.gameId, {
        status: g.status,
        analysisNotes: text ? [...game.analysisNotes, { sessionId, date, text }] : game.analysisNotes,
      })
    }
    for (const f of input.feedback) {
      await db.weightEntries.add(feedbackEntry(f, { id: newId(), sessionId, date, points }))
    }
    await db.sessions.update(sessionId, {
      status: 'done',
      completedAt: isoNow(now),
      analysedGameIds: input.games.map((g) => g.gameId),
    })
  })
}
