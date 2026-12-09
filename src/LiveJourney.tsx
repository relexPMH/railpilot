import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, ArrowRight, Check, ChevronDown, ChevronUp, CircleStop, Clock3, Ellipsis, Footprints, MapPin, Radio, SlidersHorizontal, TrainFront } from 'lucide-react'
import { arrival, broken, first, rail, transfers, type Leg } from './domain.ts'
import { Platform, TrainLeg } from './JourneyDetails.tsx'
import { Alternatives, branchAvailable, Disruption, failureTitle, Monitor, type ChooseRoute } from './JourneyOverview.tsx'
import { confirmLeg, correctProgress, type Itinerary, type Progress } from './journeyProgress.ts'
import type { Guidance } from './useGuidance.ts'
import { BottomSheet } from './BottomSheet.tsx'
import { ticketConfirmed } from './ticketPolicy.ts'
import { usePreferences } from './PreferencesProvider.tsx'
import { lineFor } from './messages.ts'

function EventTime({ leg, arrivalEvent }: { leg: Leg; arrivalEvent?: boolean }) {
  const { t, clock, day } = usePreferences()
  const stop = arrivalEvent ? leg.to : leg.from
  const scheduled = arrivalEvent ? leg.scheduledEnd : leg.scheduledStart
  const time = arrivalEvent ? leg.end : leg.start
  const reason = arrivalEvent ? stop.arrivalReason : stop.departureReason
  const observed = reason === 'OBSERVED'
  const updated = observed || reason === 'PREDICTED' || reason === 'PROPAGATED' || (!reason && leg.realtime && time !== scheduled)
  return <div className="live-stop">
    <div><small>{t(arrivalEvent ? 'arrive' : 'depart')}</small><strong>{stop.name}</strong><Platform stop={stop} /></div>
    <div className="event-time">
      <b>{clock(updated ? time : scheduled)}</b>
      <small>{t(observed ? 'actual' : updated ? 'estimated' : 'scheduled')}{updated && ` · ${t('originallyPlanned', { time: clock(scheduled) })}`}</small>
      {day(leg.start) !== day(time) && <small>{day(time)}</small>}
    </div>
  </div>
}

function LiveTrain({ leg, progress, now }: { leg: Leg; progress: Progress; now: number }) {
  const { t } = usePreferences()
  const delay = Math.round(Math.max(leg.end - leg.scheduledEnd, leg.start - leg.scheduledStart) / 60_000)
  const invalid = broken(leg) || progress.missed
  const departed = leg.from.departureReason === 'OBSERVED' && (leg.from.departure ?? Infinity) <= now
  const waiting = now < leg.start
  const ticketAlert = !ticketConfirmed(leg.ticket)
  const phase = invalid ? 'legAffected' : now >= leg.end ? 'waitingArrival' :
    progress.boarded ? 'aboard' : departed ? 'departed' : waiting ? 'waitingDeparture' : 'waitingBoarding'
  return <article className={invalid ? 'live-card panel live-invalid' : 'live-card panel'} aria-label={t('currentLeg')}>
    <div className="live-card-header">
      <div className="live-phase"><Activity size={15} />{t(phase)}</div>
      <span className={invalid ? 'tag danger' : ticketAlert || delay > 0 ? 'tag warning' : 'tag good'}>
        {invalid || ticketAlert ? <AlertTriangle size={13} aria-hidden /> :
          delay > 0 || !leg.realtime ? <Clock3 size={13} aria-hidden /> : <Radio size={13} aria-hidden />}
        {delay > 0 && !progress.missed && !invalid && !ticketAlert ? t('delay', { count: delay }) :
          t(progress.missed ? 'reportedMissed' : invalid ? 'cancelled' : ticketAlert ? 'ticketReview' : leg.realtime ? 'liveUpdate' : 'timetable')}
      </span>
    </div>
    <div className="live-train-title">
      <div className="live-train-icon"><TrainFront size={27} /></div>
      <div><div className="live-line"><h2>{lineFor(t, leg.line)}</h2>{leg.number && <span>{t('trainNumber', { number: leg.number })}</span>}</div>
        <p><ArrowRight size={14} />{leg.headsign || leg.to.name}</p></div>
    </div>
    <div className="live-stops"><EventTime leg={leg} /><EventTime leg={leg} arrivalEvent /></div>
  </article>
}

