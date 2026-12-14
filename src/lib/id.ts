// Random ids. crypto.randomUUID() is not used because it only exists on HTTPS pages,
// and the phone opens the dev server over plain HTTP on Wi-Fi.
export function newId(): string {
  const random = Math.random().toString(36).slice(2, 10)
  return `${Date.now().toString(36)}-${random}`
}
