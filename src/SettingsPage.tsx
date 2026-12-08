import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Database, Download, Info, SlidersHorizontal, TrainFront, Trash2, Upload } from 'lucide-react'
import packageInfo from '../package.json' with { type: 'json' }
import { usePreferences } from './PreferencesProvider.tsx'
import { refreshOptions, transferOptions, type Preferences } from './preferences.ts'
import { stationField, StationInput } from './StationInput.tsx'
import { languageNames, languages, type MessageKey } from './messages.ts'
import { exportLocalBackup } from './localBackup.ts'

function Section({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="settings-group panel">
    <h2>{icon}{title}</h2>
    <div>{children}</div>
  </section>
}

function Toggle({ id, label, help, checked, onChange }: {
  id: string; label: MessageKey; help?: MessageKey; checked: boolean; onChange: (checked: boolean) => void
}) {
  const { t } = usePreferences()
  return <label className="setting-row toggle-row" htmlFor={id}>
    <span><strong>{t(label)}</strong>{help && <small id={`${id}-hint`}>{t(help)}</small>}</span>
    <input id={id} type="checkbox" role="switch" checked={checked} aria-describedby={help ? `${id}-hint` : undefined}
      onChange={e => onChange(e.target.checked)} />
  </label>
}

export function SettingsPage({ clearHistory, clearTrips, importBackup }: {
  clearHistory: () => void; clearTrips: () => void; importBackup: (file: File) => void
}) {
  const { t, preferences, change, storageError } = usePreferences()
  const [station, setStation] = useState(() => stationField(preferences.defaultStation))
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => setStation(stationField(preferences.defaultStation)), [preferences.defaultStation])

  function download() {
    const url = URL.createObjectURL(new Blob([exportLocalBackup(localStorage)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'RailPilot-backup.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return <div className="screen settings-screen">
    <div className="screen-title"><h1>{t('settings')}</h1></div>
    {storageError && <p className="error" role="alert">{t('storageError')}</p>}
    <Section title={t('preferences')} icon={<SlidersHorizontal size={19} />}>
      <label className="setting-row" htmlFor="app-language"><span><strong>{t('language')}</strong></span>
        <select id="app-language" value={preferences.language} onChange={e => change({ language: e.target.value as Preferences['language'] })}>
          <option value="system">{t('system')}</option>
          {languages.map(key => <option value={key} lang={key} key={key}>{languageNames[key]}</option>)}
        </select>
      </label>
      <label className="setting-row" htmlFor="app-theme"><span><strong>{t('appearance')}</strong></span>
        <select id="app-theme" value={preferences.appearance} onChange={e => change({ appearance: e.target.value as Preferences['appearance'] })}>
          {(['system', 'light', 'dark'] as const).map(key => <option key={key} value={key}>{t(key)}</option>)}
        </select>
      </label>
      <Toggle id="animations" label="interfaceMotion" checked={preferences.animations} onChange={animations => change({ animations })} />
      <Toggle id="startup-animation" label="startupMotion" help="reservedHelp" checked={preferences.startupAnimation}
        onChange={startupAnimation => change({ startupAnimation })} />
    </Section>
    <Section title={t('tripSettings')} icon={<TrainFront size={19} />}>
      <label className="setting-row" htmlFor="transfer-time"><span><strong>{t('minTransfer')}</strong><small id="transfer-hint">{t('minTransferHelp')}</small></span>
        <select id="transfer-time" value={preferences.transferMinutes} aria-describedby="transfer-hint"
          onChange={e => change({ transferMinutes: Number(e.target.value) as Preferences['transferMinutes'] })}>
          {transferOptions.map(count => <option key={count} value={count}>{t('durationMinutes', { count })}</option>)}
        </select>
      </label>
      <div className="station-setting">
        <StationInput id="default-station" label={t('defaultStation')} placeholder={t('stationExample', { station: 'Berlin Hbf' })}
          field={station} onChange={field => {
            setStation(field)
            if (field.station || !field.value) change({ defaultStation: field.station })
          }} />
        <small>{t('defaultStationHelp')}</small>
      </div>
      <Toggle id="auto-advance" label="autoAdvance" help="autoAdvanceHelp" checked={preferences.autoAdvance} onChange={autoAdvance => change({ autoAdvance })} />
      <label className="setting-row" htmlFor="refresh-rate"><span><strong>{t('refreshRate')}</strong><small id="refresh-hint">{t('refreshHelp')}</small></span>
        <select id="refresh-rate" value={preferences.refreshSeconds} aria-describedby="refresh-hint"
          onChange={e => change({ refreshSeconds: Number(e.target.value) as Preferences['refreshSeconds'] })}>
          {refreshOptions.map(count => <option key={count} value={count}>{t('seconds', { count })}</option>)}
        </select>
      </label>
    </Section>
    <Section title={t('storedData')} icon={<Database size={19} />}>
      <div className="settings-actions">
        <button type="button" className="secondary-button" onClick={download}><Download size={16} />{t('exportBackup')}</button>
        <button type="button" className="secondary-button" onClick={() => fileInput.current?.click()}><Upload size={16} />{t('importBackup')}</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={event => {
          const file = event.currentTarget.files?.[0]
          if (file) importBackup(file)
          event.currentTarget.value = ''
        }} />
        <button type="button" className="secondary-button danger-text" onClick={clearHistory}><Trash2 size={16} />{t('clearHistory')}</button>
        <button type="button" className="secondary-button danger-text" onClick={clearTrips}><Trash2 size={16} />{t('clearTrips')}</button>
      </div>
    </Section>
    <Section title={t('about')} icon={<Info size={19} />}>
      <div className="settings-about">
        <strong>RailPilot · {t('version', { version: packageInfo.version })}</strong>
        <p>{t('limits')}</p>
        <p>{t('foregroundOnly')}</p>
        <ul>
          <li><a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">{t('dataSource')}</a></li>
          <li><a href="https://transitous.org/api/" target="_blank" rel="noreferrer">{t('apiPolicy')}</a></li>
          <li><a href="https://www.deutschlandtarifverbund.de/tarifbedingungen/" target="_blank" rel="noreferrer">{t('tariffRules')}</a></li>
          <li><a href="https://www.geonames.org/export/" target="_blank" rel="noreferrer">{t('cityNames')}</a></li>
          <li><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></li>
          {import.meta.env.VITE_RAILPILOT_CONTACT_URL && <li><a href={import.meta.env.VITE_RAILPILOT_CONTACT_URL}
            target="_blank" rel="noreferrer">{t('contact')}</a></li>}
        </ul>
      </div>
    </Section>
  </div>
}
