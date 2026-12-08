import type { Stop } from './domain.ts'

export const REGIONAL_TRAIN_MODES = ['REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'SUBURBAN']
export type TicketAssessment = 'regional-tariff' | 'fare-data' | 'excluded' | 'unknown'
export type FareEvidence = 'covered' | 'extra'
export type RailService = { mode: string; operator?: string; routeType?: number; reservation?: string; name?: string; fare?: FareEvidence }

type FareProduct = { name?: string; amount?: number; currency?: string }
export type FareTransfer = {
  rule?: 'A_AB' | 'A_AB_B' | 'AB'
  transferProducts?: FareProduct[]
  effectiveFareLegProducts?: (FareProduct | FareProduct[])[][]
}

const isDeutschlandticket = (product: FareProduct) => product.currency === 'EUR' &&
  /^(?:deutschland[\s-]*ticket|d[\s-]*ticket)(?:\s*\(2\.\s*klasse\))?$/i.test(product.name?.trim() || '')

export function legFareEvidence(fares: FareTransfer[] | undefined, transferIndex?: number, legIndex?: number): FareEvidence | undefined {
  if (transferIndex === undefined || legIndex === undefined) return
  const transfer = fares?.[transferIndex]
  if (!transfer) return
  const transferProducts = transfer.transferProducts || []
  if (transfer.rule === 'AB') return transferProducts.some(isDeutschlandticket) ? 'covered' : undefined
  const products = transfer.effectiveFareLegProducts?.[transfer.rule === 'A_AB' ? 0 : legIndex]
  if (!products?.length) return
  // Some fare alternatives consist of multiple products. Only accept the pass
  // itself, together with free components of the same alternative.
  const alternatives = products.map(option => Array.isArray(option) ? option : [option])
  const hasPass = alternatives.some(components => components.some(isDeutschlandticket))
  const includesPass = alternatives.some(components => {
    return components.some(isDeutschlandticket) && components.every(p => isDeutschlandticket(p) || p.amount === 0)
  })
  if (!includesPass) return hasPass ? 'extra' : undefined
  if (transfer.rule && transferProducts.length &&
    !transferProducts.some(p => isDeutschlandticket(p) || p.amount === 0)) return 'extra'
  return 'covered'
}

// DTVG Deutschland-Ticket, section 3.1 (08.12.2026), operators with general
// regional-rail coverage. Section-specific operators require matching fare evidence.
const operators = [
  /^(?:db regio(?:netz)?|s bahn (?:berlin|hamburg)|erzgebirgsbahn|gaubodenbahn|kurhessenbahn|sudostbayernbahn|westfrankenbahn)\b/,
  /^(?:abellio|agilis|arverio|go ahead (?:baden wurttemberg|bayern)|bentheimer eisenbahn|bayerische (?:oberlandbahn|regiobahn)|brb bayerische regiobahn|cantus|city bahn chemnitz)\b/,
  /^(?:(?:die )?landerbahn|erfurter bahn|erixx|eurobahn|eisenbahnen (?:und )?verkehrsbetriebe elbe weser|freiberger eisenbahngesellschaft|hanseatische eisenbahn|hessische landesbahn)\b/,
  /^(?:metronom|transdev regio ost|mitteldeutsche regiobahn|nordbahn|nbe nordbahn|neb betriebsgesellschaft|niederbarnimer eisenbahn|neg niebull|nordwestbahn|national express|ostdeutsche eisenbahn|odeg)\b/,
  /^(?:regionalverkehre start deutschland|rurtalbahn|regiobahn fahrbetriebsgesellschaft|schwabische alb bahn|sbb deutschland|sud thuringen bahn|sudthuringenbahn|sudwestdeutsche (?:landesverkehrs|verkehrs)|sweg|trans ?regio|vlexx|transdev verkehr|vias|wurttembergische eisenbahngesellschaft|westfalenbahn|westerwaldbahn)\b/,
  /^(?:alex|cantus|eb|evb|hans|hlb|mrb|neb|neg|nwb|regiobahn|sab|start|stb|trilex|vogtlandbahn|waldbahn|weg)$/,
]
const simplify = (value: string) => value.toLowerCase().replace(/ß/g, 'ss').normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim()
const ordinaryRailTypes = new Set([2, 100, 106, 109])
const longDistance = /\b(?:db fernverkehr|flix ?train|eurostar|thalys|railjet|nightjet|european sleeper|snalltaget)\b/
const longDistanceLabel = /(?:^|[\s/(])(?:ICE|IC|EC|ECE|EN|NJ|RJX?|TGV|FLX)(?=\s|\d|[(/]|$)/i
const special = /\b(?:bus|busnotverkehr|sev|schienenersatzverkehr|ersatzverkehr|schmalspur[a-z]*|dampfzug|dampfbahn|museumsbahn|touristenbahn|nostalgie[a-z]*|sonderzug|sonderfahrt|bergbahn|brockenbahn)\b/

function country(place: Stop) {
  const match = [place.id, place.parent].map(id => id?.match(/(?:^|_)([a-z]{2}):(?=\d)/i)?.[1]).find(Boolean)
  return match?.toLowerCase() || (place.timeZone === 'Europe/Berlin' ? 'de' : undefined)
}

export function assessTicket(service: RailService, stops: Stop[]): TicketAssessment {
  const operator = simplify(service.operator || '')
  const label = service.name || ''
  if (!REGIONAL_TRAIN_MODES.includes(service.mode) || service.reservation === 'COMPULSORY' ||
    service.fare === 'extra' || longDistance.test(operator) || longDistance.test(simplify(label)) || longDistanceLabel.test(label) ||
    special.test(simplify(label)) || special.test(operator)) return 'excluded'
  if (stops.length < 2 || stops.some(place => country(place) !== 'de')) return 'unknown'
  const standardType = service.routeType !== undefined && ordinaryRailTypes.has(service.routeType)
  if (service.fare === 'covered' && (standardType || service.routeType === 103 || service.routeType === undefined)) return 'fare-data'
  return standardType && operators.some(pattern => pattern.test(operator)) ? 'regional-tariff' : 'unknown'
}

export const ticketConfirmed = (ticket?: TicketAssessment) => ticket === 'regional-tariff' || ticket === 'fare-data'
export const ticketIssue = (ticket?: TicketAssessment) => ticket === 'excluded' || ticket === 'unknown'
