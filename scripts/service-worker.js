const prefix = 'railpilot-shell-'
const cacheName = prefix + '__RELEASE__'
const entry = '__ENTRY__'
const shell = __SHELL__

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(path => new Request(path, { cache: 'reload' })))))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'RAILPILOT_APPLY_UPDATE') event.waitUntil(self.skipWaiting())
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  const navigation = request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')
  if (!navigation && !shell.includes(url.pathname)) return
  event.respondWith(caches.open(cacheName).then(cache => cache.match(navigation ? entry : url.pathname))
    .catch(() => undefined).then(local => local ?? fetch(request)))
})
