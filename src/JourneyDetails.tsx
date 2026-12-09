import React from 'react'
import { AlertTriangle, ArrowDown, ArrowRight, CircleX, Clock3, Radio, TrainFront } from 'lucide-react'
import { arrival, broken, rail, transfers, type Journey, type Leg } from './domain.ts'
import { ticketIssue } from './ticketPolicy.ts'
import { usePreferences } from './PreferencesProvider.tsx'
import { lineFor } from './messages.ts'

export function Platform({ stop }: { stop: Leg['from'] }) {
  const { t } = usePreferences()
  const track = stop.track || stop.scheduledTrack
  return <span className={stop.track && stop.scheduledTrack && stop.track !== stop.scheduledTrack ? 'platform changed' : 'platform'}>
    {track ? t('track', { track }) : t('noTrack')}
    {stop.track && stop.scheduledTrack && stop.track !== stop.scheduledTrack && t('oldTrack', { track: stop.scheduledTrack })}
  </span>
}

export function TrainLeg({ leg }: { leg: Leg }) {
  const { t, clock } = usePreferences()
  const delay = Math.round(Math.max(leg.end - leg.scheduledEnd, leg.start - leg.scheduledStart) / 60_000)
  const ticketAlert = ticketIssue(leg.ticket)
  return <div className={broken(leg) ? 'train-leg invalid' : 'train-leg'}>
    <div className="train-meta"><span className="line"><TrainFront size={14} />{lineFor(t, leg.line)}</span>
      {leg.number && <span className="muted">{t('trainNumber', { number: leg.number })}</span>}
      {leg.operator && <span className="muted">{leg.operator}</span>}
      {leg.headsign && <span className="headsign"><ArrowRight size={13} />{leg.headsign}</span>}
      <span className={broken(leg) || ticketAlert ? 'tag danger' : delay > 0 ? 'tag warning' : 'tag'}>
        {broken(leg) ? <CircleX size={13} aria-hidden /> : ticketAlert ? <AlertTriangle size={13} aria-hidden /> :
          delay > 0 || !leg.realtime ? <Clock3 size={13} aria-hidden /> : <Radio size={13} aria-hidden />}
        {broken(leg) ? t('cancelled') : ticketAlert ? t('ticketReview') : delay > 0 ? t('delay', { count: delay }) : t(leg.realtime ? 'liveUpdate' : 'timetable')}
      </span>
    </div>
    <div className="stops">
      <div><time dateTime={new Date(leg.start).toISOString()}>{clock(leg.start)}{leg.start !== leg.scheduledStart && <small>{t('wasTime', { time: clock(leg.scheduledStart) })}</small>}</time><span>{leg.from.name}</span><Platform stop={leg.from} /></div>
      <div><time dateTime={new Date(leg.end).toISOString()}>{clock(leg.end)}{leg.end !== leg.scheduledEnd && <small>{t('wasTime', { time: clock(leg.scheduledEnd) })}</small>}</time><span>{leg.to.name}</span><Platform stop={leg.to} /></div>
    </div>
  </div>
}

export function JourneyBody({ journey, branch }: { journey: Journey; branch?: (index: number) => React.ReactNode }) {
  const { t, duration, transferMinimum } = usePreferences()
  const trains = rail(journey)
  const changes = transfers(journey, transferMinimum)
  const firstWalk = journey.legs.slice(0, journey.legs.indexOf(trains[0])).reduce((sum, l) => sum + l.duration, 0)
  const lastWalk = arrival(journey) - trains.at(-1)!.end
  return <div className="itinerary">
    {firstWalk > 0 && <p className="walk"><ArrowDown size={14} />{t('walkBoard', { duration: duration(firstWalk) })}</p>}
    {trains.map((leg, i) => <React.Fragment key={`${leg.tripId}-${i}`}>
      <TrainLeg leg={leg} />
      {changes[i] && <div className="transfer-node">
        <div className={changes[i].margin < 0 || broken(changes[i].outgoing) ? 'transfer invalid' : 'transfer'}>
          <ArrowDown size={17} /><div><strong>{t('transferAt', { station: leg.to.name })}</strong>
            <span>{broken(changes[i].outgoing) ? t('nextCancelled') : changes[i].margin < 0 ? t('missedRisk') :
              t('gap', { duration: duration(changes[i].outgoing.start - leg.end) })}
              {' · '}{t('minimum', { duration: duration(changes[i].minimum) })}</span>
          </div>
        </div>
        {branch?.(i + 1)}
      </div>}
    </React.Fragment>)}
    {lastWalk > 0 && <p className="walk"><ArrowDown size={14} />{t('walkDestination', { duration: duration(lastWalk) })}</p>}
  </div>
}

