import { MIN_TRANSFER, arrival, broken, changedTrack, feasible, first, ordered, rail, signature, transfers,
  type Journey, type Leg, type RailProvider, type Station } from './domain.ts'
import { ticketIssue } from './ticketPolicy.ts'

export type BranchPoint = {
  key: string; index: number; from: string; name: string; incoming?: Leg; outgoing: Leg
}

export function branchPoints(journey: Journey, origin: Station): BranchPoint[] {
  const trains = rail(journey)
  return trains.map((outgoing, index) => {
    const incoming = trains[index - 1]
    const from = incoming ? incoming.to.id : origin.id
    return { key: JSON.stringify([index, from, incoming?.tripId, outgoing.tripId]), index,
      from, name: incoming?.to.name || origin.name, incoming, outgoing }
  })
}

export function readyAt(point: BranchPoint, departure: number, now: number, minimum = MIN_TRANSFER) {
  return Math.max(now, point.incoming ? point.incoming.end + Math.max(minimum, changedTrack(point.incoming.to) ? 8 * 60_000 : 0) : departure)
}

export function usableAlternatives(items: Journey[], point: BranchPoint, departure: number, now: number, minimum = MIN_TRANSFER) {
  if (point.incoming && broken(point.incoming)) return []
  return ordered(items.filter(j => {
    const train = first(j)
    if (train.tripId === point.outgoing.tripId || rail(j).some(l => ticketIssue(l.ticket))) return false
    const ready = readyAt(point, departure, now, minimum)
    const platformReady = point.incoming && changedTrack(train.from) ? point.incoming.end + Math.max(minimum, 8 * 60_000) : ready
    // The chosen minimum and the real walk are independent lower bounds;
    // any further movement after "now" must still fit before departure.
    const initialWalk = j.legs.slice(0, j.legs.indexOf(train)).reduce((sum, l) => sum + l.duration, 0)
    const earliest = point.incoming ? Math.max(ready, platformReady, Math.max(now, point.incoming.end) + initialWalk) : ready + initialWalk
    return train.start >= earliest && feasible(j, earliest - initialWalk, minimum)
  })).slice(0, 4)
}

export async function findAlternatives(provider: RailProvider, point: BranchPoint, destination: Station,
  departure: number, now: number, fresh = false, minimum = MIN_TRANSFER, signal?: AbortSignal) {
  const ready = readyAt(point, departure, now, minimum)
  const searchFrom = point.incoming ? Math.max(now, point.incoming.end) : ready
  if (signal?.aborted) throw signal.reason
  const initial = await provider.plan(point.from, destination.id, searchFrom, true, fresh, minimum, signal)
  if (signal?.aborted) throw signal.reason
  const usable = usableAlternatives(initial, point, departure, now, minimum)
  if (usable.length >= 2) return usable
  const next = !usable.length && searchFrom < ready ? ready :
    Math.max(ready + 60_000, (usable[0] ? first(usable[0]).start : point.outgoing.start) + 60_000)
  if (next - ready > 4 * 3_600_000) return usable
  try {
    const later = await provider.plan(point.from, destination.id, next, true, fresh, minimum, signal)
    return usableAlternatives([...initial, ...later], point, departure, now, minimum)
  } catch (e) {
    if (signal?.aborted || !usable.length) throw e
    return usable
  }
}

export function switchJourney(journey: Journey, point: BranchPoint, alternative: Journey): Journey {
  const prefix = point.incoming ? journey.legs.slice(0, journey.legs.indexOf(point.incoming) + 1) : []
  return { legs: [...prefix, ...alternative.legs] }
}

export function disruption(journey: Journey, points: BranchPoint[], now: number, activeIndex?: number, boarded?: boolean, minimum = MIN_TRANSFER) {
  const changes = transfers(journey, minimum)
  const trains = rail(journey)
  return points.find(point => {
    if (activeIndex !== undefined && point.index < activeIndex) return false
    const train = point.outgoing
    if ((broken(train) || ticketIssue(train.ticket)) && (activeIndex !== undefined || now <= Math.max(train.end, arrival(journey)))) {
      // If the previous train cannot reach this station, recover from its own boarding point.
      return !point.incoming || !broken(point.incoming)
    }
    return point.index > 0 && !(boarded && point.index === activeIndex) && !broken(trains[point.index - 1]) &&
      changes[point.index - 1].margin < 0 && (activeIndex !== undefined || now <= arrival(journey))
  })
}

export function sameJourney(a: Journey, b: Journey) {
  return signature(a) === signature(b)
}
