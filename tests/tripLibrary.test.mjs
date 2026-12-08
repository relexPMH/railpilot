import assert from 'node:assert/strict'
import test from 'node:test'
import { journeyKey, libraryStorageKey, putLibraryTrip, readLibrary, writeLibrary } from '../src/tripLibrary.ts'
import { initialProgress, liveStorageKey, readJourney, saveJourney } from '../src/journeyProgress.ts'
import { exportLocalBackup, importLocalBackup, parseLocalBackup } from '../src/localBackup.ts'
import { defaultPreferences, readPreferences, writePreferences } from '../src/preferences.ts'
import { verifySavedTrip } from '../src/verifySavedTrip.ts'

const start = Date.parse('2026-12-10T09:00:00Z')
const minute = 60_000
const a = { id: 'a', name: 'Berlin Hauptbahnhof' }
const b = { id: 'b', name: 'Leipzig Hbf' }
const h = { id: 'h', name: 'Hub' }
function service(tripId, from, to, startTime, endTime) {
  return {
    tripId, mode: 'REGIONAL_RAIL', line: tripId,
    from: { ...from, departure: startTime, scheduledDeparture: startTime, track: '1' },
    to: { ...to, arrival: endTime, scheduledArrival: endTime, track: '2' },
    start: startTime, end: endTime, scheduledStart: startTime, scheduledEnd: endTime,
    duration: endTime - startTime, realtime: false, cancelled: false, ticket: 'regional-tariff',
  }
}
const original = service('RE1', a, b, start, start + 75 * minute)
const route = { id: 1, origin: a, destination: b, departure: start - minute, journey: { legs: [original] } }
const later = { legs: [service('RB20', a, b, start + 15 * minute, start + 95 * minute)] }
const response = leg => ({ realtime: true, cancelled: false, stops: [leg.from, leg.to] })

test('ending a journey cannot restore a live session on reload and keeps its bookmark', () => {
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
  const saved = putLibraryTrip([], route, 'saved').trips
  const active = { route, progress: initialProgress }
  assert.equal(writeLibrary(saved, storage), true)
  assert.equal(saveJourney(active, storage), true)
  assert.deepEqual(readJourney(storage), active)
  assert.equal(saveJourney(undefined, storage), true)
  assert.equal(values.has(liveStorageKey), false)
  assert.equal(readJourney(storage), undefined)
  assert.deepEqual(readLibrary(storage), saved)
})

test('a local migration merges bookmarks, applies settings and leaves the active session untouched', () => {
  const storage = () => {
    const values = new Map()
    return {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    }
  }
  const original = storage()
  const target = storage()
  const saved = putLibraryTrip([], route, 'saved').trips
  const distinct = { ...route, journey: later }
  writeLibrary(saved, original)
  writeLibrary(putLibraryTrip([], distinct, 'saved').trips, target)
  writePreferences({ ...defaultPreferences, language: 'de', refreshSeconds: 60 }, original)
  saveJourney({ route, progress: initialProgress }, target)
  const backup = parseLocalBackup(exportLocalBackup(original))
  assert.equal(backup.trips.length, 1)
  assert.equal(importLocalBackup(backup, target).length, 2)
  assert.equal(importLocalBackup(backup, target).length, 2)
  assert.equal(readPreferences(target).language, 'de')
  assert.equal(readPreferences(target).refreshSeconds, 60)
  assert.equal(readJourney(target).route.id, route.id)
  assert.throws(() => parseLocalBackup(JSON.stringify({ version: 1, preferences: {}, trips: [{ route: {} }] })))
})

test('outbound and return snapshots persist independently and sort chronologically', () => {
  const outbound = putLibraryTrip([], route, 'out')
  const nextDay = start + 24 * 60 * minute
  const returned = {
    ...route, origin: b, destination: a, departure: nextDay,
    journey: { legs: [service('RE2', b, a, nextDay, nextDay + 75 * minute)] },
  }
  const both = putLibraryTrip(putLibraryTrip([], returned, 'return').trips, route, 'out').trips
  assert.deepEqual(both.map(t => t.id), ['out', 'return'])
  assert.notEqual(journeyKey(returned), journeyKey(route))
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  assert.equal(writeLibrary(both, storage), true)
  assert.deepEqual(readLibrary(storage), both)
  assert.equal(readLibrary(storage)[0].route.journey.legs[0].from.track, '1')
  values.set(libraryStorageKey, '{invalid')
  assert.deepEqual(readLibrary(storage), [])
  assert.equal(outbound.item.id, 'out')
})

test('the same trains searched at another time do not create duplicate bookmarks', () => {
  const first = putLibraryTrip([], route, 'saved')
  const same = { ...route, id: 42, origin: { ...a, name: 'Berlin Hbf' }, departure: start - 10 * minute,
    journey: { legs: [{ ...original, scheduledStart: start + minute }] } }
  const duplicate = putLibraryTrip(first.trips, same)
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.item.id, 'saved')
  assert.equal(duplicate.trips.length, 1)
  const updated = putLibraryTrip(first.trips, { ...route, journey: later }, 'saved')
  assert.equal(updated.trips.length, 1)
  assert.equal(updated.item.id, 'saved')
  assert.equal(updated.item.route.journey.legs[0].line, 'RB20')
})

test('reopening obtains fresh data and reports a timing and platform change on the original train', async () => {
  const calls = []
  const provider = {
    async plan(from, to, time, more, fresh) { calls.push([from, to, time, more, fresh]); return [later] },
    async trip(id, fresh) {
      calls.push([id, fresh])
      return response({ ...original, from: { ...original.from, track: '5', departure: start + 3 * minute } })
    },
  }
  const verified = await verifySavedTrip(provider, route, start - 2 * minute)
  assert.deepEqual(calls, [['a', 'b', start - minute, true, true], ['RE1', true]])
  assert.equal(verified.state, 'changed')
  assert.equal(verified.journey.legs[0].tripId, 'RE1')
  assert.equal(verified.journey.legs[0].from.track, '5')
  assert.equal(verified.changes.length, 2)
  assert.equal(route.journey.legs[0].from.track, '1')
  assert.equal(verified.replacement, undefined)
})

test('a cancelled or unconfirmed route is retained and a different route is only offered', async () => {
  const provider = {
    async plan() { return [later] },
    async trip() { return { realtime: true, cancelled: true, stops: [] } },
  }
  const cancelled = await verifySavedTrip(provider, route, start - 2 * minute)
  assert.equal(cancelled.state, 'disrupted')
  assert.equal(cancelled.journey.legs[0].cancelled, true)
  assert.equal(cancelled.replacement, later)
  const unavailable = await verifySavedTrip({ ...provider, async trip() { throw Error('unavailable') } }, route, start - 2 * minute)
  assert.equal(unavailable.state, 'unverified')
  assert.equal(unavailable.partial, true)
  assert.equal(unavailable.journey.legs[0].tripId, 'RE1')
  assert.equal(unavailable.replacement, later)
})

test('fresh confirmation of the original path can come from the route planner', async () => {
  const first = service('RE1', a, h, start, start + 30 * minute)
  const second = service('RE2', h, b, start + 40 * minute, start + 75 * minute)
  const connecting = { ...route, journey: { legs: [first, second] } }
  const provider = {
    async plan() { return [connecting.journey] },
    async trip() { throw Error('unavailable') },
  }
  const verified = await verifySavedTrip(provider, connecting, start - 2 * minute)
  assert.equal(verified.state, 'current')
  assert.equal(verified.partial, true)
  assert.equal(verified.journey.legs.length, 2)
})
