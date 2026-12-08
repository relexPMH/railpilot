import { MIN_TRANSFER, MODES, ordered, type Journey, type Leg, type RailProvider, type Stop } from './domain.ts'
import { searchStations, type GeocodeHit } from './stationSearch.ts'
import { assessTicket, legFareEvidence, ticketConfirmed, type FareEvidence, type FareTransfer, type RailService } from './ticketPolicy.ts'
import { AppError } from './messages.ts'

const BASE = 'https://api.transitous.org/api/'
const cache = new Map<string, { expires: number; at: number; data: unknown }>()
const fetched = new WeakMap<object, number>()
type PendingRequest = { task: Promise<unknown>; controller: AbortController; listeners: number; finished: boolean }
const pending = new Map<string, PendingRequest>()
let queue = Promise.resolve()
let lastStart = 0
let pausedUntil = 0
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function subscribe<T>(entry: PendingRequest, signal?: AbortSignal): Promise<T> {
  entry.listeners++
  let onAbort: (() => void) | undefined
  const result = new Promise<T>((resolve, reject) => {
    onAbort = () => reject(signal?.reason)
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
    entry.task.then(data => resolve(data as T), reject)
  })
  return result.finally(() => {
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    entry.listeners--
    // Let another screen continue waiting for the same shared request.
    if (!entry.listeners && !entry.finished) entry.controller.abort()
  })
}

async function request<T>(path: string, params: Record<string, string>, ttl: number, fresh = false, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) throw signal.reason
  if (typeof window !== 'undefined' && !navigator.onLine) throw new AppError('offline')
  const url = new URL(path, BASE)
  url.search = new URLSearchParams(params).toString()
  const key = url.href
  const saved = cache.get(key)
  if (saved && saved.expires > Date.now() && (!fresh || (path === 'v5/plan' && Date.now() - saved.at < 15_000))) return saved.data as T
  const existing = pending.get(key)
  if (existing && !existing.controller.signal.aborted) return subscribe<T>(existing, signal)
  const controller = new AbortController()
  const slot = queue.then(async () => {
    if (controller.signal.aborted) throw controller.signal.reason
    await sleep(Math.max(0, lastStart + 650 - Date.now()))
    if (controller.signal.aborted) throw controller.signal.reason
    if (Date.now() < pausedUntil) throw new AppError('rateLimited')
    lastStart = Date.now()
  })
  queue = slot.catch(() => {})
  const job = slot.then(async () => {
    if (controller.signal.aborted) throw controller.signal.reason
    const timer = setTimeout(() => controller.abort(new AppError('connectionError')), 15_000)
    try {
      let response: Response
      try { response = await fetch(url, { signal: controller.signal, referrerPolicy: 'origin', cache: 'no-store' }) }
      catch { throw controller.signal.aborted ? controller.signal.reason : new AppError('connectionError') }
      if (response.status === 429) {
        const retryAfter = response.headers.get('Retry-After')
        const seconds = Number(retryAfter)
        const delay = !retryAfter ? 60_000 : Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now()
        pausedUntil = Date.now() + Math.max(30_000, Number.isFinite(delay) ? delay : 60_000)
        throw new AppError('rateLimited')
      }
      if (!response.ok) throw new AppError('serviceError', { status: response.status })
      const data: unknown = await response.json()
      if (controller.signal.aborted) throw controller.signal.reason
      const at = Date.now()
      if (data && typeof data === 'object') fetched.set(data, at)
      if (cache.size >= 300) cache.delete(cache.keys().next().value!)
      cache.set(key, { data, expires: at + ttl, at })
      return data
    } finally { clearTimeout(timer) }
  })
  const entry: PendingRequest = {
    controller, listeners: 0, finished: false,
    task: job.finally(() => {
      entry.finished = true
      if (pending.get(key) === entry) pending.delete(key)
    }),
  }
  pending.set(key, entry)
  return subscribe<T>(entry, signal)
}

type RawStop = {
  stopId?: string; parentId?: string; name: string; track?: string; scheduledTrack?: string; tz?: string
  arrival?: string; departure?: string; scheduledArrival?: string; scheduledDeparture?: string
  arrivalTimestampReason?: string; departureTimestampReason?: string
  cancelled?: boolean; pickupType?: string; dropoffType?: string
}
type RawLeg = {
  mode: string; from: RawStop; to: RawStop; intermediateStops?: RawStop[]
  startTime: string; endTime: string; scheduledStartTime?: string; scheduledEndTime?: string
  duration: number; tripId?: string; routeShortName?: string; displayName?: string
  agencyName?: string; routeLongName?: string; routeType?: number; reservation?: string
  fareTransferIndex?: number; effectiveFareLegIndex?: number
  tripShortName?: string; headsign?: string; realTime?: boolean; cancelled?: boolean
}
type MapStop = { stopId?: string; name: string; modes?: string[]; lat: number; lon: number }
const date = (s?: string) => s ? Date.parse(s) : undefined
const stop = (s: RawStop): Stop => ({
  id: s.stopId ?? '', parent: s.parentId, name: s.name, track: s.track, scheduledTrack: s.scheduledTrack,
  timeZone: s.tz,
  arrival: date(s.arrival), departure: date(s.departure), scheduledArrival: date(s.scheduledArrival),
  scheduledDeparture: date(s.scheduledDeparture), cancelled: s.cancelled,
  arrivalReason: s.arrivalTimestampReason, departureReason: s.departureTimestampReason,
  noBoarding: s.pickupType === 'NOT_ALLOWED', noAlighting: s.dropoffType === 'NOT_ALLOWED',
})

