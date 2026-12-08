import { assessTicket, REGIONAL_TRAIN_MODES, type FareEvidence, type RailService, type TicketAssessment } from './ticketPolicy.ts'

export type Station = { id: string; name: string; area?: string }
export type Stop = {
  id: string; parent?: string; name: string; track?: string; scheduledTrack?: string
  timeZone?: string
  arrival?: number; departure?: number; scheduledArrival?: number; scheduledDeparture?: number
  arrivalReason?: string; departureReason?: string
  cancelled?: boolean; noBoarding?: boolean; noAlighting?: boolean
}
export type Leg = {
  mode: string; from: Stop; to: Stop; start: number; end: number
  scheduledStart: number; scheduledEnd: number; duration: number
  tripId?: string; line: string; number?: string; headsign?: string
  operator?: string; ticket?: TicketAssessment; ticketFare?: FareEvidence
  realtime: boolean; cancelled: boolean
}
export type Journey = { legs: Leg[]; fetchedAt?: number }
export type Trip = { stops: Stop[]; realtime: boolean; cancelled: boolean; service?: RailService; fetchedAt?: number }
export interface RailProvider {
  stations(text: string): Promise<Station[]>
  plan(from: string, to: string, time: number, more?: boolean, fresh?: boolean, minimum?: number, signal?: AbortSignal): Promise<Journey[]>
  trip(id: string, fresh?: boolean, signal?: AbortSignal): Promise<Trip>
}

export const MODES = REGIONAL_TRAIN_MODES
export const MIN_TRANSFER = 5 * 60_000
export const MAX_LIVE_AGE = 150_000
export const isFresh = (time: number | undefined, now: number) => time !== undefined && now - time < MAX_LIVE_AGE
export const changedTrack = (s: Stop) => Boolean(s.track && s.scheduledTrack && s.track !== s.scheduledTrack)
export const rail = (j: Journey) => j.legs.filter(l => l.tripId)
export const first = (j: Journey) => rail(j)[0]
export const arrival = (j: Journey) => {
  const last = rail(j).at(-1)!
  return last.end + j.legs.slice(j.legs.indexOf(last) + 1).reduce((sum, l) => sum + l.duration, 0)
}
export const signature = (j: Journey) => rail(j).map(l => l.tripId).join('|')

export function scheduledJourney(journey: Journey): Journey {
  const scheduledStop = (stop: Stop, realtime: boolean): Stop => ({
    ...stop, arrival: stop.scheduledArrival, departure: stop.scheduledDeparture,
    track: stop.scheduledTrack || (realtime ? undefined : stop.track), cancelled: false,
    arrivalReason: undefined, departureReason: undefined,
    noBoarding: realtime ? undefined : stop.noBoarding, noAlighting: realtime ? undefined : stop.noAlighting,
  })
  return { legs: journey.legs.map(leg => leg.tripId ? {
    ...leg, start: leg.scheduledStart, end: leg.scheduledEnd, realtime: false, cancelled: false,
    from: scheduledStop(leg.from, leg.realtime), to: scheduledStop(leg.to, leg.realtime),
  } : leg) }
}
export function ordered(items: Journey[]) {
  const seen = new Set<string>()
  return [...items].sort((a, b) => arrival(a) - arrival(b) || rail(a).length - rail(b).length).filter(j => {
    const key = signature(j)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function transfers(j: Journey, minimumPreference = MIN_TRANSFER) {
  const trains = rail(j)
  return trains.slice(0, -1).map((incoming, i) => {
    const outgoing = trains[i + 1]
    const walk = j.legs.slice(j.legs.indexOf(incoming) + 1, j.legs.indexOf(outgoing))
      .reduce((sum, l) => sum + l.duration, 0)
    const changed = changedTrack(incoming.to) || changedTrack(outgoing.from)
    const minimum = Math.max(minimumPreference, changed ? 8 * 60_000 : 0, walk)
    return { incoming, outgoing, minimum, margin: outgoing.start - incoming.end - minimum }
  })
}

export function broken(l: Leg) { return l.cancelled || l.from.cancelled || l.to.cancelled || l.from.noBoarding || l.to.noAlighting }

export function feasible(j: Journey, ready: number, minimum = MIN_TRANSFER) {
  const entryWalk = j.legs.slice(0, j.legs.indexOf(first(j))).reduce((sum, l) => sum + l.duration, 0)
  return first(j).start >= ready + entryWalk && !rail(j).some(broken) && transfers(j, minimum).every(t => t.margin >= 0)
}

export function matchTripStop(stops: Stop[], stop: Stop, time: number, kind: 'scheduledArrival' | 'scheduledDeparture') {
  const atTime = stops.filter(s => s[kind] === time)
  const station = stop.parent || stop.id
  return atTime.find(s => s.id === stop.id) ||
    atTime.find(s => (s.parent || s.id) === station) ||
    atTime.find(s => s.name === stop.name)
}

export function tripTicket(trip: Trip, from?: Stop, to?: Stop, fare?: FareEvidence) {
  if (!trip.service || !from || !to) return
  const start = trip.stops.indexOf(from), end = trip.stops.indexOf(to)
  if (start >= 0 && end > start) return assessTicket({ ...trip.service, fare }, trip.stops.slice(start, end + 1))
}

export function updateJourney(j: Journey, trips: Map<string, Trip>): Journey {
  return { ...j, legs: j.legs.map(l => {
    const trip = l.tripId && trips.get(l.tripId)
    if (!trip) return l
    if (trip.cancelled) return { ...l, cancelled: true, realtime: trip.realtime }
    const from = matchTripStop(trip.stops, l.from, l.scheduledStart, 'scheduledDeparture')
    const to = matchTripStop(trip.stops, l.to, l.scheduledEnd, 'scheduledArrival')
    if (!from && !to) return { ...l, realtime: false }
    return { ...l, from: from || l.from, to: to || l.to,
      start: from ? from.departure ?? l.scheduledStart : l.start, end: to ? to.arrival ?? l.scheduledEnd : l.end,
      operator: trip.service?.operator || l.operator, ticket: tripTicket(trip, from, to, l.ticketFare) ?? l.ticket,
      cancelled: false, realtime: trip.realtime }
  }) }
}
