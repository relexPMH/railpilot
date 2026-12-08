import assert from 'node:assert/strict'
import test from 'node:test'
import { MIN_TRANSFER, feasible, transfers } from '../src/domain.ts'
import { branchPoints, findAlternatives, usableAlternatives } from '../src/guidance.ts'
import { AppError, detectLanguage, languages, messageFor, messages, translate } from '../src/messages.ts'
import { defaultPreferences, readPreferences, selectedLanguage, writePreferences } from '../src/preferences.ts'
import { addHistory, readHistory, writeHistory } from '../src/searchHistory.ts'

const storage = () => {
  const items = new Map()
  return { getItem: key => items.get(key), setItem: (key, value) => items.set(key, value) }
}

test('all catalog entries define three languages with the same interpolation variables', () => {
  const parts = text => [...text.matchAll(/\{(\w+)\}/g)].map(part => part[1]).sort()
  for (const [key, values] of Object.entries(messages)) {
    assert.equal(values.length, languages.length, key)
    for (const value of values) {
      assert.ok(value.trim(), key)
      assert.deepEqual(parts(value), parts(values[0]), key)
    }
  }
  assert.equal(translate('de', 'viewRoute', { from: 'Köln Hbf', to: 'München Hbf' }),
    'Reise von Köln Hbf nach München Hbf ansehen')
  assert.match(messageFor((key, params) => translate('en', key, params), new AppError('serviceError', { status: 503 })), /HTTP 503/)
  assert.match(messageFor((key, params) => translate('zh-CN', key, params), new AppError('rateLimited')), /请求过多/)
})

test('device language, explicit choice and every preference restore independently', () => {
  const saved = storage()
  assert.equal(detectLanguage(['fr-FR', 'de-DE', 'en-GB']), 'de')
  assert.equal(detectLanguage(['zh-Hans-CN', 'en-US']), 'zh-CN')
  assert.equal(detectLanguage(['ja-JP']), 'en')
  assert.equal(selectedLanguage(readPreferences(saved), ['de-DE']), 'de')
  const settings = { ...defaultPreferences, language: 'en', appearance: 'dark', transferMinutes: 15,
    refreshSeconds: 120, defaultStation: { id: 'real-id', name: 'Köln Hbf' }, autoAdvance: false, animations: false, startupAnimation: true }
  assert.equal(writePreferences(settings, saved), true)
  assert.deepEqual(readPreferences(saved), settings)
  assert.equal(selectedLanguage(readPreferences(saved), ['zh-CN']), 'en')
})

test('search history retains distinct local entries, removes duplicates and can be cleared', () => {
  const saved = storage()
  const entry = { origin: { id: 'a', name: 'A' }, destination: { id: 'b', name: 'B' }, departure: 60_000 }
  const initial = addHistory([], entry)
  assert.equal(writeHistory(addHistory(initial, entry), saved), true)
  assert.equal(readHistory(saved).length, 1)
  assert.equal(readHistory(saved)[0].destination.name, 'B')
  assert.equal(writeHistory([], saved), true)
  assert.deepEqual(readHistory(saved), [])
})

test('planner, backup and monitor share the user minimum and real walking lower bound', async () => {
  const minute = 60_000
  const a = { id: 'a', name: 'A' }, change = { id: 'x', name: 'X' }, b = { id: 'b', name: 'B' }
  const ride = (id, from, to, start, end) => ({ tripId: id, from, to,
    mode: 'REGIONAL_RAIL', start: start * minute, end: end * minute, duration: (end - start) * minute })
  const incoming = ride('in', a, change, 5, 15)
  const walk = { mode: 'WALK', duration: 9 * minute }
  const outbound = ride('out', change, b, 25, 60)
  const journey = { legs: [incoming, walk, outbound] }
  assert.equal(transfers(journey)[0].minimum, 9 * minute)
  assert.equal(feasible(journey, 0, MIN_TRANSFER), true)
  assert.equal(feasible(journey, 0, 15 * minute), false)
  const [point] = branchPoints(journey, a).slice(1)
  const candidate = { legs: [walk, ride('later', change, b, 27, 55)] }
  const muchLater = { legs: [walk, ride('much-later', change, b, 32, 63)] }
  assert.equal(usableAlternatives([candidate], point, 0, 0, 10 * minute).length, 1)
  assert.equal(usableAlternatives([candidate], point, 0, 0, 15 * minute).length, 0)
  const seen = []
  const provider = { async plan(from, to, time, more, fresh, minimum) {
    seen.push([from, to, time, minimum])
    return [candidate, muchLater]
  } }
  const alternatives = await findAlternatives(provider, point, b, 0, 0, false, 15 * minute)
  assert.deepEqual(alternatives, [muchLater])
  assert.ok(seen.length && seen.every(call => call[3] === 15 * minute))
})
