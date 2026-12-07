/** The toolbar gear and the Ctrl/Cmd+, shortcut (PLAN 45.1-45.3). Owns the dialog's open state. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { PreferencesDialog } from './PreferencesDialog'
import './prefs.css'

export function PrefsButton() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey) return
      if (ev.key !== ',' && ev.code !== 'Comma') return
      ev.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    ref.current?.focus()
  }, [])

  return (
    <>
      <button
        ref={ref}
        type="button"
        className="prefs-button"
        aria-label="Preferences"
        title="Preferences (Ctrl+,)"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">⚙</span>
      </button>
      {open && <PreferencesDialog onClose={close} />}
    </>
  )
}
