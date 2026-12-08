import type { Station } from './domain.ts'
import { detectLanguage, languages, type Language } from './messages.ts'

export const transferOptions = [5, 8, 10, 15] as const
export const refreshOptions = [45, 60, 120] as const
const appearances = ['system', 'light', 'dark'] as const

export type Preferences = {
  language: Language | 'system'
  appearance: (typeof appearances)[number]
  transferMinutes: (typeof transferOptions)[number]
  refreshSeconds: (typeof refreshOptions)[number]
  defaultStation?: Station
  autoAdvance: boolean
  animations: boolean
  startupAnimation: boolean
}

export const preferencesKey = 'railpilot-preferences-v1'
export const defaultPreferences: Preferences = {
  language: 'system', appearance: 'system', transferMinutes: 5, refreshSeconds: 45,
  autoAdvance: true, animations: true, startupAnimation: false,
}

export function readPreferences(storage?: Pick<Storage, 'getItem'>): Preferences {
  try {
    const saved = JSON.parse((storage || localStorage).getItem(preferencesKey) || '{}') as Partial<Preferences>
    return {
      language: saved.language && saved.language !== 'system' && languages.includes(saved.language) ? saved.language : 'system',
      appearance: saved.appearance && appearances.includes(saved.appearance) ? saved.appearance : 'system',
      transferMinutes: saved.transferMinutes && transferOptions.includes(saved.transferMinutes) ? saved.transferMinutes : 5,
      refreshSeconds: saved.refreshSeconds && refreshOptions.includes(saved.refreshSeconds) ? saved.refreshSeconds : 45,
      defaultStation: typeof saved.defaultStation?.id === 'string' && typeof saved.defaultStation.name === 'string' ?
        saved.defaultStation : undefined,
      autoAdvance: saved.autoAdvance !== false, animations: saved.animations !== false,
      startupAnimation: saved.startupAnimation === true,
    }
  } catch { return defaultPreferences }
}

export function writePreferences(settings: Preferences, storage?: Pick<Storage, 'setItem'>) {
  try { (storage || localStorage).setItem(preferencesKey, JSON.stringify(settings)); return true } catch { return false }
}

export function selectedLanguage(settings: Preferences, device: readonly string[]) {
  return settings.language === 'system' ? detectLanguage(device) : settings.language
}
