import { MIN_TRANSFER, broken, rail, transfers, type Journey, type Leg, type Station } from './domain.ts'

export type Itinerary = { id: number; journey: Journey; origin: Station; destination: Station; departure: number }
export type CompletedLeg = { leg: Leg; at: number; source: 'observed' | 'manual' }
export type Progress = {
  completed: CompletedLeg[]
  hold?: boolean
  boarded?: boolean
  missed?: boolean
  arrived?: number
}
export type SavedJourney = { route: Itinerary; progress: Progress; sourceKey?: string }
export const initialProgress: Progress = { completed: [] }

export function observedArrival(leg: Leg, now: number) {
  if (broken(leg)) return undefined
  const stop = leg.to
  const arrival = stop.arrivalReason === 'OBSERVED' ? stop.arrival : undefined
  const departure = stop.departureReason === 'OBSERVED' ? stop.departure : undefined
  const time = arrival ?? departure
  return time !== undefined && time <= now && time >= leg.start ? time : undefined
}

function resetAfterConfirmation(progress: Progress, completed: CompletedLeg[]): Progress {
  return { ...progress, completed, hold: false, boarded: false, missed: false, arrived: undefined }
}

export function advanceObserved(progress: Progress, journey: Journey, now: number, blocked: boolean, minimum = MIN_TRANSFER): Progress {
  const index = progress.completed.length
  const leg = rail(journey)[index]
  if (!leg || progress.hold || progress.missed || blocked) return progress
  const incoming = transfers(journey, minimum)[index - 1]
  if (incoming && incoming.margin < 0 && !progress.boarded) return progress
  const observed = observedArrival(leg, now)
  if (observed === undefined) return progress
  return resetAfterConfirmation(progress, [...progress.completed, { leg, at: observed, source: 'observed' }])
}

export function confirmLeg(progress: Progress, journey: Journey, now: number): Progress {
  const leg = rail(journey)[progress.completed.length]
  if (!leg) return progress
  return resetAfterConfirmation(progress, [...progress.completed, { leg, at: now, source: 'manual' }])
}

export function correctProgress(progress: Progress, journey: Journey, index: number, now: number): Progress {
  const trains = rail(journey)
  if (index < 0 || index >= trains.length) return progress
  const prefix = progress.completed.slice(0, index)
  const confirmedByCorrection = trains.slice(prefix.length, index)
    .map(leg => ({ leg, at: Math.min(now, leg.end), source: 'manual' as const }))
  return { ...resetAfterConfirmation(progress, [...prefix, ...confirmedByCorrection]),
    hold: index <= progress.completed.length && observedArrival(trains[index], now) !== undefined }
}

export function withCompletedLegs(journey: Journey, progress?: Progress): Journey {
  if (!progress?.completed.length) return journey
  let trainIndex = 0
  return { legs: journey.legs.map(leg => {
    if (!leg.tripId) return leg
    const record = progress.completed[trainIndex++]
    return record ? {
      ...record.leg, end: record.at, cancelled: false,
      from: { ...record.leg.from, cancelled: false, noBoarding: false },
      to: { ...record.leg.to, cancelled: false, noAlighting: false },
    } : leg
  }) }
}

export const liveStorageKey = 'railpilot-live-journey-v1'

export function readJourney(storage?: Pick<Storage, 'getItem'>): SavedJourney | undefined {
  try {
    const raw = (storage || localStorage).getItem(liveStorageKey)
    if (!raw) return undefined
    const saved = JSON.parse(raw) as SavedJourney
    const count = rail(saved.route.journey).length
    if (count && Array.isArray(saved.progress.completed) && saved.progress.completed.length <= count) return saved
  } catch { /* An unavailable or malformed local save is treated as an empty session. */ }
}

export function saveJourney(saved?: SavedJourney, storage?: Pick<Storage, 'setItem' | 'removeItem'>) {
  try {
    const target = storage || localStorage
    if (saved) target.setItem(liveStorageKey, JSON.stringify(saved))
    else target.removeItem(liveStorageKey)
    return true
  } catch { return false }
}
