import { useEffect, useRef, useState } from 'react'
import { CircleDot, MapPin, TrainFront, X } from 'lucide-react'
import type { Station } from './domain.ts'
import { transitous } from './transitous.ts'
import { usePreferences } from './PreferencesProvider.tsx'
import { messageFor, type MessageKey } from './messages.ts'

export type Field = { value: string; station?: Station }
export const empty: Field = { value: '' }
export const stationField = (station?: Station): Field => station ? { value: station.name, station } : empty

export function StationInput({ id, label, placeholder, field, onChange }: {
  id: string; label: string; placeholder: string; field: Field; onChange: (field: Field) => void
}) {
  const { t } = usePreferences()
  const [results, setResults] = useState<Station[]>([])
  const [active, setActive] = useState(false)
  const [composing, setComposing] = useState(false)
  const [cursor, setCursor] = useState(-1)
  const [status, setStatus] = useState<MessageKey>()
  const [error, setError] = useState<Error>()
  const input = useRef<HTMLInputElement>(null)
  const text = field.value.trim()
  const show = active && !composing && !field.station && text.length >= 2
  useEffect(() => {
    setResults([])
    setCursor(-1)
    if (!show) return
    let current = true
    setError(undefined)
    setStatus('searchStations')
    const timer = setTimeout(() => {
      transitous.stations(text).then(stations => {
        if (!current) return
        setResults(stations)
        setStatus(stations.length ? undefined : 'noStations')
      }).catch(e => { if (current) { setStatus(undefined); setError(e instanceof Error ? e : Error()) } })
    }, 350)
    return () => { current = false; clearTimeout(timer) }
  }, [text, show])

  function choose(station: Station) {
    onChange({ value: station.name, station })
    setActive(false)
  }

  return <div className="station">
    <label htmlFor={id}>{label}</label>
    <div className="input-shell">
      {id === 'origin' ? <CircleDot size={18} /> : <MapPin size={18} />}
      <input id={id} ref={input} value={field.value} placeholder={placeholder} autoComplete="off" autoCorrect="off" spellCheck={false}
        role="combobox" aria-expanded={show} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={show && cursor >= 0 ? `${id}-option-${cursor}` : undefined}
        onFocus={() => setActive(true)} onBlur={() => { setActive(false); setComposing(false) }}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
        onChange={e => { setActive(true); onChange({ value: e.target.value }) }}
        onKeyDown={e => {
          if (composing || e.nativeEvent.isComposing) return
          if (e.key === 'Escape') { setActive(false); return }
          if (!show || !results.length) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setCursor(i => Math.max(0, Math.min(results.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
          } else if (e.key === 'Enter' && cursor >= 0) { e.preventDefault(); choose(results[cursor]) }
        }} />
      {field.value && <button className="clear" type="button" aria-label={t('clearField', { field: label })} onMouseDown={e => e.preventDefault()}
        onClick={() => { onChange(empty); input.current?.focus() }}><X size={15} /></button>}
    </div>
    {show && <div className="suggestions" id={`${id}-list`} role="listbox" aria-label={t('stationOptions', { field: label })}>
      {(status || error) && <div className="feedback" role="status">{status ? t(status) : messageFor(t, error)}</div>}
      {results.map((s, i) => <button type="button" role="option" aria-selected={cursor === i} id={`${id}-option-${i}`}
        key={s.id} onMouseDown={e => e.preventDefault()} onClick={() => choose(s)}>
        <TrainFront size={17} /><span>{s.name}{s.area && <small>{s.area}</small>}</span>
      </button>)}
    </div>}
  </div>
}

