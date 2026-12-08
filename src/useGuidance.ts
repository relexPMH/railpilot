import { useEffect, useMemo, useRef, useState } from 'react'
import { MIN_TRANSFER, arrival, broken, changedTrack, first, isFresh, rail, scheduledJourney, updateJourney, type Journey, type Trip } from './domain.ts'
import { branchPoints, disruption, findAlternatives, sameJourney, switchJourney, usableAlternatives, type BranchPoint } from './guidance.ts'
import { transitous } from './transitous.ts'
import { withCompletedLegs, type Itinerary, type Progress } from './journeyProgress.ts'
import type { MessageKey } from './messages.ts'

type Branch = { query: string; options: Journey[]; loading: boolean; issue?: Error }
const visible = () => document.visibilityState === 'visible'

export function useGuidance({ journey: selected, origin, destination, departure }: Itinerary,
  onSelect: (journey: Journey, index: number) => void, progress?: Progress,
  options?: { enabled?: boolean; online?: boolean; freshBranches?: boolean; minimum?: number; refreshSeconds?: number }) {
  const enabled = options?.enabled !== false
  const online = options?.online !== false
  const freshBranches = Boolean(options?.freshBranches)
  const minimum = options?.minimum ?? MIN_TRANSFER
  const refreshSeconds = options?.refreshSeconds ?? 45
  const [trips, setTrips] = useState(new Map<string, Trip>())
  const [branches, setBranches] = useState<Record<string, Branch>>({})
  const [now, setNow] = useState(Date.now)
  const [updated, setUpdated] = useState<number>()
  const [refreshing, setRefreshing] = useState(false)
  const [issue, setIssue] = useState<MessageKey>()
  const [switchIssue, setSwitchIssue] = useState<MessageKey>()
  const [retry, setRetry] = useState(0)
  const requests = useRef(new Set<string>())
  const lifetime = useRef<AbortController | null>(null)
  const running = useRef(false)
  const current = useRef<Journey[]>([])
  const activeIndex = progress?.completed.length
  const freshTrips = useMemo(() => new Map(online ? [...trips].filter(([, trip]) => isFresh(trip.fetchedAt, now)) : []), [online, trips, now])
  const baseline = useMemo(() => scheduledJourney(selected), [selected])
  const base = online && isFresh(selected.fetchedAt, now) ? selected : baseline
  const journey = useMemo(() => withCompletedLegs(updateJourney(base, freshTrips), progress), [base, freshTrips, progress])
  const points = useMemo(() => branchPoints(journey, origin), [journey, origin])
  const reported = progress?.missed && activeIndex !== undefined ? points[activeIndex] : undefined
  const failure = reported || (online ? disruption(journey, points, now, activeIndex, progress?.boarded, minimum) : undefined)
  const completed = activeIndex === undefined ? now > arrival(journey) : activeIndex >= points.length
  const nextUpdateTrain = activeIndex === undefined ? first(journey) : points[activeIndex]?.outgoing
  const near = Boolean(nextUpdateTrain && nextUpdateTrain.start <= now + 45 * 60_000)
  const usable = (record: Branch | undefined, point: BranchPoint, time: number) =>
    online ? usableAlternatives((record?.options || []).map(option => updateJourney(
      isFresh(option.fetchedAt, time) ? option : scheduledJourney(option), freshTrips,
    )), point, departure, time, minimum) : []
  const plans = points.map(point => {
    const record = branches[point.key]
    return { point, options: usable(record, point, now), loading: online && (!record || record.loading), issue: record?.issue }
  })
  const recommendation = plans.find(p => p.point.key === failure?.key)?.options[0]
  current.current = [journey, ...(recommendation ? [recommendation] : []), ...plans.flatMap(p => p.options)]

  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    const sync = () => setNow(Date.now())
    const timer = setInterval(sync, 5_000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      lifetime.current = null
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])

  useEffect(() => {
    const signal = lifetime.current?.signal
    if (!enabled || !online || !visible() || !signal || signal.aborted) return
    const prioritized = [...points].sort((a, b) => Number(b.key === failure?.key) - Number(a.key === failure?.key))
    for (const point of prioritized) {
      if ((activeIndex !== undefined && point.index < activeIndex) ||
        (!point.index && point.key !== failure?.key) || (point.incoming && broken(point.incoming)) ||
        (point.outgoing.start < now && point.key !== failure?.key)) continue
      // Requery when the incoming prediction, stop, platform or service status changes.
      const record = branches[point.key]
      const needsReplacement = record?.options.some(j => first(j).start < now) && usable(record, point, now).length < 2
      const query = JSON.stringify([point.key, point.incoming?.end, point.incoming?.to.track,
        point.outgoing.start, changedTrack(point.outgoing.from), Boolean(broken(point.outgoing)), point.outgoing.ticket,
        needsReplacement ? Math.floor(now / 600_000) : null, retry, minimum])
      if (record?.query === query || requests.current.has(query)) continue
      requests.current.add(query)
      setBranches(old => ({ ...old, [point.key]: { query, options: old[point.key]?.options || [], loading: true } }))
      void findAlternatives(transitous, point, destination, departure, now, freshBranches, minimum, signal).then(options => {
        if (signal.aborted) return
        setBranches(old => old[point.key]?.query !== query ? old :
          ({ ...old, [point.key]: { query, options, loading: false } }))
      }).catch(e => {
        if (signal.aborted) return
        setBranches(old => old[point.key]?.query !== query ? old : ({ ...old,
          [point.key]: { query, options: old[point.key].options, loading: false, issue: e instanceof Error ? e : Error() } }))
      }).finally(() => requests.current.delete(query))
    }
  }, [points, branches, now, departure, destination, failure?.key, retry, activeIndex, enabled, online, freshBranches, minimum])

  async function refresh(force = false) {
    const signal = lifetime.current?.signal
    const latest = current.current[0]
    const time = Date.now()
    const active = activeIndex === undefined ? undefined : rail(latest)[activeIndex]
    if (!enabled || !online || !navigator.onLine || running.current || !visible() || !signal || signal.aborted || (activeIndex !== undefined && !active) ||
      (activeIndex === undefined && time > arrival(latest) + 15 * 60_000) ||
      (!force && ((active || first(latest)).start > time + 45 * 60_000 ||
        (active && time > active.end + 4 * 3_600_000)))) return
    const ids = [...new Set(current.current.flatMap(j => rail(j).filter((l, index) => {
      if (l === active) return true
      if (j === latest && activeIndex !== undefined && index < activeIndex) return false
      return l.end > time - 20 * 60_000 && ((j === latest && force) || l.start < time + 3_600_000)
    }).map(l => l.tripId!)))].slice(0, force ? 20 : 8)
    if (!ids.length) return
    running.current = true
    setRefreshing(true)
    const updates = await Promise.allSettled(ids.map(async id => [id, await transitous.trip(id, false, signal)] as const))
    running.current = false
    if (signal.aborted) return
    const available = updates.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
    setTrips(old => new Map([...old, ...available]))
    setRefreshing(false)
    if (available.length) setUpdated(Math.max(...available.map(([, trip]) => trip.fetchedAt ?? time)))
    setIssue(available.length === ids.length ? undefined : available.length ? 'partialUpdate' : 'liveUnavailable')
  }

  useEffect(() => {
    const refreshVisible = () => { void refresh() }
    refreshVisible()
    const timer = setInterval(refreshVisible, refreshSeconds * 1000)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refreshVisible) }
  }, [selected, activeIndex, enabled, online, refreshSeconds])

  function choose(key: string, option: Journey) {
    const point = points.find(p => p.key === key)
    const record = branches[key]
    const allowed = point && (activeIndex === undefined || (point.index >= activeIndex &&
      !(point.index === activeIndex && progress?.boarded))) && (!failure || point.index <= failure.index)
    const latest = point && allowed && navigator.onLine && usable(record, point, Date.now()).find(j => sameJourney(j, option))
    if (!point || !latest) { setSwitchIssue('expiredBackup'); return false }
    setSwitchIssue(undefined)
    onSelect(switchJourney(journey, point, latest), point.index)
    return true
  }

  return { journey, plans, failure, recommendation, now, updated: online && isFresh(updated, now) ? updated : undefined,
    refreshing: online && refreshing, issue: online && updated && !isFresh(updated, now) ? 'staleLive' as const : issue, switchIssue, choose,
    refresh: () => { void refresh(true) }, retry: () => setRetry(i => i + 1),
    completed, near, reported: Boolean(reported), activeIndex, boarded: progress?.boarded }
}

export type Guidance = ReturnType<typeof useGuidance>
