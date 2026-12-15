// Unsaved form input that survives Back, switching tabs and reloading the page.
// Kept in the browser's localStorage, apart from the real data, and cleared on save.
import { useEffect, useState } from 'react'

const PREFIX = 'done-draft:'

/** Like useState, but remembered under `key`. Without a key it is plain useState. */
export function useStoredState<T>(key: string | undefined, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    if (key) {
      try {
        const raw = localStorage.getItem(PREFIX + key)
        if (raw !== null) return JSON.parse(raw) as T
      } catch {
        // Storage unavailable or corrupt: start fresh.
      }
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial
  })
  useEffect(() => {
    if (!key) return
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch {
      // Storage full or unavailable: the form still works, it just won't be remembered.
    }
  }, [key, value])
  return [value, setValue] as const
}

/** Forget one remembered value. */
export function forgetStored(key: string) {
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // ignore
  }
}

/** Forget every remembered Done form (after a session is saved). */
export function forgetAllDrafts() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k)
  } catch {
    // ignore
  }
}
