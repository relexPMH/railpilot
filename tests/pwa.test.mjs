import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import test from 'node:test'
import { isFresh, scheduledJourney } from '../src/domain.ts'

test('the offline and expired live views use the original schedule without predictions or warnings from old data', () => {
  const live = { fetchedAt: 1000, legs: [{
    tripId: 'trip', realtime: true, cancelled: true,
    start: 3000, end: 6000, scheduledStart: 2000, scheduledEnd: 4000,
    from: { departure: 3000, scheduledDeparture: 2000, track: '9', scheduledTrack: '2', noBoarding: true },
    to: { arrival: 6000, arrivalReason: 'OBSERVED', scheduledArrival: 4000, track: '6' },
  }] }
  assert.equal(isFresh(live.fetchedAt, 150999), true)
  assert.equal(isFresh(live.fetchedAt, 151000), false)
  assert.equal(isFresh(undefined, 1100), false)
  const [leg] = scheduledJourney(live).legs
  assert.deepEqual([leg.start, leg.end, leg.from.track, leg.to.track], [2000, 4000, '2', undefined])
  assert.equal(leg.realtime, false)
  assert.equal(leg.cancelled, false)
  assert.equal(leg.to.arrivalReason, undefined)
  assert.equal(leg.from.noBoarding, undefined)
  assert.equal(live.legs[0].from.track, '9')
})

test('the service worker caches the app shell only, waits for approval and preserves unrelated caches', async () => {
  const handlers = new Map()
  const cached = new Map()
  const removed = []
  let activated = false
  let claimed = false
  const origin = 'https://railpilot.example'
  const entry = '/assets/shell-test.html'
  const source = (await readFile(new URL('../scripts/service-worker.js', import.meta.url), 'utf8'))
    .replace('__RELEASE__', 'test').replace('__ENTRY__', entry).replace('__SHELL__', JSON.stringify([entry, '/assets/test.js']))
  vm.runInNewContext(source, {
    self: {
      location: { origin }, addEventListener: (key, fn) => handlers.set(key, fn),
      skipWaiting: async () => { activated = true },
      clients: { claim: async () => { claimed = true } },
    },
    caches: {
      open: async () => ({
        addAll: async requests => requests.forEach(request => cached.set(request.path, request.path)),
        match: async path => cached.get(path),
      }),
      keys: async () => ['other-site-data', 'railpilot-shell-previous', 'railpilot-shell-test'],
      delete: async key => removed.push(key),
    },
    Request: class { constructor(path, options) { this.path = path; assert.equal(options.cache, 'reload') } },
    URL,
    fetch: async () => { throw Error('network offline') },
  })
  const dispatch = (name, args = {}) => {
    let result
    handlers.get(name)({ ...args, waitUntil: promise => { result = promise }, respondWith: promise => { result = promise } })
    return result
  }
  await dispatch('install')
  assert.equal(activated, false)
  assert.equal(await dispatch('fetch', { request: { url: origin + '/#trips', mode: 'navigate', method: 'GET' } }), entry)
  assert.equal(await dispatch('fetch', { request: { url: origin + '/assets/test.js', method: 'GET' } }), '/assets/test.js')
  assert.equal(dispatch('fetch', { request: { url: 'https://api.transitous.org/api/v5/trip', method: 'GET' } }), undefined)
  assert.equal(dispatch('fetch', { request: { url: origin + '/api/trip', method: 'GET' } }), undefined)
  await dispatch('message', { data: 'RAILPILOT_APPLY_UPDATE' })
  assert.equal(activated, true)
  await dispatch('activate')
  assert.deepEqual(removed, ['railpilot-shell-previous'])
  assert.equal(claimed, true)
})
