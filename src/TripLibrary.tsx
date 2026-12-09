import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, Check, CircleAlert, LoaderCircle, Play, RefreshCw, X } from 'lucide-react'
import { arrival, first, rail, scheduledJourney, type Journey } from './domain.ts'
import { ItinerarySession } from './ItinerarySession.tsx'
import type { Itinerary } from './journeyProgress.ts'
import { transitous } from './transitous.ts'
import { journeyKey, type LibraryTrip } from './tripLibrary.ts'
import { verifySavedTrip, type TripVerification } from './verifySavedTrip.ts'
import { usePreferences } from './PreferencesProvider.tsx'
import { lineFor } from './messages.ts'
import { useOnline } from './usePwa.ts'

export function TripLibrary({ trips, activeKey, open, onSearch, onRemove }: {
  trips: LibraryTrip[]; activeKey?: string; open: (id: string, start?: boolean) => void; onSearch: () => void; onRemove: (id: string) => void
}) {
  const { t, clock, date, transfers } = usePreferences()
  return <section className="screen library-screen" aria-labelledby="library-title">
    <div className="screen-title"><h1 id="library-title">{t('trips')}</h1><span>{t('savedCount', { count: trips.length })}</span></div>
    {!trips.length ? <div className="empty panel"><span className="empty-icon"><Bookmark size={24} /></span>
      <h2>{t('emptyTrips')}</h2><p>{t('saveHelp')}</p>
      <button className="primary" type="button" onClick={onSearch}>{t('searchRoutes')}<ArrowRight size={17} /></button>
    </div> : <div className="library-list">
      {trips.map(item => {
        const { route } = item
        const trains = rail(route.journey)
        const scheduled = scheduledJourney(route.journey)
        const start = first(scheduled).start
        const end = arrival(scheduled)
        const active = activeKey === journeyKey(route)
        return <article className={active ? 'library-card panel is-active' : 'library-card panel'} key={item.id}>
          <button type="button" className="library-open" onClick={() => open(item.id)} aria-label={t('viewRoute', { from: route.origin.name, to: route.destination.name })}>
            <span className="library-date"><CalendarDays size={15} />{date(start)}{active && <span className="tag good">{t('tracking')}</span>}</span>
            <span className="library-route"><b>{route.origin.name}</b><ArrowRight size={15} /><b>{route.destination.name}</b></span>
            <span className="library-times"><strong>{clock(start)} → {clock(end)}</strong>
              <span>{transfers(trains.length - 1)}</span><ArrowRight size={17} /></span>
            <span className="library-lines">{trains.map(train => lineFor(t, train.line)).join(' · ')}</span>
          </button>
          <div className="library-actions">
            <button type="button" className="secondary-button" onClick={() => open(item.id, true)}><Play size={16} />{t(active ? 'resume' : 'start')}</button>
            <button type="button" className="text-button" onClick={() => onRemove(item.id)}><X size={15} />{t('unsave')}</button>
          </div>
        </article>
      })}
    </div>}
  </section>
}

const labels = {
  current: 'verified', changed: 'routeChanged', disrupted: 'originalDisrupted', unverified: 'unverified', past: 'tripPast',
} as const

