import assert from 'node:assert/strict'
import test from 'node:test'
import { searchStations } from '../src/stationSearch.ts'

const hit = (name, area, modes = ['REGIONAL_RAIL']) => ({
  id: name, name, type: 'STOP', country: 'DE', areas: [{ name: area, default: true }], modes,
})
const noNearby = async () => []

test('real city aliases, spelling variants, prefixes and typos use the same search term', async () => {
  const expected = ['München Hbf', 'München Ost']
  for (const input of ['Munich', 'München', 'Munchen', 'Muenchen', '慕尼黑', '慕尼', 'Muni', 'Munih']) {
    const results = await searchStations(input, async query => query === 'münchen' ? [
      hit('München Ost', 'München'), hit('München (Bad Berka)', 'Bad Berka'), hit('München Hbf', 'München'),
      hit('München Hbf', 'München'), hit('München ZOB', 'München', ['BUS']),
    ] : [], noNearby)
    assert.deepEqual(results.map(s => s.name), expected, input)
  }
})

test('explicit station details and city qualifiers outrank other cities’ Hbf', async () => {
  const odds = [hit('Frankfurt (M) Hbf', 'Frankfurt am Main'), hit('Frankfurt (Oder)', 'Frankfurt (Oder)')]
  const east = await searchStations('Munich Ost', async query => {
    assert.equal(query, 'münchen ost')
    return [hit('München Hbf', 'München'), hit('München Ost', 'München')]
  }, noNearby)
  assert.equal(east[0].name, 'München Ost')
  const oder = await searchStations('Frankfurt (Oder)', async () => odds, noNearby)
  assert.deepEqual(oder.map(s => s.name), ['Frankfurt (Oder)'])
})

test('central-station lookups and nearby rail stations fill incomplete results', async () => {
  const calls = []
  const geocode = async query => {
    calls.push(query)
    return query.endsWith(' hbf') ? [hit('Düsseldorf Hbf', 'Düsseldorf')] : [hit('Düsseldorf-Bilk', 'Düsseldorf', [])]
  }
  const nearby = async () => [{ id: 'rail-stop', name: 'D-Bilk S' }]
  const results = await searchStations('杜塞尔多夫', geocode, nearby)
  assert.deepEqual(calls, ['düsseldorf', 'düsseldorf hbf'])
  assert.deepEqual(results.map(s => s.name), ['Düsseldorf Hbf', 'D-Bilk S'])
  const specific = await searchStations('Dusseldorf Bilk', geocode, nearby)
  assert.equal(specific[0].id, 'rail-stop')
})
