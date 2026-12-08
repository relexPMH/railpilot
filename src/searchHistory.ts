import type { Station } from './domain.ts'

export type SearchEntry = { origin: Station; destination: Station; departure: number; key: string }
export const historyKey = 'railpilot-search-history-v1'
const searchKey = (entry: Omit<SearchEntry, 'key'>) => JSON.stringify([entry.origin.id, entry.destination.id, entry.departure])

export function readHistory(storage?: Pick<Storage, 'getItem'>): SearchEntry[] {
  try {
    const items: unknown = JSON.parse((storage || localStorage).getItem(historyKey) || '[]')
    return Array.isArray(items) ? items.filter(v => typeof v?.origin?.id === 'string' &&
      typeof v?.destination?.id === 'string' && Number.isFinite(v?.departure) && typeof v?.key === 'string').slice(0, 12) : []
  } catch { return [] }
}

export function addHistory(items: SearchEntry[], entry: Omit<SearchEntry, 'key'>) {
  const key = searchKey(entry)
  return [{ ...entry, key }, ...items.filter(item => item.key !== key)].slice(0, 12)
}

export function writeHistory(items: SearchEntry[], storage?: Pick<Storage, 'setItem'>) {
  try { (storage || localStorage).setItem(historyKey, JSON.stringify(items)); return true } catch { return false }
}
