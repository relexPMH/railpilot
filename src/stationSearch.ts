import cityNames from './german-cities.json' with { type: 'json' }
import { MODES, type Station } from './domain.ts'

export type GeocodeHit = {
  id: string; type: string; name: string; country: string; modes?: string[]
  areas?: { name: string; default?: boolean }[]
}

const fold = (text: string) => text.toLowerCase().replace(/ß/g, 'ss').normalize('NFD')
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const forms = (text: string) => new Set([fold(text), fold(text.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'))])
const central = /(?:^| )(?:hbf|hauptbahnhof)(?: |$)/
const mainSuffix = /^(?:hbf|hauptbahnhof|central(?: (?:railway|train))? station|main(?: (?:railway|train))? station|中央火车站|中央火車站|中央车站|中央車站|火车总站|火車總站)$/
const chineseMain = /(中央火[车車]站|中央[车車]站|火车总站|火車總站)$/

const cities = (cityNames as [string, number, number, string[]][]).map(([name, lat, lon, aliases]) => ({
  name, lat, lon, keys: new Set([name, ...aliases].flatMap(alias => [...forms(alias)])),
}))
type City = (typeof cities)[number]
const exact = new Map<string, City>()
for (const city of cities) {
  for (const key of city.keys) if (!exact.has(key)) exact.set(key, city)
}

// Restricted Damerau–Levenshtein also treats an adjacent transposition as one typo.
function distance(a: string, b: string) {
  const rows = [Array.from({ length: b.length + 1 }, (_, i) => i)]
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = Number(a[i - 1] !== b[j - 1])
      row[j] = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1, rows[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1)
      }
    }
    rows.push(row)
  }
  return rows[a.length][b.length]
}

function resolve(text: string): { city?: City; suffix: string; approximate?: 'prefix' | 'typo' } {
  const spaced = text.trim().replace(chineseMain, ' $1')
  const tokens = [...spaced.matchAll(/[\p{L}\p{N}]+/gu)]
  const key = fold(spaced)
  for (let n = tokens.length; n > 0; n--) {
    const token = tokens[n - 1]
    const split = token.index + token[0].length
    const city = exact.get(fold(spaced.slice(0, split)))
    if (city) return { city, suffix: spaced.slice(split).replace(/^[\s),]+/, '') }
  }
  if (key.length >= 2 && !key.includes(' ')) {
    const prefix = cities.find(city => [...city.keys].some(alias => alias.startsWith(key)))
    if (prefix) return { city: prefix, suffix: '', approximate: 'prefix' }
  }
  if (/^[a-z]{5,}$/.test(key)) {
    let best: City | undefined
    let closest = key.length >= 8 ? 3 : 2
    for (const city of cities) {
      for (const alias of city.keys) {
        if (!/^[a-z]+$/.test(alias) || Math.abs(alias.length - key.length) >= closest) continue
        const edits = distance(key, alias)
        if (edits < closest) { closest = edits; best = city }
      }
    }
    if (best) return { city: best, suffix: '', approximate: 'typo' }
  }
  return { suffix: '' }
}

function localScore(hit: GeocodeHit, city: City) {
  const names = [hit.name, fold(hit.name).replace(/^s(?: u)? /, '')]
  if (hit.areas?.some(a => city.keys.has(fold(a.name)))) return 2
  for (const name of names) {
    const value = fold(name)
    if ([...city.keys].some(key => value === key || value.startsWith(`${key} `))) return 1
  }
  return 0
}

function textScore(name: string, phrase: string) {
  const words = fold(name).split(' ')
  const tokens = fold(phrase).split(' ').filter(Boolean)
  return tokens.reduce((score, token) => score + (words.includes(token) ? 4 :
    words.some(word => word.startsWith(token)) ? 3 :
    token.length >= 5 && words.some(word => Math.abs(word.length - token.length) <= 1 && distance(token, word) <= 1) ? 2 : 0), 0)
}

