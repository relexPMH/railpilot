import { useEffect, useState } from 'react'
import type { Journey } from './domain.ts'
import { JourneyOverview, type ChooseRoute, type SaveAction, type StartAction } from './JourneyOverview.tsx'
import { LiveJourney } from './LiveJourney.tsx'
import { advanceObserved, type Itinerary, type Progress } from './journeyProgress.ts'
import { useGuidance } from './useGuidance.ts'
import { usePreferences } from './PreferencesProvider.tsx'
import type { MessageKey } from './messages.ts'
import { useOnline } from './usePwa.ts'

export function ItinerarySession({ route, progress, screen, start, save, onRoute, onProgress,
  title, onDetails, onEnd, validating, freshBranches }: {
  route: Itinerary; progress?: Progress; screen?: 'overview' | 'live'; start: StartAction; save?: SaveAction
  onRoute: (journey: Journey, index: number) => void; onProgress?: (progress: Progress) => void
  title?: string; onDetails?: () => void; onEnd?: () => void; validating?: boolean; freshBranches?: boolean
}) {
  const { preferences, transferMinimum, t } = usePreferences()
  const online = useOnline()
  const guide = useGuidance(route, onRoute, progress, { enabled: !validating, online, freshBranches, minimum: transferMinimum,
    refreshSeconds: preferences.refreshSeconds })
  const [notice, setNotice] = useState<MessageKey>()
  const choose: ChooseRoute = (key, option) => {
    if (guide.choose(key, option)) setNotice('routeSwitched')
  }
  useEffect(() => {
    if (!online || document.hidden || !preferences.autoAdvance || !progress || !onProgress) return
    const updated = advanceObserved(progress, guide.journey, guide.now, guide.failure?.index === guide.activeIndex, transferMinimum)
    if (updated !== progress) onProgress(updated)
  }, [online, progress, guide.journey, guide.now, guide.failure?.index, guide.activeIndex, onProgress, preferences.autoAdvance, transferMinimum])

  if (screen === 'live' && progress && onProgress) return <LiveJourney route={route} guide={guide}
    progress={progress} setProgress={onProgress} choose={choose} notice={notice ? t(notice) : ''} onDetails={onDetails} onEnd={onEnd} />
  if (screen === 'overview') return <JourneyOverview route={route} guide={guide}
    choose={choose} notice={notice ? t(notice) : ''} title={title || t('overview')} start={start} save={save} validating={validating} />
  return null
}
