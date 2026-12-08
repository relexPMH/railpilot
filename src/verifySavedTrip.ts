import { MIN_TRANSFER, arrival, broken, feasible, first, matchTripStop, rail, transfers, tripTicket, type Journey, type Leg, type RailProvider, type Stop, type Trip } from './domain.ts'
import type { Itinerary } from './journeyProgress.ts'
import { ticketConfirmed, ticketIssue } from './ticketPolicy.ts'
import type { MessageKey } from './messages.ts'

type RouteChange = { line: string; key: MessageKey; time?: [number, number]; track?: [string | undefined, string] }
export type TripVerification = {
  state: 'current' | 'changed' | 'disrupted' | 'unverified' | 'past'
  journey: Journey
  changes: RouteChange[]
  replacement?: Journey
  checkedAt: number
  partial: boolean
  ticketUnconfirmed?: boolean
}

function sameStop(a: Stop, b: Stop) {
  return a.id === b.id || (a.parent || a.id) === (b.parent || b.id) || a.name === b.name
}

export function sameTrainPath(a: Journey, b: Journey) {
  const left = rail(a), right = rail(b)
  return left.length === right.length && left.every((leg, i) =>
    leg.tripId === right[i].tripId && sameStop(leg.from, right[i].from) && sameStop(leg.to, right[i].to))
}

function freshStop(trip: Trip, stop: Stop, time: number, kind: 'scheduledDeparture' | 'scheduledArrival') {
  const exact = matchTripStop(trip.stops, stop, time, kind)
  if (exact) return exact
  const matching = trip.stops.filter(item => sameStop(item, stop) && item[kind] !== undefined)
  if (matching.length === 1) return matching[0]
}

function refreshLeg(leg: Leg, trip?: Trip, freshFare = false) {
  if (!trip) return { leg, confirmed: false }
  if (trip.cancelled) return { leg: { ...leg, cancelled: true, realtime: trip.realtime }, confirmed: true }
  const from = freshStop(trip, leg.from, leg.scheduledStart, 'scheduledDeparture')
  const to = freshStop(trip, leg.to, leg.scheduledEnd, 'scheduledArrival')
  const confirmed = Boolean(from && to)
  return { confirmed, leg: {
    ...leg, from: from || leg.from, to: to || leg.to, realtime: trip.realtime,
    start: from?.departure ?? leg.start, end: to?.arrival ?? leg.end,
    scheduledStart: from?.scheduledDeparture ?? leg.scheduledStart, scheduledEnd: to?.scheduledArrival ?? leg.scheduledEnd,
    operator: trip.service?.operator || leg.operator,
    ticket: tripTicket(trip, from, to, freshFare ? leg.ticketFare : undefined) ?? leg.ticket,
    cancelled: false,
  } }
}

function changesBetween(original: Journey, current: Journey): RouteChange[] {
  const old = rail(original)
  return rail(current).flatMap((leg, i) => {
    const saved = old[i]
    const changes: RouteChange[] = []
    const line = leg.line
    if (broken(leg) && !broken(saved)) changes.push({ line, key: 'cancelledChange' })
    if (saved.scheduledStart !== leg.scheduledStart) changes.push({ line, key: 'plannedDepChange', time: [saved.scheduledStart, leg.scheduledStart] })
    else if (saved.start !== leg.start) changes.push({ line, key: 'predictedDepChange', time: [saved.start, leg.start] })
    if (saved.scheduledEnd !== leg.scheduledEnd) changes.push({ line, key: 'plannedArrChange', time: [saved.scheduledEnd, leg.scheduledEnd] })
    else if (saved.end !== leg.end) changes.push({ line, key: 'predictedArrChange', time: [saved.end, leg.end] })
    const from = saved.from.track || saved.from.scheduledTrack
    const to = saved.to.track || saved.to.scheduledTrack
    if (leg.from.track && leg.from.track !== from) changes.push({ line, key: 'depTrackChange', track: [from, leg.from.track] })
    if (leg.to.track && leg.to.track !== to) changes.push({ line, key: 'arrTrackChange', track: [to, leg.to.track] })
    return changes
  })
}

export async function verifySavedTrip(provider: RailProvider, route: Itinerary, now = Date.now(), minimum = MIN_TRANSFER): Promise<TripVerification> {
  const original = route.journey
  const start = Math.max(now, Math.min(route.departure, first(original).scheduledStart))
  const ids = [...new Set(rail(original).map(l => l.tripId!))]
  const planJob = arrival(original) > now ? provider.plan(route.origin.id, route.destination.id, start, true, true, minimum) : Promise.resolve([])
  const [planned, checks] = await Promise.all([
    planJob.then(routes => ({ ok: true, routes }), () => ({ ok: false, routes: [] as Journey[] })),
    Promise.allSettled(ids.map(async id => [id, await provider.trip(id, true)] as const)),
  ])
  const trips = new Map(checks.flatMap(result => result.status === 'fulfilled' ? [result.value] : []))
  const same = planned.routes.find(item => sameTrainPath(original, item))
  const mapped = (same || original).legs.map(leg => leg.tripId ? refreshLeg(leg, trips.get(leg.tripId), Boolean(same)) : { leg, confirmed: true })
  const journey = { legs: mapped.map(item => item.leg) }
  const confirmed = Boolean(same) || mapped.every(item => item.confirmed)
  const ticketUnconfirmed = rail(journey).some(leg => !ticketConfirmed(leg.ticket) || (!same && leg.ticket === 'fare-data'))
  const changes = changesBetween(original, journey)
  const disrupted = rail(journey).some(l => broken(l) || ticketIssue(l.ticket)) || transfers(journey, minimum).some(t => t.margin < 0)
  const state = arrival(journey) <= now ? 'past' : disrupted ? 'disrupted' : !confirmed || ticketUnconfirmed ? 'unverified' : changes.length ? 'changed' : 'current'
  const replacement = (state === 'disrupted' || state === 'unverified') ?
    planned.routes.find(item => !sameTrainPath(original, item) && feasible(item, start, minimum)) : undefined
  return { state, journey, changes, replacement, checkedAt: Date.now(), ticketUnconfirmed,
    partial: !planned.ok || trips.size !== ids.length }
}
