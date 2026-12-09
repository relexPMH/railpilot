import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { translate, type Language, type Translate } from './messages.ts'
import { preferencesKey, readPreferences, selectedLanguage, writePreferences, type Preferences } from './preferences.ts'
import { minutes, ZONE } from './time.ts'

function deviceLanguages() { return navigator.languages.length ? navigator.languages : [navigator.language] }

type SettingsContext = {
  preferences: Preferences
  change: (patch: Partial<Preferences>) => void
  storageError: boolean
  language: Language
  theme: 'light' | 'dark'
  transferMinimum: number
  t: Translate
  clock: (value: number) => string
  day: (value: number) => string
  date: (value: number) => string
  duration: (ms: number) => string
  transfers: (count: number) => string
}
const Context = createContext<SettingsContext | undefined>(undefined)

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(readPreferences)
  const current = useRef(preferences)
  const hasLocalChanges = useRef(false)
  const [device, setDevice] = useState(deviceLanguages)
  const [darkSystem, setDarkSystem] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [storageError, setStorageError] = useState(false)
  const language = selectedLanguage(preferences, device)
  const theme = preferences.appearance === 'system' ? (darkSystem ? 'dark' : 'light') : preferences.appearance
  const change = useCallback((patch: Partial<Preferences>) => {
    const next = { ...current.current, ...patch }
    current.current = next
    setPreferences(next)
    hasLocalChanges.current = !writePreferences(next)
    setStorageError(hasLocalChanges.current)
  }, [])

  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const onTheme = () => setDarkSystem(media.matches)
    const onLanguage = () => setDevice(deviceLanguages())
    const restorePreferences = () => {
      current.current = readPreferences()
      setPreferences(current.current)
    }
    const sync = (event: StorageEvent) => {
      if (event.key === preferencesKey || event.key === null) restorePreferences()
    }
    const restorePage = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      if (!hasLocalChanges.current) restorePreferences()
      onLanguage()
      onTheme()
    }
    media.addEventListener('change', onTheme)
    window.addEventListener('languagechange', onLanguage)
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', restorePage)
    return () => {
      media.removeEventListener('change', onTheme)
      window.removeEventListener('languagechange', onLanguage)
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', restorePage)
    }
  }, [])

  const formatting = useMemo(() => {
    const t: Translate = (key, params) => translate(language, key, params)
    const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(language, { timeZone: ZONE, ...options }).format
    const clock = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const day = format({ month: 'long', day: 'numeric' })
    const date = format({ year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
    const duration = (ms: number) => {
      const total = Math.max(0, minutes(ms))
      return total >= 60 ? t('durationHours', { hours: Math.floor(total / 60), minutes: total % 60 }) : t('durationMinutes', { count: total })
    }
    return { t, clock, day, date, duration, transfers: (count: number) => count === 1 ? t('transferOne') : t('transfers', { count }) }
  }, [language])

  useLayoutEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dataset.theme = theme
    document.documentElement.dataset.motion = preferences.animations ? 'on' : 'off'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#19231f' : '#f3f6f2')
    document.title = `RailPilot · ${formatting.t('headline')}`
  }, [language, theme, preferences.animations, formatting])

  return <Context.Provider value={{
    preferences, change, storageError, language, theme, transferMinimum: preferences.transferMinutes * 60_000, ...formatting,
  }}>{children}</Context.Provider>
}

export function usePreferences() {
  const settings = useContext(Context)
  if (!settings) throw Error('PreferencesProvider is required')
  return settings
}
