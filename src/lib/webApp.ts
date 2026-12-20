// Things only the website version needs (the Android app has its own versions).
import { Capacitor } from '@capacitor/core'

export function setupWebApp(): void {
  if (Capacitor.isNativePlatform()) return
  // Offline start (public/sw.js). Only in the built site: during development
  // a saved copy would hide the changes being made.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    })
  }
  // Ask the browser not to clear this app's data when it needs space.
  void navigator.storage?.persist?.().catch(() => false)
}
