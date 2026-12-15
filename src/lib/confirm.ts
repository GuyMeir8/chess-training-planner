// In-app confirmation, replacing window.confirm: same look everywhere (browser,
// phone, Android app) and clickable in tests. <ConfirmHost/> draws it.

export interface ConfirmRequest {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  /** Red confirm button, for removing or deleting things. */
  danger?: boolean
}

interface Open extends ConfirmRequest {
  resolve: (ok: boolean) => void
}

let current: Open | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Shows the confirm box; resolves true on confirm, false on cancel. */
export function askConfirm(req: ConfirmRequest): Promise<boolean> {
  current?.resolve(false) // only one at a time
  return new Promise((resolve) => {
    current = { ...req, resolve }
    emit()
  })
}

export function answerConfirm(ok: boolean) {
  const open = current
  current = null
  emit()
  open?.resolve(ok)
}

export function subscribeConfirm(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const currentConfirm = () => current
