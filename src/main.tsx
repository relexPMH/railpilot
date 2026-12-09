import './style.css'
import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowDownUp, ArrowRight, Bookmark, CalendarDays, Check, CircleAlert, Clock3, LoaderCircle, Moon, Route, Search, Settings2, Sun, TrainFront, X } from 'lucide-react'
import { arrival, feasible } from './domain.ts'
import { BottomSheet } from './BottomSheet.tsx'
import { ItinerarySession } from './ItinerarySession.tsx'
import { initialProgress, liveStorageKey, readJourney, saveJourney, type Itinerary, type SavedJourney } from './journeyProgress.ts'
import { transitous } from './transitous.ts'
import { epochInput, nowInput, toEpoch } from './time.ts'
import { SavedTripDetails, TripLibrary } from './TripLibrary.tsx'
import { journeyKey, libraryStorageKey, putLibraryTrip, readLibrary, writeLibrary } from './tripLibrary.ts'
import { PreferencesProvider, usePreferences } from './PreferencesProvider.tsx'
import { empty, stationField, StationInput, type Field } from './StationInput.tsx'
import { SettingsPage } from './SettingsPage.tsx'
import { addHistory, historyKey, readHistory, writeHistory, type SearchEntry } from './searchHistory.ts'
import { AppError, messageFor, type MessageKey } from './messages.ts'
import { importLocalBackup, parseLocalBackup } from './localBackup.ts'
import { preferencesKey } from './preferences.ts'
import { useOnline, usePwaUpdate } from './usePwa.ts'
import { BrandStartup } from './BrandStartup.tsx'

const screens = ['search', 'overview', 'trips', 'live', 'live/details', 'settings'] as const
type Screen = (typeof screens)[number] | `trip/${string}`
const fromHash = (): Screen | undefined => {
  const hash = location.hash.slice(1)
  return /^trip\/[a-z0-9-]+$/.test(hash) ? hash as Screen : screens.find(screen => screen === hash)
}
type PendingAction = { kind: 'start'; route: Itinerary; sourceKey: string } | { kind: 'end'; id: number } |
  { kind: 'remove'; id: string } | { kind: 'clearHistory' } | { kind: 'clearTrips' } |
  { kind: 'import'; backup: ReturnType<typeof parseLocalBackup> }

