import assert from 'node:assert/strict'
import test from 'node:test'
import { arrival, feasible, rail, transfers, updateJourney } from '../src/domain.ts'
import { branchPoints, disruption, findAlternatives, switchJourney, usableAlternatives } from '../src/guidance.ts'
import { toEpoch } from '../src/time.ts'

// These isolated clock offsets exercise edge cases without calling a live service.
const origin = { id: 'alpha', name: 'Alpha' }
const hub = { id: 'hub', name: 'Hub' }
const destination = { id: 'omega', name: 'Omega' }
const minute = 60_000
function train(tripId, from, to, start, end) {
  return { tripId, from, to, mode: 'REGIONAL_RAIL', line: 'RE', start: start * minute, end: end * minute,
    scheduledStart: start * minute, scheduledEnd: end * minute, duration: (end - start) * minute, realtime: false, cancelled: false }
}
const incoming = train('incoming', origin, hub, 10, 30)
const main = { legs: [incoming, train('outgoing', hub, destination, 40, 60)] }
const later = { legs: [train('later', hub, destination, 50, 80)] }
const fastest = { legs: [train('faster', hub, destination, 55, 74)] }

test('a prediction updates a moved platform and flags a missed connection', () => {
  const updated = updateJourney(main, new Map([['incoming', { realtime: true, cancelled: false, stops: [
    { ...origin, departure: 10 * minute, scheduledDeparture: 10 * minute },
    { ...hub, arrival: 37 * minute, scheduledArrival: 30 * minute, track: '5', scheduledTrack: '1' },
  ] }]]))
  assert.equal(rail(updated)[0].to.track, '5')
  assert.equal(transfers(updated)[0].minimum, 8 * minute)
  assert.equal(transfers(updated)[0].margin, -5 * minute)
  assert.equal(disruption(updated, branchPoints(updated, origin), 24 * minute).index, 1)
})

test('cancellation and skipped stops have explicit failure states', () => {
  const cancelled = updateJourney(main, new Map([['outgoing', { stops: [], realtime: true, cancelled: true }]]))
  assert.equal(disruption(cancelled, branchPoints(cancelled, origin), 20 * minute).name, 'Hub')
  const skipped = { legs: [incoming, { ...main.legs[1], from: { ...hub, noBoarding: true } }] }
  assert.equal(feasible(skipped, 0), false)
})

test('alternatives exclude expired, duplicate, inaccessible and replaced departures', () => {
  const point = branchPoints(main, origin)[1]
  const walk = { mode: 'WALK', from: hub, to: hub, duration: 7 * minute }
  const inaccessible = { legs: [walk, train('inaccessible', hub, destination, 47, 68)] }
  const list = usableAlternatives([later, fastest, fastest, { legs: [main.legs[1]] }, inaccessible],
    point, 0, 46 * minute)
  assert.deepEqual(list, [fastest, later])
  assert.deepEqual(usableAlternatives(list, point, 0, 51 * minute), [fastest])
  const switched = switchJourney(main, point, fastest)
  assert.deepEqual(rail(switched).map(l => l.tripId), ['incoming', 'faster'])
  assert.equal(arrival(switched), 74 * minute)
  assert.equal(branchPoints(switched, origin)[1].outgoing.tripId, 'faster')
})

test('a bounded second search finds additional later connections', async () => {
  const point = branchPoints(main, origin)[1]
  let queries = 0
  const provider = { async plan(from, to, start) {
    assert.equal(from, 'hub')
    assert.equal(to, 'omega')
    queries++
    assert.equal(start, (queries === 1 ? 30 : 51) * minute)
    return queries === 1 ? [later] : [fastest]
  } }
  assert.deepEqual(await findAlternatives(provider, point, destination, 0, 0), [fastest, later])
})

test('ending a session prevents a follow-up alternative search', async () => {
  const controller = new AbortController()
  let queries = 0
  const provider = { async plan(_from, _to, _time, _more, _fresh, _minimum, signal) {
    assert.equal(signal, controller.signal)
    queries++
    controller.abort()
    return []
  } }
  await assert.rejects(
    findAlternatives(provider, branchPoints(main, origin)[1], destination, 0, 0, false, undefined, controller.signal),
    { name: 'AbortError' },
  )
  assert.equal(queries, 1)
})

test('Berlin departure times honor winter and summer offsets and ambiguous DST times', () => {
  assert.equal(toEpoch('2026-12-09T10:00'), Date.parse('2026-12-09T09:00:00Z'))
  assert.equal(toEpoch('2026-07-09T10:00'), Date.parse('2026-07-09T08:00:00Z'))
  assert.throws(() => toEpoch('2026-10-25T02:30'))
})
