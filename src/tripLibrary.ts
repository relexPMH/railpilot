import { first, rail } from './domain.ts'
import type { Itinerary } from './journeyProgress.ts'

export type LibraryTrip = { id: string; route: Itinerary; savedAt: number }
export const libraryStorageKey = 'railpilot-trip-library-v1'

const stationName = (name: string) => name.toLowerCase().replace(/^s(?:\+u)?\s+/, '')
  .replace(/\bhauptbahnhof\b/g, 'hbf').replace(/[^\p{L}\p{N}]+/gu, '')

export function journeyKey(route: Itinerary) {
  return JSON.stringify([stationName(route.origin.name), stationName(route.destination.name),
    rail(route.journey).map(l => [l.tripId, stationName(l.from.name), stationName(l.to.name)])])
}

export function sortLibrary(trips: LibraryTrip[]) {
  return [...trips].sort((a, b) => first(a.route.journey).scheduledStart - first(b.route.journey).scheduledStart || a.savedAt - b.savedAt)
}

export function putLibraryTrip(trips: LibraryTrip[], route: Itinerary, id?: string, now = Date.now()) {
  const key = journeyKey(route)
  const duplicate = trips.find(item => item.id !== id && journeyKey(item.route) === key)
  if (duplicate) return { trips, item: duplicate, duplicate: true }
  const item = { id: id ?? `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`, route, savedAt: now }
  return { trips: sortLibrary([...trips.filter(t => t.id !== item.id), item]), item, duplicate: false }
}

export function readLibrary(storage: Pick<Storage, 'getItem'> = localStorage): LibraryTrip[] {
  try {
    const records: unknown = JSON.parse(storage.getItem(libraryStorageKey) || '[]')
    if (!Array.isArray(records)) return []
    return sortLibrary(records.filter((item): item is LibraryTrip => Boolean(item && typeof item.id === 'string' &&
      item.route?.origin?.id && item.route?.destination?.id && Array.isArray(item.route?.journey?.legs) &&
      rail(item.route.journey).length && Number.isFinite(item.route?.departure))))
  } catch { return [] }
}

export function writeLibrary(trips: LibraryTrip[], storage: Pick<Storage, 'setItem'> = localStorage) {
  try { storage.setItem(libraryStorageKey, JSON.stringify(trips)); return true } catch { return false }
}