export function SavedTripDetails({ item, startIntent, active, onBack, onStart, onUpdate, onRemove, consumeIntent }: {
  item: LibraryTrip; startIntent: boolean; active: boolean; onBack: () => void; onStart: (route: Itinerary, sourceKey: string) => void
  onUpdate: (id: string, route: Itinerary) => void; onRemove: () => void; consumeIntent: () => void
}) {
  const { t, clock, day, transferMinimum } = usePreferences()
  const online = useOnline()
  const [checked, setChecked] = useState<TripVerification>()
  const [preview, setPreview] = useState<Journey>()
  const [retry, setRetry] = useState(0)
  const started = useRef(false)
  const route = { ...item.route, journey: online ? preview || checked?.journey || item.route.journey : scheduledJourney(item.route.journey) }
  const canStart = online && Boolean(checked && (preview || checked.state === 'current' || checked.state === 'changed')) && arrival(route.journey) > Date.now()
  const sourceKey = journeyKey(item.route)
  useEffect(() => {
    let open = true
    setChecked(undefined)
    setPreview(undefined)
    if (!online) return
    void verifySavedTrip(transitous, item.route, Date.now(), transferMinimum).then(result => { if (open) setChecked(result) })
      .catch(() => { if (open) setChecked({ state: 'unverified', journey: item.route.journey, changes: [], partial: true, checkedAt: Date.now() }) })
    return () => { open = false }
  }, [item.route, retry, transferMinimum, online])

  useEffect(() => {
    if (!startIntent || !checked || !online || started.current) return
    started.current = true
    consumeIntent()
    // Let explicit changes be reviewed before a shortcut starts this trip.
    if (active || checked.state === 'current') onStart(route, sourceKey)
  }, [startIntent, checked, active, consumeIntent, onStart, sourceKey, route, online])

  return <div className="saved-detail">
    <div className="saved-detail-tools">
      <button type="button" className="text-button" onClick={onBack}><ArrowLeft size={17} />{t('trips')}</button>
      <button type="button" className="text-button" onClick={onRemove}><Bookmark size={16} />{t('unsave')}</button>
    </div>
    <div className={checked && (checked.state === 'disrupted' || checked.state === 'unverified') ? 'verification panel verification-warning' : 'verification panel'}
      aria-busy={online && !checked} role="status">
      <div className="verification-header">
        {!online ? <CircleAlert size={18} /> : !checked ? <LoaderCircle className="spin" size={18} /> : checked.state === 'current' ? <Check size={18} /> : <CircleAlert size={18} />}
        <strong>{t(!online ? 'offline' : !checked ? 'verifying' : preview ? 'previewing' : labels[checked.state])}</strong>
        {online && checked && <button type="button" className="text-button" aria-label={t('recheck')} onClick={() => setRetry(i => i + 1)}><RefreshCw size={17} /></button>}
      </div>
      {online && checked && <>
        <p>{t('checkedAt', { time: clock(checked.checkedAt) })}{checked.partial && ` · ${t('partialLive')}`}</p>
        {!preview && checked.changes.length > 0 && <ul>{checked.changes.map(({ line, key, time, track }, i) => {
          const change = time ? time.map(value => day(time[0]) === day(time[1]) ? clock(value) : `${day(value)} ${clock(value)}`).join(' → ') : ''
          return <li key={i}>{lineFor(t, line)} · {t(key, { change, from: track?.[0] || t('unavailable'), to: track?.[1] || '' })}</li>
        })}</ul>}
        {!preview && checked.ticketUnconfirmed && <p>{t('savedTicketIssue')}</p>}
        {!preview && checked.state === 'disrupted' && !checked.ticketUnconfirmed && <p>{t('checkDisruption')}</p>}
        {!preview && checked.state === 'unverified' && <p>{t(checked.replacement ? 'recheckOrNew' : 'recheckLater')}</p>}
        {!preview && checked.replacement && <button type="button" className="option-button" onClick={() => setPreview(checked.replacement)}>
          {t('newOption', { time: clock(first(checked.replacement).start) })}<ArrowRight size={16} />
        </button>}
        {preview && <button type="button" className="text-button" onClick={() => setPreview(undefined)}>{t('backOriginal')}</button>}
      </>}
    </div>
    <ItinerarySession route={route} screen="overview" title={t('savedDetails')} validating={online && !checked} freshBranches
      start={{ label: t(active && !preview ? 'returnLive' : 'start'), disabled: (!active || Boolean(preview)) && !canStart,
        onClick: () => onStart(route, preview ? journeyKey(route) : sourceKey) }}
      save={preview ? { saved: false, label: t('updateSaved'), onClick: () => onUpdate(item.id, route) } : undefined}
      onRoute={setPreview} />
  </div>
}
