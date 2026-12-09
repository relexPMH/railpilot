import { useEffect, useId, useState, type CSSProperties } from 'react'
import logoSvg from '../public/icons/railpilot-1.5.svg?raw'
import { usePreferences } from './PreferencesProvider.tsx'
import { shouldPlayStartup, startupDuration, startupFrame, startupGeometry } from './startupMotion.ts'
import './startup-motion.css'

const reducedMotion = '(prefers-reduced-motion: reduce)'
const logo = startupGeometry(logoSvg)

export function BrandStartup() {
  const { preferences } = usePreferences()
  const id = useId()
  const [frame, setFrame] = useState(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return shouldPlayStartup(preferences.startupAnimation, preferences.animations,
      matchMedia(reducedMotion).matches, document.visibilityState, navigation?.type) ? startupFrame(0, logo) : null
  })
  const active = frame !== null && preferences.startupAnimation && preferences.animations

  useEffect(() => {
    if (!active) {
      setFrame(null)
      return
    }
    const reduced = matchMedia(reducedMotion)
    if (reduced.matches || document.hidden) { setFrame(null); return }
    let start: number | undefined
    let animation: number
    const stop = () => { cancelAnimationFrame(animation); setFrame(null) }
    const onReduced = () => { if (reduced.matches) stop() }
    const onVisibility = () => { if (document.hidden) stop() }
    const tick = (time: number) => {
      start ??= time
      const elapsed = time - start
      if (elapsed >= startupDuration) { stop(); return }
      setFrame(startupFrame(elapsed, logo))
      animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
    reduced.addEventListener('change', onReduced)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelAnimationFrame(animation)
      reduced.removeEventListener('change', onReduced)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [active])

  if (!active || !frame) return null
  const rail = (index: number) => `#${id}-${index}`
  return <div className="brand-startup" aria-hidden="true" style={frame.styles as CSSProperties}>
    <svg viewBox="0 0 420 252" aria-hidden="true">
      <defs>{frame.paths.map((path, i) => <path key={i} id={`${id}-${i}`} pathLength={1} d={path} />)}</defs>
      <rect className="startup-tile" x={170} y={58} width={80} height={80} rx={21} />
      <g className="startup-lines">
        <g className="startup-route-main"><use href={rail(0)} /><use href={rail(1)} /></g>
        <use className="startup-route-branch" href={rail(2)} />
        <g className="startup-logo-main"><use href={rail(0)} /><use href={rail(1)} /></g>
        <use className="startup-logo-branch" href={rail(2)} />
      </g>
      <text className="startup-wordmark" x={210} y={180} textAnchor="middle">RailPilot</text>
    </svg>
  </div>
}
