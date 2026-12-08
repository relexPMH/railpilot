import assert from 'node:assert/strict'
import test from 'node:test'
import { assessTicket, legFareEvidence, ticketConfirmed } from '../src/ticketPolicy.ts'
import { branchPoints, usableAlternatives } from '../src/guidance.ts'

const a = { id: 'de-DELFI_de:08111:6115', name: 'Stuttgart' }
const b = { id: 'de-DELFI_de:08136:1000', name: 'Aalen' }
const ordinary = { mode: 'REGIONAL_RAIL', routeType: 106, operator: 'Arverio Baden-Württemberg GmbH', reservation: 'NONE' }
const pass = { name: 'Deutschland-Ticket', amount: 63, currency: 'EUR' }
const surcharge = { name: 'Historik-Zuschlag', amount: 14, currency: 'EUR' }

test('ordinary regional services qualify by category and participating operator, regardless of branding', () => {
  const services = [
    { ...ordinary, name: 'MEX13' },
    { ...ordinary, name: 'IRE 200', operator: 'DB Regio AG Baden-Württemberg' },
    { ...ordinary, name: 'RRX RE1', operator: 'National Express' },
    { ...ordinary, name: 'RB31', operator: 'metronom' },
    { ...ordinary, name: 'S6', mode: 'SUBURBAN', routeType: 109, operator: 'S-Bahn Berlin GmbH' },
    { ...ordinary, name: 'RS2', operator: 'NordWestBahn GmbH' },
    { ...ordinary, name: '', operator: 'Ostdeutsche Eisenbahn GmbH' },
  ]
  for (const service of services) assert.equal(assessTicket(service, [a, b]), 'regional-tariff', service.name)
})

test('the regional mode and an RE label do not override conflicting service metadata', () => {
  for (const overrides of [
    { operator: 'DB Fernverkehr (Codesharing)' }, { name: 'IC87 / RE87' }, { name: 'MEX13 SEV' },
    { operator: 'Harzer Schmalspurbahn' }, { reservation: 'COMPULSORY' }, { mode: 'BUS' }, { mode: 'SUBWAY' },
    { mode: 'TRAM' }, { mode: 'HIGHSPEED_RAIL' }, { routeType: 107 }, { operator: 'Unconfirmed Tourist Line' },
  ]) {
    assert.equal(ticketConfirmed(assessTicket({ ...ordinary, name: 'RE1', ...overrides }, [a, b])), false)
  }
  assert.equal(assessTicket({ ...ordinary, name: 'RE1' }, [a, { ...b, id: 'at:43:117' }]), 'unknown')
})

test('only a fare scoped to the ride counts, and a required additional product excludes it', () => {
  const fares = [{ effectiveFareLegProducts: [[[pass]], [[{ name: 'Einzelticket', currency: 'EUR', amount: 4 }]]] }]
  assert.equal(legFareEvidence(fares, 0, 0), 'covered')
  assert.equal(legFareEvidence(fares, 0, 1), undefined)
  assert.equal(legFareEvidence(fares, 1, 0), undefined)
  assert.equal(legFareEvidence([{ effectiveFareLegProducts: [[[pass, surcharge]]] }], 0, 0), 'extra')
  assert.equal(legFareEvidence([{ ...fares[0], rule: 'A_AB', transferProducts: [surcharge] }], 0, 1), 'extra')
  assert.equal(legFareEvidence([{ rule: 'AB', transferProducts: [pass] }], 0, 1), 'covered')
  assert.equal(assessTicket({ ...ordinary, operator: 'Unlisted', fare: 'covered' }, [a, b]), 'fare-data')
  assert.equal(assessTicket({ ...ordinary, fare: 'extra' }, [a, b]), 'excluded')
})

test('a ticket issue in any train drops the whole alternative after a real-time update', () => {
  const leg = (id, ticket) => ({ tripId: id, from: a, to: b, mode: 'REGIONAL_RAIL', line: id, ticket,
    start: 600_000, end: 1_800_000, scheduledStart: 600_000, scheduledEnd: 1_800_000, duration: 1_200_000 })
  const main = { legs: [leg('main', 'regional-tariff')] }
  const good = { legs: [leg('eligible', 'regional-tariff')] }
  const bad = { legs: [leg('unknown', 'unknown')] }
  const [point] = branchPoints(main, a)
  assert.deepEqual(usableAlternatives([main, bad, good], point, 0, 0), [good])
})
