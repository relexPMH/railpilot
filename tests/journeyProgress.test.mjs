import assert from 'node:assert/strict'
import test from 'node:test'
import { branchPoints, disruption, switchJourney } from '../src/guidance.ts'
import { advanceObserved, confirmLeg, correctProgress, initialProgress, observedArrival, withCompletedLegs } from '../src/journeyProgress.ts'
import { rail, updateJourney } from '../src/domain.ts'

const minute = 60_000
const a = { id: 'a', name: 'A' }
const b = { id: 'b', name: 'B' }
const c = { id: 'c', name: 'C' }
const d = { id: 'd', name: 'D' }
const leg = (tripId, from, to, start, end, reason = 'PREDICTED') => ({
  tripId, mode: 'REGIONAL_RAIL', line: tripId,
  from, to: { ...to, arrivalReason: reason, arrival: end * minute },
  start: start * minute, end: end * minute, scheduledStart: start * minute, scheduledEnd: end * minute,
  duration: (end - start) * minute, realtime: true, cancelled: false,
})
const r11 = leg('R11', a, b, 5, 15, 'OBSERVED')
const r16 = leg('R16', b, c, 24, 36, 'OBSERVED')
const r142 = leg('R142', c, d, 45, 54)
const route = { legs: [r11, r16, r142] }

test('a prediction, a propagated delay and an elapsed schedule cannot confirm arrival', () => {
  for (const reason of ['PREDICTED', 'PROPAGATED', 'NO_RT_DATA', 'INCONSISTENT_RT']) {
    const train = leg('R11', a, b, 5, 15, reason)
    assert.equal(observedArrival(train, 90 * minute), undefined)
    assert.equal(advanceObserved(initialProgress, { legs: [train] }, 90 * minute, false), initialProgress)
  }
  assert.equal(advanceObserved(initialProgress, route, 14 * minute, false), initialProgress)
  const observedDeparture = { ...r11, to: { ...b, departureReason: 'OBSERVED', departure: 16 * minute } }
  assert.equal(observedArrival(observedDeparture, 17 * minute), 16 * minute)
})

test('arrival observations survive when the live response cannot match the boarding stop', () => {
  const planned = leg('R11', a, b, 5, 15, 'NO_RT_DATA')
  const live = new Map([['R11', { realtime: true, cancelled: false, stops: [{
    ...b, scheduledArrival: 15 * minute, arrival: 17 * minute, arrivalReason: 'OBSERVED',
  }] }]])
  const updated = updateJourney({ legs: [planned] }, live)
  assert.equal(advanceObserved(initialProgress, updated, 18 * minute, false).completed[0].at, 17 * minute)
})

test('observed arrivals move the current card one leg at a time; the final predicted leg awaits confirmation', () => {
  const first = advanceObserved(initialProgress, route, 16 * minute, false)
  assert.equal(first.completed[0].source, 'observed')
  assert.equal(rail(route)[first.completed.length].line, 'R16')
  const second = advanceObserved(first, withCompletedLegs(route, first), 40 * minute, false)
  assert.equal(rail(route)[second.completed.length].line, 'R142')
  assert.equal(advanceObserved(second, route, 70 * minute, false), second)
  const last = confirmLeg(second, route, 72 * minute)
  assert.equal(last.completed.length, 3)
  assert.equal(last.completed[2].source, 'manual')
})

test('a manual correction can reopen an observed leg and prevents immediately advancing it again', () => {
  const first = advanceObserved(initialProgress, route, 16 * minute, false)
  const corrected = correctProgress(first, route, 0, 17 * minute)
  assert.equal(corrected.completed.length, 0)
  assert.equal(advanceObserved(corrected, route, 18 * minute, false), corrected)
  const forward = correctProgress(corrected, route, 1, 25 * minute)
  assert.equal(advanceObserved(forward, route, 38 * minute, false).completed.length, 2)
})

test('a cancelled or missed leg stays unresolved and a route switch preserves completed history', () => {
  const first = advanceObserved(initialProgress, route, 16 * minute, false)
  const delayed = { ...first, completed: [{ ...first.completed[0], at: 22 * minute }] }
  const current = withCompletedLegs(route, delayed)
  const points = branchPoints(current, a)
  assert.equal(disruption(current, points, 25 * minute, 1)?.index, 1)
  assert.equal(advanceObserved(delayed, current, 40 * minute, true), delayed)
  assert.equal(advanceObserved({ ...delayed, boarded: true }, current, 40 * minute, false).completed.length, 2)
  const cancelled = { legs: [r11, { ...r16, cancelled: true }, r142] }
  assert.equal(advanceObserved(first, cancelled, 40 * minute, false), first)
  const alt = switchJourney(current, points[1], { legs: [leg('R20', b, d, 31, 51)] })
  assert.deepEqual(rail(withCompletedLegs(alt, delayed)).map(train => train.line), ['R11', 'R20'])
  assert.equal(rail(alt)[0].end, 22 * minute)
  assert.equal(delayed.completed[0].leg, r11)
})
