import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { usePreferences } from './PreferencesProvider.tsx'

export function BottomSheet({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = usePreferences()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = old }
  }, [])
  return <dialog aria-labelledby="sheet-title" className="bottom-sheet" ref={ref}
    onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <section className="sheet-content">
      <header className="sheet-header"><h2 id="sheet-title">{title}</h2>
        <button className="icon-btn" type="button" aria-label={t('closeSheet')} onClick={onClose}><X size={20} /></button></header>
      {children}
    </section>
  </dialog>
}
