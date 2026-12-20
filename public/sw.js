// Offline start for the installed website (not used inside the Android app).
// - The page itself (index.html): always asked from the server first, so a new
//   deploy shows up the next time the app opens. Offline, or if the server takes
//   more than 4 s, the saved copy is used instead.
// - Build files in /assets/ never change (new builds get new names), so the saved
//   copy is used whenever there is one.
// - After each fresh page, saved build files the new page no longer uses are removed.
// Your data is not here: it lives in the app's own database and syncs separately.
const CACHE = 'app-files'
const EXTRA = ['/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png']

// Every same-site file a page refers to (scripts, styles, icons).
function filesIn(html) {
  const found = new Set()
  for (const m of html.matchAll(/(?:src|href)="(\/[^"]*)"/g)) found.add(m[1])
  return [...found]
}

async function savePage(response) {
  const cache = await caches.open(CACHE)
  const html = await response.clone().text()
  await cache.put('/index.html', response.clone())
  const wanted = [...filesIn(html), ...EXTRA]
  // Goes through the list as it grows: scripts add the build files they load later
  // (such as the sync code), so those work offline too.
  for (let i = 0; i < wanted.length; i++) {
    const url = wanted[i]
    let saved = await cache.match(url, { ignoreVary: true })
    if (!saved) {
      try {
        const r = await fetch(url, { cache: 'no-cache' })
        if (r.ok) {
          await cache.put(url, r.clone())
          saved = r
        }
      } catch {
        // Offline right now: it gets saved next time.
      }
    }
    if (saved && url.startsWith('/assets/') && url.endsWith('.js')) {
      const code = await saved.text()
      // Build files name each other as "./name-hash.js" (same folder).
      for (const m of code.matchAll(/["'`]\.\/([\w.-]+\.(?:js|css))["'`]/g)) {
        const file = '/assets/' + m[1]
        if (!wanted.includes(file)) wanted.push(file)
      }
    }
  }
  // Drop old build files.
  const keep = new Set(wanted.map((u) => new URL(u, self.location.origin).href))
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname
    if (path.startsWith('/assets/') && !keep.has(req.url)) await cache.delete(req)
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    fetch('/index.html', { cache: 'no-cache' })
      .then((r) => (r.ok ? savePage(r) : undefined))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/__/')) return

  if (req.mode === 'navigate') {
    const fresh = fetch('/index.html', { cache: 'no-cache' }).then((r) => ({ r, copy: r.ok ? r.clone() : null }))
    event.waitUntil(fresh.then(({ copy }) => copy && savePage(copy)).catch(() => undefined))
    event.respondWith(
      withTimeout(
        fresh.then(({ r }) => r),
        4000,
      ).catch(async () => {
        const saved = await caches.match('/index.html', { ignoreVary: true })
        return saved ?? fresh.then(({ r }) => r)
      }),
    )
    return
  }

  if (url.pathname.startsWith('/assets/') || EXTRA.includes(url.pathname)) {
    event.respondWith(
      caches.match(req, { ignoreVary: true, ignoreSearch: true }).then(
        (saved) =>
          saved ??
          fetch(req).then(async (r) => {
            if (r.ok) await (await caches.open(CACHE)).put(req, r.clone())
            return r
          }),
      ),
    )
  }
})