function TransferDetails({ guide, index, choose }: { guide: Guidance; index: number; choose: ChooseRoute }) {
  const { t, clock, duration, transferMinimum } = usePreferences()
  const plan = guide.plans[index]
  if (!plan) return null
  const change = transfers(guide.journey, transferMinimum)[index - 1]
  const outgoing = plan.point.outgoing
  const failure = guide.failure?.index === index
  return <div className="sheet-body">
    <section className="transfer-card panel">
      <div><MapPin size={18} /><div><h3>{plan.point.name}</h3>
        <p>{lineFor(t, outgoing.line)} · {t('departureAt', { time: clock(outgoing.start) })} · <Platform stop={outgoing.from} /></p></div></div>
      {failure ? <strong className="transfer-risk">{t(failureTitle(guide, plan.point))}</strong> : change && <>
        <p>{t('transferGap', { duration: duration(outgoing.start - change.incoming.end) })} · {t('minimum', { duration: duration(change.minimum) })}</p>
        {guide.now >= change.incoming.end && <p>{t('departureIn', { duration: duration(outgoing.start - guide.now) })}</p>}
      </>}
    </section>
    <h3 className="sheet-section-title">{t('backups')}</h3>
    {branchAvailable(guide, index) ? <Alternatives guide={guide} index={index} choose={choose} /> :
      <p className="branch-note">{t('noBackups')}</p>}
  </div>
}

