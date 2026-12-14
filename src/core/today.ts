// What the Today screen shows: SPEC.md §5.4 and §3.5 (queued Deep Analysis).
import type { Session } from './types'

export type TodayView =
  /** A queued Deep Analysis comes first. `displaced` is a frozen pick it replaces (to be discarded, not recorded). */
  | { kind: 'queued'; session: Session; displaced?: Session }
  /** The frozen pick, unchanged until done or skipped. */
  | { kind: 'frozen'; session: Session }
  /** Nothing frozen: ask the scheduler for a new pick. */
  | { kind: 'needsPick' }

const byPickedAt = (a: Session, b: Session) => (a.pickedAt < b.pickedAt ? -1 : 1)

export function resolveToday(sessions: Session[]): TodayView {
  const queued = sessions.filter((s) => s.status === 'queued').sort(byPickedAt)
  const pending = sessions.filter((s) => s.status === 'pending').sort(byPickedAt)
  const frozen = pending[pending.length - 1]

  if (queued.length > 0) {
    return frozen ? { kind: 'queued', session: queued[0], displaced: frozen } : { kind: 'queued', session: queued[0] }
  }
  if (frozen) return { kind: 'frozen', session: frozen }
  return { kind: 'needsPick' }
}
