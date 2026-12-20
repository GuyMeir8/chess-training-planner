// The phone's back button / back gesture. It presses the last visible Back or Cancel
// button marked `data-back` (an open confirm box, a form, a sub-screen). With none
// showing, it goes to Today. On Today it leaves the app, as phone apps usually do.
//
// Android app: Capacitor reports the button directly.
// Website (installed on the phone, or in a browser): the app never changes page, so
// the browser's Back would leave it. While there is something to go back from, one
// extra history entry (the "guard") is kept; Back removes it, and the app does the
// step above instead of leaving. With nothing to go back from, the guard is taken
// away so the next Back leaves normally.
import { Capacitor } from '@capacitor/core'

export interface BackTarget {
  isOnToday: () => boolean
  goToday: () => void
}

function visibleBacks(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-back]')].filter((el) => el.offsetParent !== null)
}

/** Does one back step; false when there was nothing to go back from. */
function stepBack(target: BackTarget): boolean {
  const backs = visibleBacks()
  const last = backs[backs.length - 1]
  if (last) {
    last.click()
    return true
  }
  if (!target.isOnToday()) {
    target.goToday()
    return true
  }
  return false
}

export function setupBackButton(target: BackTarget): () => void {
  return Capacitor.isNativePlatform() ? setupNative(target) : setupWeb(target)
}

function setupNative(target: BackTarget): () => void {
  let remove: (() => void) | undefined
  let cancelled = false
  void import('@capacitor/app').then(async ({ App }) => {
    const handle = await App.addListener('backButton', () => {
      if (!stepBack(target)) void App.minimizeApp()
    })
    if (cancelled) void handle.remove()
    else remove = () => void handle.remove()
  })
  return () => {
    cancelled = true
    remove?.()
  }
}

const GUARD = 'back-guard'

function setupWeb(target: BackTarget): () => void {
  let armed = (history.state as { [GUARD]?: boolean } | null)?.[GUARD] === true
  let removing = false // we called history.back() ourselves to take the guard away
  let frame = 0

  const needsGuard = () => !target.isOnToday() || visibleBacks().length > 0

  const update = () => {
    frame = 0
    if (removing) return
    const want = needsGuard()
    if (want && !armed) {
      history.pushState({ ...(history.state as object | null), [GUARD]: true }, '')
      armed = true
    } else if (!want && armed) {
      removing = true
      history.back()
    }
  }
  const schedule = () => {
    if (!frame) frame = window.setTimeout(update, 0)
  }

  const onPop = () => {
    armed = false
    if (removing) removing = false
    else stepBack(target)
    schedule()
  }

  window.addEventListener('popstate', onPop)
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, { childList: true, subtree: true })
  schedule()

  return () => {
    window.removeEventListener('popstate', onPop)
    observer.disconnect()
    if (frame) clearTimeout(frame)
  }
}
