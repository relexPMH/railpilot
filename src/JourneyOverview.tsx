import { AlertTriangle, ArrowRight, Bookmark, Check, ChevronDown, GitBranch, Play, RefreshCw } from 'lucide-react'
import { arrival, broken, first, rail, signature, type Journey } from './domain.ts'
import type { BranchPoint } from './guidance.ts'
import { JourneyBody } from './JourneyDetails.tsx'
import type { Itinerary } from './journeyProgress.ts'
import type { Guidance } from './useGuidance.ts'
import { ticketIssue } from './ticketPolicy.ts'
import { lineFor, messageFor, type MessageKey } from './messages.ts'
import { usePreferences } from './PreferencesProvider.tsx'

export type ChooseRoute = (key: string, option: Journey) => void

export function branchAvailable(guide: Guidance, index: number) {
  const plan = guide.plans[index]
  if (!plan || guide.completed || (guide.activeIndex !== undefined && index < guide.activeIndex) ||
    (guide.failure && index > guide.failure.index) || (guide.boarded && index === guide.activeIndex)) return false
  return guide.failure?.key === plan.point.key || (index > 0 && plan.point.outgoing.start >= guide.now)
}

export function Alternatives({ guide, index, choose }: { guide: Guidance; index: number; choose: ChooseRoute }) {
  const { t, clock } = usePreferences()
  const plan = guide.plans[index]
  if (!plan) return null
  return <div className="branch-tree">
    {plan.options.map((option, i) => <details className="branch-option" key={signature(option)}>
      <summary><span>{t('option', { count: i + 1, line: lineFor(t, first(option).line) })}</span>
        <small>{t('departArrive', { start: clock(first(option).start), end: clock(arrival(option)) })}</small><ChevronDown size={16} /></summary>
      <JourneyBody journey={option} />
      <button className="option-button" type="button" onClick={() => choose(plan.point.key, option)}>{t('useRoute')} <ArrowRight size={16} /></button>
    </details>)}
    {plan.loading && <p className="branch-note" role="status">{t('routingBackup')}</p>}
    {plan.issue && <p className="branch-note">{messageFor(t, plan.issue)} <button type="button" className="text-button" onClick={guide.retry}>{t('retry')}</button></p>}
    {!plan.options.length && !plan.loading && !plan.issue && <p className="branch-note">{t('noBackups')}</p>}
  </div>
}

export function BackupBranch({ guide, index, choose }: { guide: Guidance; index: number; choose: ChooseRoute }) {
  const { t } = usePreferences()
  if (!branchAvailable(guide, index)) return null
  const plan = guide.plans[index]
  return <details className="branch" key={plan.point.key}>
    <summary><GitBranch size={16} /><span>{t('backups')}</span>
      <small>{plan.loading ? t('calculating') : t('viable', { count: plan.options.length })}</small><ChevronDown size={16} /></summary>
    <Alternatives guide={guide} index={index} choose={choose} />
  </details>
}

export function failureTitle(guide: Guidance, point: BranchPoint): MessageKey {
  if (guide.reported) return 'missed'
  if (ticketIssue(point.outgoing.ticket)) return 'ticketIssue'
  return broken(point.outgoing) ? 'trainCancelled' : 'missedRisk'
}

export function Disruption({ guide, choose, more }: { guide: Guidance; choose: ChooseRoute; more?: () => void }) {
  const { t, clock } = usePreferences()
  const point = guide.failure
  if (!point) return null
  const option = guide.recommendation
  const available = branchAvailable(guide, point.index)
  return <div className="disruption" role="status">
    <div><AlertTriangle size={18} /><strong>{point.name} · {t(failureTitle(guide, point))}</strong></div>
    {available && option ? <>
      <p>{t('fastestBackup')} · <b>{lineFor(t, first(option).line)}</b> · {t('departArrive', { start: clock(first(option).start), end: clock(arrival(option)) })}</p>
      <button className="option-button" type="button" onClick={() => choose(point.key, option)}>{t('switchBackup')} <ArrowRight size={16} /></button>
    </> : available && <p>{t(guide.plans[point.index]?.loading ? 'lookingBackups' : 'noBackups')}</p>}
    {available && (more ? <button className="text-button" type="button" onClick={more}>{t('moreBackups')}</button> :
      point.index === 0 && <BackupBranch guide={guide} index={0} choose={choose} />)}
  </div>
}