function rank(hits: GeocodeHit[], text: string, city?: City, suffix = ''): Station[] {
  const mainRequested = !suffix || mainSuffix.test(fold(suffix))
  const regional = hits.filter(hit => hit.id && hit.type === 'STOP' && hit.country === 'DE' &&
    hit.modes?.some(mode => MODES.includes(mode)) && !/(?:^| )(?:zob|busbahnhof|bus station)(?: |$)/.test(fold(hit.name)))
  const scored = regional.map(hit => ({
    hit, local: city ? localScore(hit, city) : 0,
    text: textScore(hit.name, city ? suffix : text),
    main: mainRequested && central.test(fold(hit.name)),
  }))
  const relevance = scored.some(s => s.local === 2) ? 2 : 1
  const relevant = city ? scored.filter(s => s.local >= relevance) : scored
  const seen = new Set<string>()
  return relevant.sort((a, b) => Number(b.main) - Number(a.main) || b.text - a.text || b.local - a.local)
    .flatMap(({ hit }) => {
      const area = hit.areas?.find(a => a.default)?.name
      const key = `${fold(hit.name).replace(/\bhauptbahnhof\b/g, 'hbf')}:${fold(area || '')}`
      if (seen.has(key)) return []
      seen.add(key)
      return [{ id: hit.id, name: hit.name, area }]
    })
}

type Geocode = (text: string, onlyRail: boolean) => Promise<GeocodeHit[]>
type Nearby = (lat: number, lon: number) => Promise<Station[]>

export async function searchStations(text: string, geocode: Geocode, nearby: Nearby): Promise<Station[]> {
  const input = text.normalize('NFC').trim().replace(/\s+/g, ' ')
  if (!fold(input)) return []
  const { city, suffix, approximate } = resolve(input)
  const mainRequested = Boolean(suffix && mainSuffix.test(fold(suffix)))
  const query = city ? [city.name, mainRequested ? 'Hbf' : suffix].filter(Boolean).join(' ') : input
  const fetchHits = (phrase: string, onlyRail = true) => geocode(phrase.toLowerCase(), onlyRail)
  let hits = await fetchHits(query)
  let matches = rank(hits, input, city, suffix)

  // Keep the underlying station lookup for uncommon places and station names that resemble a city typo.
  if (approximate === 'typo') {
    const raw = await fetchHits(input).catch(() => [])
    const literal = rank(raw, input).filter(s => fold(s.name).includes(fold(input)))
    if (literal.length) return [...literal, ...matches.filter(s => !literal.some(l => l.id === s.id))].slice(0, 7)
  }

  if (city && !suffix && !matches.some(s => central.test(fold(s.name)))) {
    const hbf = await fetchHits(`${city.name} Hbf`).catch(() => [])
    hits = [...hits, ...hbf]
    matches = rank(hits, input, city)
  }
  if (!matches.length) {
    const broader = await fetchHits(query, false)
    matches = rank([...hits, ...broader], input, city, suffix)
  }
  const suburbSearch = suffix && !mainRequested
  const suffixMatches = (name: string) => textScore(name, suffix) >= 3 * fold(suffix).split(' ').filter(Boolean).length
  if (city && ((!suffix && matches.length < 3) || (suburbSearch && !matches.some(s => suffixMatches(s.name))))) {
    const stations = await nearby(city.lat, city.lon).catch(() => [])
    const hasCentral = matches.some(s => central.test(fold(s.name)))
    const names = new Set(matches.map(s => fold(s.name)))
    const extras = stations.filter(s => !names.has(fold(s.name)) && !matches.some(m => m.id === s.id) &&
      (suburbSearch ? suffixMatches(s.name) : !(hasCentral && central.test(fold(s.name)))))
    matches = suburbSearch ? [...extras, ...matches] : [...matches, ...extras]
  }
  return matches.slice(0, 7)
}