function App() {
  const { t, date, clock, theme, language, preferences, change, transferMinimum } = usePreferences()
  const online = useOnline()
  const update = usePwaUpdate()
  const [origin, setOrigin] = useState<Field>(() => stationField(preferences.defaultStation))
  const [destination, setDestination] = useState<Field>(empty)
  const [initialDeparture] = useState(nowInput)
  const departureValue = useRef(initialDeparture)
  const departureInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error>()
  const [active, setActive] = useState(readJourney)
  const activeRef = useRef(active)
  const [library, setLibrary] = useState(readLibrary)
  const [history, setHistory] = useState(readHistory)
  const [screen, setScreen] = useState<Screen>(() => fromHash() || (active ? 'live' : 'search'))
  const screenRef = useRef(screen)
  const [draft, setDraft] = useState<Itinerary>()
  const [startIntent, setStartIntent] = useState<string>()
  const [pendingAction, setPendingAction] = useState<PendingAction>()
  const [notice, setNotice] = useState<{ key: MessageKey; error: boolean }>()
  const formActive = useRef(false)
  const appliedDefault = useRef(preferences.defaultStation)
  useEffect(() => {
    const previous = appliedDefault.current
    appliedDefault.current = preferences.defaultStation
    setOrigin(field => !field.value || (previous && field.station?.id === previous.id) ? stationField(preferences.defaultStation) : field)
  }, [preferences.defaultStation])
  useEffect(() => {
    const sync = () => {
      const next = fromHash() || (activeRef.current ? 'live' : 'search')
      if (next === screenRef.current) return
      if (departureInput.current) departureValue.current = departureInput.current.value
      screenRef.current = next
      setStartIntent(undefined)
      setPendingAction(undefined)
      setScreen(next)
    }
    const syncStorage = (event: StorageEvent) => {
      if (event.key === libraryStorageKey || event.key === null) setLibrary(readLibrary())
      if (event.key === historyKey || event.key === null) setHistory(readHistory())
      if (event.key === liveStorageKey || event.key === null) {
        activeRef.current = readJourney()
        setActive(activeRef.current)
      }
    }
    window.addEventListener('hashchange', sync)
    window.addEventListener('storage', syncStorage)
    return () => { window.removeEventListener('hashchange', sync); window.removeEventListener('storage', syncStorage) }
  }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [screen])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 4200)
    return () => clearTimeout(timer)
  }, [notice])

  function navigate(next: Screen, startId?: string) {
    if (departureInput.current) departureValue.current = departureInput.current.value
    screenRef.current = next
    setPendingAction(undefined)
    setStartIntent(startId)
    if (location.hash !== `#${next}`) location.hash = next
    setScreen(next)
  }

  function announce(key: MessageKey, error = false) { setNotice({ key, error }) }

  function persistActive(next?: SavedJourney) {
    const written = saveJourney(next)
    if (!written && !next) { announce('endFailed', true); return false }
    activeRef.current = next
    setActive(next)
    if (!written) announce('progressStorageFailed', true)
    return true
  }

  function startTracking(route: Itinerary, sourceKey: string) {
    persistActive({ route: { ...route, id: Date.now() }, progress: initialProgress, sourceKey })
    navigate('live')
  }

  function requestStart(route: Itinerary, sourceKey = journeyKey(route)) {
    const current = activeRef.current
    if (current && (sourceKey === (current.sourceKey || journeyKey(current.route)) ||
      journeyKey(route) === journeyKey(current.route))) { navigate('live'); return }
    if (arrival(route.journey) <= Date.now()) { announce('tripPast', true); return }
    if (current) { setPendingAction({ kind: 'start', route, sourceKey }); return }
    startTracking(route, sourceKey)
  }

  function changeLibrary(route: Itinerary, id?: string) {
    const latest = readLibrary()
    const result = putLibraryTrip(latest, route, id)
    if (result.duplicate) {
      setLibrary(latest)
      announce('duplicateTrip')
      return
    }
    if (!writeLibrary(result.trips)) { announce('tripStorageFailed', true); return }
    setLibrary(result.trips)
    announce(id ? 'updatedTrip' : 'savedToast')
  }

  function confirmAction() {
    if (!pendingAction) return
    if (pendingAction.kind === 'start') {
      if (arrival(pendingAction.route.journey) <= Date.now()) {
        setPendingAction(undefined)
        announce('tripPast', true)
        return
      }
      startTracking(pendingAction.route, pendingAction.sourceKey)
      return
    }
    if (pendingAction.kind === 'end') {
      if (activeRef.current?.route.id !== pendingAction.id) { setPendingAction(undefined); return }
      if (persistActive()) { navigate('live'); announce('endedToast') }
      return
    }
    if (pendingAction.kind === 'import') {
      try {
        setLibrary(importLocalBackup(pendingAction.backup, localStorage))
        window.dispatchEvent(new StorageEvent('storage', { key: preferencesKey }))
        announce('backupImported')
      } catch { announce('backupFailed', true) }
      setPendingAction(undefined)
      return
    }
    if (pendingAction.kind === 'clearHistory' || pendingAction.kind === 'clearTrips') {
      const searches = pendingAction.kind === 'clearHistory'
      if (!(searches ? writeHistory([]) : writeLibrary([]))) { announce('clearFailed', true); return }
      if (searches) setHistory([])
      else setLibrary([])
      setPendingAction(undefined)
      announce(searches ? 'historyCleared' : 'tripsCleared')
      return
    }
    const latest = readLibrary().filter(trip => trip.id !== pendingAction.id)
    if (!writeLibrary(latest)) { announce('removeFailed', true); return }
    setLibrary(latest)
    if (screen === `trip/${pendingAction.id}`) navigate('trips')
    else setPendingAction(undefined)
    announce('removedToast')
  }

  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (formActive.current || !navigator.onLine) return
    if (!origin.station || !destination.station) { setError(new AppError('selectStations')); return }
    if (origin.station.id === destination.station.id) { setError(new AppError('differentStations')); return }
    let time: number
    try { time = toEpoch(String(new FormData(e.currentTarget).get('departure') ?? '')) }
    catch { setError(new AppError('invalidTime')); return }
    if (time < Date.now() - 60_000) { setError(new AppError('pastDeparture')); return }
    formActive.current = true
    setBusy(true)
    setError(undefined)
    try {
      const routes = await transitous.plan(origin.station.id, destination.station.id, time, false, false, transferMinimum)
      const journey = routes.find(j => feasible(j, time, transferMinimum))
      if (!journey) { setError(new AppError('noRoutes')); return }
      const entry = { origin: origin.station, destination: destination.station, departure: time }
      const nextHistory = addHistory(readHistory(), entry)
      if (writeHistory(nextHistory)) setHistory(nextHistory)
      setDraft({ id: Date.now(), journey, ...entry })
      if (screenRef.current === 'search') navigate('overview')
    } catch (e) { setError(e instanceof Error ? e : Error()) }
    finally { setBusy(false); formActive.current = false }
  }

  function reuse(entry: SearchEntry) {
    setOrigin(stationField(entry.origin))
    setDestination(stationField(entry.destination))
    departureValue.current = entry.departure > Date.now() ? epochInput(entry.departure) : nowInput()
    if (departureInput.current) departureInput.current.value = departureValue.current
    setError(undefined)
  }

  async function selectBackup(file: File) {
    try {
      if (file.size > 5_000_000) throw Error()
      const backup = parseLocalBackup(await file.text())
      if (screenRef.current === 'settings') setPendingAction({ kind: 'import', backup })
    } catch { announce('backupFailed', true) }
  }

  const savedId = screen.startsWith('trip/') ? screen.slice(5) : undefined
  const savedDetail = savedId ? library.find(trip => trip.id === savedId) : undefined
  const activeKey = active && (active.sourceKey || journeyKey(active.route))
  const activeScreen = screen === 'live' ? 'live' : screen === 'live/details' ? 'overview' : undefined
  const saveAction = (route: Itinerary) => {
    const key = journeyKey(route)
    const match = library.find(trip => journeyKey(trip.route) === key)
    return { saved: Boolean(match), onClick: () => { if (match) announce('duplicateTrip'); else changeLibrary(route) } }
  }
  return <div className="shell">
    <header className="top"><div className="top-inner">
      <div className="brand"><img className="brand-icon" src="/icons/railpilot-1.5.svg" width={32} height={32} alt="" /><strong>RailPilot</strong></div>
      <button className="icon-btn" type="button" title={t(theme === 'dark' ? 'light' : 'dark')} aria-label={t(theme === 'dark' ? 'light' : 'dark')}
        onClick={() => change({ appearance: theme === 'dark' ? 'light' : 'dark' })}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={18} />}</button>
    </div></header>
    <main>
      {!online && <p className="pwa-notice" role="status">{t('offlineNotice')}</p>}
      {update && online && <div className="pwa-notice" role="status">
        <span>{t('updateReady')}</span><button type="button" className="text-button" onClick={update}>{t('applyUpdate')}</button>
      </div>}
      {screen === 'search' && <div className="search-screen">
      <section className="intro" aria-labelledby="headline">
        <h1 id="headline">{t('headline')}</h1>
        <p>{t('intro')}</p>
      </section>
      <form className="planner panel" onSubmit={search} noValidate>
        <div className="station-row">
          <StationInput id="origin" label={t('origin')} placeholder={t('stationExample', { station: 'Berlin Hbf' })} field={origin} onChange={setOrigin} />
          <button type="button" className="icon-btn swap" title={t('swap')} aria-label={t('swap')}
            onClick={() => { setOrigin(destination); setDestination(origin) }}><ArrowDownUp size={18} /></button>
          <StationInput id="destination" label={t('destination')} placeholder={t('stationExample', { station: 'Leipzig Hbf' })} field={destination} onChange={setDestination} />
        </div>
        <div className="action-row">
          <div className="departure"><label htmlFor="departure">{t('departTime')} <span>{t('germanTime')}</span></label>
            <div className="input-shell"><CalendarDays size={18} /><input ref={departureInput} id="departure" name="departure"
              type="datetime-local" lang={language} defaultValue={departureValue.current} required /></div>
          </div>
          <button className="primary" type="submit" disabled={busy || !online}>{busy ? <LoaderCircle className="spin" size={19} /> : <Search size={19} />}
            {t(busy ? 'searching' : 'searchRoutes')}<ArrowRight size={18} /></button>
        </div>
        <div className="mode-note"><Check size={17} /><div><strong>Deutschlandticket</strong><span>{t('eligibleRail')}</span></div></div>
        {error && <p className="error" role="alert">{messageFor(t, error)}</p>}
      </form>
      {busy && <div className="route-skeleton panel" aria-hidden="true"><i /><i /><i /></div>}
      {history.length > 0 && <section className="recent-searches">
        <h2>{t('recent')}</h2>
        {history.map(entry => <button key={entry.key} type="button" className="secondary-button"
          aria-label={t('reuse', { from: entry.origin.name, to: entry.destination.name })} onClick={() => reuse(entry)}>
          <Clock3 size={16} /><span><b>{entry.origin.name} → {entry.destination.name}</b><small>{date(entry.departure)} · {clock(entry.departure)}</small></span><ArrowRight size={16} />
        </button>)}
      </section>}
      <footer><span>RailPilot</span><div><a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">{t('dataSource')}</a><a href="https://www.geonames.org/export/" target="_blank" rel="noreferrer">{t('cityNames')}</a><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div></footer>
      </div>}
      {screen === 'overview' && draft && <ItinerarySession key={draft.id} route={draft} screen="overview" save={saveAction(draft)}
        start={{ label: t('start'), onClick: () => requestStart(draft) }}
        onRoute={journey => setDraft(current => current?.id === draft.id ? { ...current, journey } : current)} />}
      {screen === 'trips' && <TripLibrary trips={library} activeKey={activeKey} onSearch={() => navigate('search')}
        open={(id, start) => navigate(`trip/${id}`, start ? id : undefined)}
        onRemove={id => setPendingAction({ kind: 'remove', id })} />}
      {savedDetail && <SavedTripDetails key={savedDetail.id} item={savedDetail} startIntent={startIntent === savedDetail.id}
        active={activeKey === journeyKey(savedDetail.route)} onBack={() => navigate('trips')}
        onStart={requestStart} onUpdate={(id, route) => changeLibrary(route, id)} consumeIntent={() => setStartIntent(undefined)}
        onRemove={() => setPendingAction({ kind: 'remove', id: savedDetail.id })} />}
      {active && <ItinerarySession key={`active-${active.route.id}`} route={active.route} progress={active.progress} screen={activeScreen}
        title={t('liveDetails')} save={saveAction(active.route)} start={{ label: t('returnLive'), onClick: () => navigate('live') }}
        onDetails={() => navigate('live/details')} onEnd={() => { setNotice(undefined); setPendingAction({ kind: 'end', id: active.route.id }) }}
        onProgress={progress => {
          const current = activeRef.current
          if (current?.route.id === active.route.id && current.progress === active.progress) persistActive({ ...current, progress })
        }}
        onRoute={(journey, index) => {
          const current = activeRef.current
          if (current?.route.id !== active.route.id) return
          persistActive({ ...current, route: { ...current.route, journey },
            progress: index === current.progress.completed.length ?
              { ...current.progress, hold: false, boarded: false, missed: false } : current.progress })
        }} />}
      {((screen === 'overview' && !draft) || (activeScreen && !active) || (savedId && !savedDetail)) && <section className="screen empty-page">
        <div className="screen-title"><h1>{t(activeScreen ? 'live' : savedId ? 'savedDetails' : 'overview')}</h1></div>
        <div className="empty panel"><span className="empty-icon"><TrainFront size={24} /></span>
          <h2>{t(activeScreen ? 'noLive' : savedId ? 'noSavedTrip' : 'noSearch')}</h2>
          {activeScreen ? <div className="idle-actions">
            <button className="primary" type="button" onClick={() => navigate('search')}>{t('searchRoutes')}<ArrowRight size={17} /></button>
            <button className="secondary-button" type="button" onClick={() => navigate('trips')}>{t('viewTrips')}</button>
          </div> : <button className="primary" type="button" onClick={() => navigate(savedId ? 'trips' : 'search')}>
            {t(savedId ? 'viewTrips' : 'searchRoutes')}<ArrowRight size={17} />
          </button>}
        </div>
      </section>}
      {screen === 'settings' && <SettingsPage clearHistory={() => setPendingAction({ kind: 'clearHistory' })}
        clearTrips={() => setPendingAction({ kind: 'clearTrips' })} importBackup={file => { void selectBackup(file) }} />}
    </main>
    <nav className="bottom-nav" aria-label={t('nav')}>
      <div>
        {([
          ['search', Search, 'navSearch'], ['overview', Route, 'navOverview'], ['trips', Bookmark, 'trips'],
          ['live', Activity, 'navLive'], ['settings', Settings2, 'settings'],
        ] as const).map(([id, Icon, label]) => <a key={id} href={`#${id}`} aria-label={t(id)} aria-current={screen === id ||
          (id === 'trips' && savedId) || (id === 'live' && screen === 'live/details') ? 'page' : undefined}
          onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); navigate(id) } }}>
          <Icon size={19} strokeWidth={1.75} /><span>{t(label)}</span>{id === 'live' && active && <i aria-hidden="true" />}
        </a>)}
      </div>
    </nav>
    {notice && !(pendingAction?.kind === 'end' && notice.error) && <div className={notice.error ? 'app-toast toast-error' : 'app-toast'} role={notice.error ? 'alert' : 'status'}>
      {notice.error ? <CircleAlert size={18} /> : <Check size={18} />}<span>{t(notice.key)}</span>
      <button className="clear" type="button" aria-label={t('closeNotice')} onClick={() => setNotice(undefined)}><X size={15} /></button>
    </div>}
    {pendingAction && <BottomSheet title={t(pendingAction.kind === 'start' ? 'switchLive' : pendingAction.kind === 'end' ? 'endCurrent' :
      pendingAction.kind === 'clearHistory' ? 'clearHistory' : pendingAction.kind === 'clearTrips' ? 'clearTrips' :
        pendingAction.kind === 'import' ? 'importBackup' : 'removeTrip')}
      onClose={() => setPendingAction(undefined)}>
      <div className="sheet-body">
        <p>{pendingAction.kind === 'start' ? t('switchLivePrompt', { old: active?.route.destination.name || '', next: pendingAction.route.destination.name }) :
          t(pendingAction.kind === 'end' ? 'endLivePrompt' : pendingAction.kind === 'clearHistory' ? 'clearHistoryPrompt' :
            pendingAction.kind === 'clearTrips' ? 'clearTripsPrompt' : pendingAction.kind === 'import' ? 'importPrompt' : 'removeTripPrompt')}</p>
        {pendingAction.kind === 'end' && notice?.error && <p className="error" role="alert">{t(notice.key)}</p>}
        <div className="confirm-actions">
          <button type="button" className="secondary-button" onClick={() => setPendingAction(undefined)}>{t('cancel')}</button>
          <button type="button" className="primary" onClick={confirmAction}>{t(pendingAction.kind === 'start' ? 'confirmSwitch' :
            pendingAction.kind === 'end' ? 'confirmEnd' : pendingAction.kind === 'remove' ? 'confirmRemove' :
              pendingAction.kind === 'import' ? 'importBackup' : 'confirmClear')}</button>
        </div>
      </div>
    </BottomSheet>}
  </div>
}

createRoot(document.getElementById('root')!).render(<PreferencesProvider><App /><BrandStartup /></PreferencesProvider>)
