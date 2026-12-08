import { useEffect, useState } from 'react'

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine)
    window.addEventListener('online', sync)
    window.addEventListener('offline', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [])
  return online
}

export function usePwaUpdate() {
  const [waiting, setWaiting] = useState<ServiceWorker>()
  useEffect(() => {
    if (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return
    const workers = navigator.serviceWorker
    let registration: ServiceWorkerRegistration | undefined
    let previous = workers.controller
    let installing: ServiceWorker | null | undefined
    let disposed = false
    let lastCheck = 0
    const check = () => {
      if (!registration || document.hidden || !navigator.onLine || Date.now() - lastCheck < 60_000) return
      lastCheck = Date.now()
      void registration.update().catch(() => {})
    }
    const inspect = () => setWaiting(previous && registration?.waiting ? registration.waiting : undefined)
    const updateFound = () => {
      installing?.removeEventListener('statechange', inspect)
      installing = registration?.installing
      installing?.addEventListener('statechange', inspect)
    }
    const activate = () => {
      // The first install claims this page. Only a later activation changes its version.
      if (previous && workers.controller && previous !== workers.controller) window.location.reload()
      previous = workers.controller
    }
    workers.addEventListener('controllerchange', activate)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    const interval = window.setInterval(check, 5 * 60_000)
    void workers.register('/sw.js', { updateViaCache: 'none' }).then(result => {
      if (disposed) return
      registration = result
      registration.addEventListener('updatefound', updateFound)
      updateFound()
      inspect()
      check()
    }).catch(error => console.warn('RailPilot service worker:', error))
    return () => {
      disposed = true
      window.clearInterval(interval)
      installing?.removeEventListener('statechange', inspect)
      registration?.removeEventListener('updatefound', updateFound)
      workers.removeEventListener('controllerchange', activate)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [])
  return waiting ? () => waiting.postMessage('RAILPILOT_APPLY_UPDATE') : undefined
}