export function LiveJourney({ route, guide, progress, setProgress, choose, notice, onDetails, onEnd }: {
  route: Itinerary; guide: Guidance; progress: Progress; setProgress: (progress: Progress) => void; choose: ChooseRoute; notice: string
  onDetails?: () => void; onEnd?: () => void
}) {
  const { t, clock, day, duration, transferMinimum } = usePreferences()
  const [sheet, setSheet] = useState<'transfer' | 'confirm' | 'progress' | 'menu' | null>(null)
  const [transferIndex, setTransferIndex] = useState(0)
  const [correction, setCorrection] = useState<number>()
  const trains = rail(guide.journey)
  const index = progress.completed.length
  const leg = trains[index]
  const next = trains[index + 1]
  const arrivalTime = arrival(guide.journey)
  const last = trains[trains.length - 1]
  const finalWalk = arrivalTime - last.end
  const entryWalk = guide.journey.legs.slice(0, guide.journey.legs.indexOf(first(guide.journey)))
    .reduce((sum, item) => sum + item.duration, 0)
  const finished = !leg && (!finalWalk || progress.arrived !== undefined)
  const total = trains.length
  const close = () => { setSheet(null); setCorrection(undefined) }
  const openTransfer = (point: number) => { setTransferIndex(point); setSheet('transfer') }
  useEffect(() => { window.scrollTo(0, 0) }, [index])
  useEffect(() => { setSheet(null); setCorrection(undefined) }, [index])

  const complete = () => {
    setProgress(leg ? confirmLeg(progress, guide.journey, Date.now()) : { ...progress, arrived: Date.now() })
    close()
  }
  const setBoarded = (boarded: boolean) => { setProgress({ ...progress, boarded, missed: false }); close() }
  const reportMissed = () => { setProgress({ ...progress, missed: true, boarded: false }); close() }
  const nextChange = transfers(guide.journey, transferMinimum)[index]
  const transferClock = next && nextChange && (guide.now < nextChange.incoming.end ?
    t('gap', { duration: duration(next.start - nextChange.incoming.end) }) : t('departureIn', { duration: duration(next.start - guide.now) }))

  return <div className="screen live-screen">
    <header className="live-header">
      <div><span className="live-kicker"><Activity size={14} />{t('live')}</span><h1>{route.destination.name}</h1></div>
      <div className="live-header-actions">
        <div className="eta"><span>{t(finished ? 'arrived' : guide.failure ? 'originalEta' : 'eta')}</span>
          <strong>{clock(progress.arrived ?? arrivalTime)}</strong><small>{day(progress.arrived ?? arrivalTime)}</small></div>
        {onEnd && <button className="icon-btn live-menu" type="button" aria-label={t('liveMenu')} aria-haspopup="dialog"
          onClick={() => setSheet('menu')}><Ellipsis size={21} /></button>}
      </div>
    </header>
    <div className="route-progress" aria-label={t('progress', { count: index, total })}>
      <div aria-hidden="true">{trains.map((train, i) => <i key={`${train.tripId}-${i}`} className={i < index ? 'done' : i === index ? 'focused' : ''} />)}</div>
      <span>{leg ? t('legOf', { index: index + 1, total }) : t('legsDone', { count: total })}</span>
    </div>
    {leg ? <LiveTrain leg={leg} progress={progress} now={guide.now} /> :
      <article className="live-card panel arrival-card"><div className="live-train-icon">{finished ? <Check size={26} /> : <Footprints size={26} />}</div>
        <div><h2>{t(finished ? 'journeyDone' : 'finalWalk')}</h2>
          <p>{finished ? route.destination.name : t('walkEnd', { station: route.destination.name, duration: duration(finalWalk) })}</p></div>
      </article>}
    <Disruption guide={guide} choose={choose} more={() => { if (guide.failure) openTransfer(guide.failure.index) }} />
    {!index && leg && entryWalk > 0 && !progress.boarded && guide.now < leg.start &&
      <p className="walk live-walk"><Footprints size={16} />{t('walkBoard', { duration: duration(entryWalk) })}</p>}
    <div className="live-actions">
      {!finished && <button className="primary" type="button" onClick={() => setSheet('confirm')}>
        <Check size={18} />{t(leg ? 'confirmStop' : 'confirmDestination')}
      </button>}
      <button className="secondary-button" type="button" onClick={() => setSheet('progress')}><SlidersHorizontal size={17} />{t('adjustProgress')}</button>
      {finished && onEnd && <button className="secondary-button" type="button" onClick={onEnd}>{t('endTracking')}</button>}
    </div>
    {(guide.switchIssue || notice) && <p className="switch-status" role="status">{guide.switchIssue ? t(guide.switchIssue) : notice}</p>}
    {next && <button className="next-transfer panel" type="button" onClick={() => openTransfer(index + 1)}>
      <span className="transfer-icon"><MapPin size={19} /></span>
      <span><small>{t('nextTransfer')}{transferClock && ` · ${transferClock}`}</small><strong>{leg.to.name}</strong>
        <span>{lineFor(t, next.line)} · {clock(next.start)} <Platform stop={next.from} /></span></span><ChevronUp size={19} />
    </button>}
    {next && <section className="compact-group" aria-labelledby="upcoming-title">
      <h2 id="upcoming-title">{t('futureLegs')}</h2>
      {trains.slice(index + 1).map((train, i) => <details className="compact-leg panel" key={`${train.tripId}-${i}`}>
        <summary><b>{lineFor(t, train.line)}</b><span>{train.to.name}</span><time>{clock(train.start)}</time><ChevronDown size={16} /></summary>
        <TrainLeg leg={train} />
      </details>)}
    </section>}
    {index > 0 && <section className="compact-group completed-group" aria-labelledby="completed-title">
      <h2 id="completed-title">{t('pastLegs')}</h2>
      {progress.completed.map((record, i) => <details className="compact-leg completed-leg panel" key={`${record.leg.tripId}-${i}`}>
        <summary><Check size={15} /><b>{lineFor(t, record.leg.line)}</b><span>{record.leg.to.name}</span><time>{clock(record.at)}</time><ChevronDown size={16} /></summary>
        <TrainLeg leg={record.leg} /><p className="record-note">{t(record.source === 'observed' ? 'operatorRecord' : 'manualRecord')} · {clock(record.at)}</p>
      </details>)}
    </section>}
    <div className="live-tools">
      {onDetails && <button className="text-button" type="button" onClick={onDetails}>{t('liveDetails')} <ArrowRight size={14} /></button>}
      <Monitor guide={guide} />
    </div>
    {sheet === 'menu' && <BottomSheet title={t('liveMenu')} onClose={close}>
      <div className="sheet-body">
        <button className="secondary-button danger-text" type="button" onClick={() => { close(); onEnd?.() }}>
          <CircleStop size={18} />{t('endCurrent')}
        </button>
      </div>
    </BottomSheet>}
    {sheet === 'transfer' && <BottomSheet title={t(transferIndex === index + 1 ? 'nextTransfer' : 'transferBackups')} onClose={close}>
      <TransferDetails guide={guide} index={transferIndex} choose={(key, option) => { choose(key, option); close() }} />
    </BottomSheet>}
    {sheet === 'confirm' && <BottomSheet title={t(leg ? 'confirmLegTitle' : 'confirmDestination')} onClose={close}>
      <div className="sheet-body"><p>{t('didArrive', { station: leg?.to.name || route.destination.name })}</p>
        <button className="primary sheet-action" type="button" onClick={complete}><Check size={18} />{t('iArrived')}</button>
      </div>
    </BottomSheet>}
    {sheet === 'progress' && <BottomSheet title={t('adjustProgress')} onClose={close}>
      <div className="sheet-body">
        {leg && <div className="progress-actions">
          {!broken(leg) && <button className="secondary-button" type="button" onClick={() => setBoarded(!progress.boarded)}>
            <TrainFront size={16} />{t(progress.boarded ? 'notBoarded' : 'iBoarded')}</button>}
          {!progress.boarded && !progress.missed && <button className="secondary-button" type="button" onClick={reportMissed}>{t('iMissed')}</button>}
        </div>}
        <p>{t('correctionHelp')}</p>
        <div className="progress-list">
          {trains.map((train, i) => <button type="button" key={`${train.tripId}-${i}`} className="progress-row"
            aria-pressed={correction === i} onClick={() => setCorrection(i)}>
            <b>{lineFor(t, train.line)}</b><span>{train.to.name}</span><small>{t(i === index ? 'current' : i < index ? 'done' : 'toBoard')}</small>
          </button>)}
        </div>
        <button className="primary sheet-action" type="button" disabled={correction === undefined} onClick={() => {
          if (correction !== undefined) setProgress(correctProgress(progress, guide.journey, correction, Date.now()))
          close()
        }}>{t('confirmProgress')}<ArrowRight size={17} /></button>
      </div>
    </BottomSheet>}
  </div>
}
