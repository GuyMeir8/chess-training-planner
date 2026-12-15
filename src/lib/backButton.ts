// The phone's back button / back gesture (Android app only). It presses the last
// visible Back or Cancel button marked `data-back` (an open confirm box, a form, a
// sub-screen). With none showing, it goes to Today; on Today it sends the app to
// the background, as Android apps usually do.
import { Capacitor } from '@capacitor/core'

export function setupBackButton(leaveTab: () => boolean): () => void {
  if (!Capacitor.isNativePlatform()) return () => {}
  let remove: (() => void) | undefined
  let cancelled = false
  void import('@capacitor/app').then(async ({ App }) => {
    const handle = await App.addListener('backButton', () => {
      const backs = [...document.querySelectorAll<HTMLElement>('[data-back]')].filter((el) => el.offsetParent !== null)
      const last = backs[backs.length - 1]
      if (last) last.click()
      else if (!leaveTab()) void App.minimizeApp()
    })
    if (cancelled) void handle.remove()
    else remove = () => void handle.remove()
  })
  return () => {
    cancelled = true
    remove?.()
  }
}
