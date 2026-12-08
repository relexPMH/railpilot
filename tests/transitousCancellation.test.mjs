import assert from 'node:assert/strict'
import test from 'node:test'
import { transitous } from '../src/transitous.ts'

test('ending the only consumer of an in-flight trip cancels the HTTP request', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers()
  const released = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      released.resolve()
      reject(signal.reason)
    }, { once: true })
    started.resolve()
  }))

  const controller = new AbortController()
  const pending = assert.rejects(transitous.trip('single-consumer', false, controller.signal), { name: 'AbortError' })
  await started.promise
  controller.abort()
  await Promise.all([pending, released.promise])
})

test('ending live tracking leaves another screen’s shared trip request running', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers()
  const response = Promise.withResolvers()
  const fetch = t.mock.method(globalThis, 'fetch', (_url, { signal }) => {
    started.resolve(signal)
    return response.promise
  })

  const id = 'shared-consumers'
  const controller = new AbortController()
  const live = assert.rejects(transitous.trip(id, false, controller.signal), { name: 'AbortError' })
  const other = transitous.trip(id)
  const requestSignal = await started.promise
  controller.abort()
  await live
  assert.equal(requestSignal.aborted, false)
  response.resolve(Response.json({
    legs: [{ tripId: id, mode: 'REGIONAL_RAIL', from: { name: 'A' }, to: { name: 'B' } }],
  }))
  assert.deepEqual((await other).stops.map(stop => stop.name), ['A', 'B'])
  assert.equal(fetch.mock.callCount(), 1)
})