const service = (l: RawLeg): RailService => ({
  mode: l.mode, operator: l.agencyName, routeType: l.routeType, reservation: l.reservation,
  name: [l.routeShortName, l.displayName, l.routeLongName].filter(Boolean).join(' '),
})

const normalize = (l: RawLeg, fare?: FareEvidence): Leg => ({
  mode: l.mode, from: stop(l.from), to: stop(l.to), start: Date.parse(l.startTime), end: Date.parse(l.endTime),
  scheduledStart: Date.parse(l.scheduledStartTime || l.startTime), scheduledEnd: Date.parse(l.scheduledEndTime || l.endTime),
  duration: l.duration * 1000, tripId: l.tripId, line: l.routeShortName || l.displayName || '',
  number: l.tripShortName?.replace(/^0+(?=\d)/, ''), headsign: l.headsign,
  operator: l.agencyName, ticketFare: fare,
  ticket: l.tripId ? assessTicket({ ...service(l), fare }, [l.from, ...(l.intermediateStops || []), l.to].map(stop)) : undefined,
  realtime: Boolean(l.realTime), cancelled: Boolean(l.cancelled),
})

async function nearbyStations(lat: number, lon: number) {
  const y = 0.045
  const x = y / Math.cos(lat * Math.PI / 180)
  const coordinate = (a: number, b: number) => `${a.toFixed(5)},${b.toFixed(5)}`
  const results = await request<MapStop[]>('v6/map/stops', {
    min: coordinate(lat - y, lon - x), max: coordinate(lat + y, lon + x),
    grouped: 'true', modes: MODES.join(','),
  }, 15 * 60_000)
  const distance = (s: MapStop) => ((s.lat - lat) / y) ** 2 + ((s.lon - lon) / x) ** 2
  const names = new Set<string>()
  return results.filter(s => s.stopId && /(?:^|_)de:\d+:/i.test(s.stopId) &&
    s.modes?.some(mode => MODES.includes(mode)) && distance(s) <= 1)
    .sort((a, b) => distance(a) - distance(b)).flatMap(s => {
      if (names.has(s.name)) return []
      names.add(s.name)
      return [{ id: s.stopId!, name: s.name }]
    })
}

export const transitous: RailProvider = {
  stations: text => searchStations(text, (phrase, onlyRail) =>
    request<GeocodeHit[]>('v1/geocode', { text: phrase, type: 'STOP',
      ...(onlyRail ? { mode: MODES.join(',') } : {}) }, 15 * 60_000), nearbyStations),
  async plan(from, to, time, more = false, fresh = false, minimum = MIN_TRANSFER, signal) {
    const response = await request<{ itineraries: { legs: RawLeg[]; fareTransfers?: FareTransfer[] }[] }>('v5/plan', {
      fromPlace: from, toPlace: to, time: new Date(Math.ceil(time / 60_000) * 60_000).toISOString(),
      transitModes: MODES.join(','), numItineraries: more ? '10' : '5',
      minTransferTime: String(minimum / 60_000), withFares: 'true', noCompulsoryReservation: 'true',
    }, 60_000, fresh, signal)
    return ordered(response.itineraries.map(i => ({
      fetchedAt: fetched.get(response),
      legs: i.legs.map(l => normalize(l, legFareEvidence(i.fareTransfers, l.fareTransferIndex, l.effectiveFareLegIndex))),
    })).filter(j => j.legs.some(l => l.tripId) && j.legs.every(l =>
      l.tripId ? ticketConfirmed(l.ticket) : l.mode === 'WALK')))
  },
  async trip(id, fresh = false, signal) {
    const response = await request<{ legs: RawLeg[] }>('v5/trip', { tripId: id, withScheduledSkippedStops: 'true' }, 35_000, fresh, signal)
    const leg = response.legs.find(l => l.tripId === id)
    if (!leg) throw new AppError('tripUpdateMissing')
    return { stops: [leg.from, ...(leg.intermediateStops || []), leg.to].map(stop), fetchedAt: fetched.get(response),
      realtime: Boolean(leg.realTime), cancelled: Boolean(leg.cancelled), service: service(leg) }
  },
}
