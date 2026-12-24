/**
 * The Preferences dialog (PLAN 45, SPEC R15). Every control writes its
 * preference at once; there is no draft state. Rendered into document.body.
 */
import { useEffect, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ThemeSwitch } from '../theme/ThemeSwitch'
import { LayoutPicker } from './LayoutPicker'
import { PREF_RANGES, resetPreferences, usePrefs } from './prefs'
import type { Preferences } from './prefs'
import './prefs.css'

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function range([lo, hi]: readonly [number, number]): number[] {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
}

function NumberSelect<K extends 'resultTextPt' | 'labelTextPt' | 'nudgeStep' | 'confirmDeleteOver'>(props: {
  label: string
  pref: K
  format: (n: number) => string
  disabled?: boolean
}) {
  const value = usePrefs((s) => s[props.pref]) as number
  const setPref = usePrefs((s) => s.setPref)
  return (
    <label className="prefs-row">
      <span>{props.label}</span>
      <select
        value={value}
        disabled={props.disabled}
        onChange={(e) => setPref(props.pref, Number(e.target.value) as Preferences[K])}
      >
        {range(PREF_RANGES[props.pref]).map((n) => (
          <option key={n} value={n}>
            {props.format(n)}
          </option>
        ))}
      </select>
    </label>
  )
}

function Check({
  label,
  pref,
}: {
  label: string
  pref: 'showResults' | 'showDuty' | 'showGrid' | 'confirmDeletes'
}) {
  const value = usePrefs((s) => s[pref])
  const setPref = usePrefs((s) => s.setPref)
  return (
    <label className="prefs-row">
      <input type="checkbox" checked={value} onChange={(e) => setPref(pref, e.target.checked)} />
      {label}
    </label>
  )
}

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="prefs-group">
      <legend>{legend}</legend>
      {children}
    </fieldset>
  )
}

export function PreferencesDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const cardValues = usePrefs((s) => s.cardValues)
  const decimals = usePrefs((s) => s.decimals)
  const defaultLayout = usePrefs((s) => s.defaultLayout)
  const confirmDeletes = usePrefs((s) => s.confirmDeletes)
  const units = usePrefs((s) => s.units)
  const setPref = usePrefs((s) => s.setPref)

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
  }, [])

  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      onClose()
      return
    }
    if (ev.key !== 'Tab') return
    const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const i = items.indexOf(document.activeElement as HTMLElement)
    if (ev.shiftKey && i <= 0) {
      ev.preventDefault()
      last.focus()
    } else if (!ev.shiftKey && (i === -1 || i === items.length - 1)) {
      ev.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="prefs-backdrop"
      data-testid="prefs-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className="prefs-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="prefs-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id="prefs-title">Preferences</h2>
        <Group legend="Display">
          <NumberSelect label="Result text size" pref="resultTextPt" format={(n) => `${n} pt`} />
          <Check label="Show results" pref="showResults" />
          <div role="group" aria-label="Values on result cards" className="prefs-subgroup">
            <span className="prefs-sublabel">Values on result cards</span>
            {(
              [
                ['massFlow', 'Mass flow'],
                ['flow', 'Flow'],
                ['temperature', 'Temperature'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="prefs-row">
                <input
                  type="checkbox"
                  checked={cardValues[k]}
                  onChange={(e) => setPref('cardValues', { ...cardValues, [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
            <Check label="Duty" pref="showDuty" />
          </div>
          <label className="prefs-row">
            <span>Decimal places</span>
            <select
              value={String(decimals)}
              onChange={(e) => {
                const v = e.target.value
                setPref('decimals', v === 'standard' ? 'standard' : (Number(v) as 0 | 1 | 2 | 3))
              }}
            >
              <option value="standard">Standard</option>
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <NumberSelect label="Component label size" pref="labelTextPt" format={(n) => `${n} pt`} />
          <div className="prefs-row prefs-theme">
            <span>Theme</span>
            <ThemeSwitch />
          </div>
          <Check label="Show grid" pref="showGrid" />
        </Group>
        <Group legend="Editing">
          <div role="group" aria-label="Default connector layout" className="prefs-subgroup">
            <span className="prefs-sublabel">Default connector layout</span>
            <LayoutPicker value={defaultLayout} onChange={(l) => setPref('defaultLayout', l)} />
          </div>
          <NumberSelect label="Shift+arrow step" pref="nudgeStep" format={(n) => `${n} grid steps`} />
          <Check label="Confirm large deletes" pref="confirmDeletes" />
          <NumberSelect
            label="Ask when deleting more than"
            pref="confirmDeleteOver"
            format={(n) => `${n} objects`}
            disabled={!confirmDeletes}
          />
        </Group>
        <Group legend="Units">
          <div role="radiogroup" aria-label="Unit system" className="prefs-subgroup">
            {(
              [
                ['ip', 'IP (F, BTU/hr, lb/hr, GPM)'],
                ['si', 'SI (°C, kW, kg/s, L/s)'],
              ] as const
            ).map(([id, label]) => (
              <label key={id} className="prefs-row">
                <input
                  type="radio"
                  name="prefs-units"
                  checked={units === id}
                  onChange={() => setPref('units', id)}
                />
                {label}
              </label>
            ))}
          </div>
        </Group>
        <div className="prefs-actions">
          <button type="button" onClick={() => resetPreferences()}>
            Reset to defaults
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