export function Monitor({ guide }: { guide: Guidance }) {
  const { t, clock } = usePreferences()
  return <div className="monitor">
    <div><span className={guide.updated && !guide.issue ? 'monitor-dot online' : 'monitor-dot'} />
      <span>{guide.completed ? t(guide.activeIndex === undefined ? 'pastEta' : 'railEnded') : guide.refreshing ? t('refreshing') :
        guide.updated ? t('lastChecked', { time: clock(guide.updated) }) : t(guide.near ? 'waitingUpdates' : 'monitoringWindow')}</span></div>
    {!guide.completed && <button className="text-button" type="button" onClick={guide.refresh} disabled={guide.refreshing}><RefreshCw size={14} />{t('refresh')}</button>}
    {guide.issue && <p>{t(guide.issue)}</p>}
  </div>
}

export type StartAction = { label: string; onClick: () => void; disabled?: boolean }
export type SaveAction = { saved: boolean; onClick: () => void; label?: string }

export function JourneyOverview({ route, guide, choose, notice, title, start, save, validating }: {
  route: Itinerary; guide: Guidance; choose: ChooseRoute; notice: string; title: string; start: StartAction; save?: SaveAction; validating?: boolean
}) {
  const { t, clock, day, duration, transfers } = usePreferences()
  const { journey, failure } = guide
  const end = arrival(journey)
  const trains = rail(journey)
  return <div className="screen overview-screen">
    <div className="screen-title"><h1>{title}</h1><span>{t('germanTime')}</span></div>
    <article className={failure ? 'journey panel has-failure' : 'journey panel'}>
      <div className="journey-heading">
        <div><span className={failure ? 'tag danger' : 'tag good'}>{failure ? <AlertTriangle size={14} /> : <Check size={14} />}{t(failure ? 'routeAffected' : 'mainRoute')}</span>
          <h3>{route.origin.name} <ArrowRight size={17} /> {route.destination.name}</h3>
          <p>{duration(end - first(journey).start)} · {transfers(trains.length - 1)}</p>
        </div>
        <div className="eta"><span>{t(failure ? 'originalEta' : 'departAndArrive')}</span>
          <strong aria-label={t('departArrive', { start: clock(first(journey).start), end: clock(end) })}>
            {clock(first(journey).start)} → {clock(end)}
          </strong>
          <small>{day(first(journey).start)}{day(first(journey).start) !== day(end) && ` → ${day(end)}`}</small>
        </div>
      </div>
      <div className={save ? 'overview-actions save-actions' : 'overview-actions'}>
        <button className="primary" type="button" onClick={start.onClick} disabled={start.disabled}>
          <Play size={18} />{start.label}<ArrowRight size={17} />
        </button>
        {save && <button className="secondary-button save-action" type="button" onClick={save.onClick} aria-pressed={save.saved} disabled={validating}>
          {save.saved ? <Check size={17} /> : <Bookmark size={17} />}{save.label || t(save.saved ? 'saved' : 'save')}
        </button>}
      </div>
      {!validating && <Disruption guide={guide} choose={choose} />}
      {(guide.switchIssue || notice) && <p className="switch-status" role="status">{guide.switchIssue ? t(guide.switchIssue) : notice}</p>}
      <JourneyBody journey={journey} branch={validating ? undefined : index => <BackupBranch guide={guide} index={index} choose={choose} />} />
      {!validating && <Monitor guide={guide} />}
    </article>
  </div>
}
