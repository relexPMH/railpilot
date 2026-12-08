import { libraryStorageKey, journeyKey, readLibrary, sortLibrary, type LibraryTrip } from './tripLibrary.ts'
import { preferencesKey, readPreferences, type Preferences } from './preferences.ts'

type SettingsReader = Pick<Storage, 'getItem'>
type SettingsStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type LocalBackup = { version: 1; preferences: Preferences; trips: LibraryTrip[] }

const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const station = (value: unknown) => object(value) && typeof value.id === 'string' && typeof value.name === 'string'

function trip(value: unknown): value is LibraryTrip {
  if (!object(value) || typeof value.id !== 'string' || !/^[a-z0-9-]+$/.test(value.id) ||
    !Number.isFinite(value.savedAt) || !object(value.route)) return false
  const { route } = value
  return Number.isFinite(route.id) && Number.isFinite(route.departure) && station(route.origin) && station(route.destination) &&
    object(route.journey) && Array.isArray(route.journey.legs) &&
    route.journey.legs.some(leg => object(leg) && typeof leg.tripId === 'string' && leg.tripId.length > 0) &&
    route.journey.legs.every(leg => object(leg) && station(leg.from) && station(leg.to) && typeof leg.line === 'string' &&
      typeof leg.mode === 'string' && [leg.start, leg.end, leg.scheduledStart, leg.scheduledEnd, leg.duration].every(Number.isFinite))
}

export function exportLocalBackup(storage: SettingsReader): string {
  return JSON.stringify({ version: 1, preferences: readPreferences(storage), trips: readLibrary(storage) } satisfies LocalBackup)
}

export function parseLocalBackup(text: string): LocalBackup {
  const data: unknown = JSON.parse(text)
  if (!object(data) || data.version !== 1 || !object(data.preferences) || !Array.isArray(data.trips) || !data.trips.every(trip)) {
    throw new Error('Invalid RailPilot backup')
  }
  const preferences = readPreferences({ getItem: () => JSON.stringify(data.preferences) })
  return { version: 1, preferences, trips: data.trips }
}

export function importLocalBackup(backup: LocalBackup, storage: SettingsStore): LibraryTrip[] {
  const trips = readLibrary(storage)
  const keys = new Set(trips.map(item => journeyKey(item.route)))
  const ids = new Set(trips.map(item => item.id))
  for (const item of backup.trips) {
    const key = journeyKey(item.route)
    if (keys.has(key)) continue
    const id = ids.has(item.id) ? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('') : item.id
    trips.push({ ...item, id })
    ids.add(id)
    keys.add(key)
  }
  const sorted = sortLibrary(trips)
  const original = storage.getItem(libraryStorageKey)
  storage.setItem(libraryStorageKey, JSON.stringify(sorted))
  try { storage.setItem(preferencesKey, JSON.stringify(backup.preferences)) }
  catch (error) {
    if (original === null) storage.removeItem(libraryStorageKey)
    else storage.setItem(libraryStorageKey, original)
    throw error
  }
  return sorted
}
