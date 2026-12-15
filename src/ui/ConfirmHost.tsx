// Draws the in-app confirm box (see lib/confirm.ts). Mounted once, in App.
import { useEffect, useSyncExternalStore } from 'react'
import { answerConfirm, currentConfirm, subscribeConfirm } from '../lib/confirm'

export function ConfirmHost() {
  const req = useSyncExternalStore(subscribeConfirm, currentConfirm)

  // Escape cancels, like any dialog.
  useEffect(() => {
    if (!req) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && answerConfirm(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [req])

  if (!req) return null
  return (
    <div className="dialog-backdrop" onClick={() => answerConfirm(false)}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="dialog-title">{req.title}</h3>
        {req.message && <p className="muted">{req.message}</p>}
        <div className="actions">
          <button data-back onClick={() => answerConfirm(false)}>{req.cancelLabel ?? 'Cancel'}</button>
          <button className={req.danger ? 'danger-solid' : 'primary'} autoFocus onClick={() => answerConfirm(true)}>
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
