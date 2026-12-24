/**
 * Preferences store (docs/PLAN.md section 44, SPEC R15). One zustand store
 * holding every preference except the theme (which stays in theme/theme.ts),
 * persisted as one JSON object under `fluid.preferences.v1`. Each field is
 * validated on its own; an invalid or missing field takes its default.
 * Nothing here touches the drawing store, the history or drawing storage.
 */
import { create } from 'zustand'
import type { UseBoundStore, StoreApi } from 'zustand'
import { CONNECTOR_SIDES, DEFAULT_LAYOUT } from '../model/connectors'
import type { Layout } from '../model/connectors'
import { useTheme } from '../theme/theme'

export const PREFS_STORAGE_KEY = 'fluid.preferences.v1'
export const RESULT_FONT_VAR = '--result-font'
export const LABEL_FONT_VAR = '--label-font'

export interface CardValues {
  massFlow: boolean
  flow: boolean
  temperature: boolean
}

export interface Preferences {
  resultTextPt: number
  showResults: boolean
  cardValues: CardValues
  /** The "Duty: ..." line on the canvas cards (R16.3, R31.4). Not in `cardValues`: pipe labels never show it. */
  showDuty: boolean
  decimals: 'standard' | 0 | 1 | 2 | 3
  labelTextPt: number
  showGrid: boolean
  defaultLayout: Layout
  nudgeStep: number
  confirmDeletes: boolean
  confirmDeleteOver: number
  units: 'ip' | 'si'
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = Object.freeze({
  resultTextPt: 10,
  showResults: true,
  cardValues: Object.freeze({ massFlow: true, flow: true, temperature: true }),
  showDuty: true,
  decimals: 'standard',
  labelTextPt: 8,
  showGrid: true,
  defaultLayout: Object.freeze({ ...DEFAULT_LAYOUT }),
  nudgeStep: 5,
  confirmDeletes: false,
  confirmDeleteOver: 5,
  units: 'ip',
} as Preferences)

export const PREF_RANGES = {
  resultTextPt: [8, 16],
  labelTextPt: [8, 16],
  nudgeStep: [2, 10],
  confirmDeleteOver: [2, 50],
} as const satisfies Record<string, readonly [number, number]>

const KEYS = Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function inRange(v: unknown, [lo, hi]: readonly [number, number]): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
}

/** True when `value` is valid for `key` (the same rules as readPreferences). */
export function isValidPref<K extends keyof Preferences>(
  key: K,
  value: unknown,
): value is Preferences[K] {
  switch (key) {
    case 'resultTextPt':
    case 'labelTextPt':
    case 'nudgeStep':
    case 'confirmDeleteOver':
      return inRange(value, PREF_RANGES[key as keyof typeof PREF_RANGES])
    case 'showResults':
    case 'showDuty':
    case 'showGrid':
    case 'confirmDeletes':
      return typeof value === 'boolean'
    case 'cardValues':
      return (
        isRecord(value) &&
        typeof value.massFlow === 'boolean' &&
        typeof value.flow === 'boolean' &&
        typeof value.temperature === 'boolean'
      )
    case 'decimals':
      return value === 'standard' || value === 0 || value === 1 || value === 2 || value === 3
    case 'defaultLayout':
      return (
        isRecord(value) &&
        typeof value.sides === 'string' &&
        (CONNECTOR_SIDES as readonly string[]).includes(value.sides) &&
        typeof value.switched === 'boolean'
      )
    case 'units':
      return value === 'ip' || value === 'si'
    default:
      return false
  }
}

function defaults(): Preferences {
  const d = DEFAULT_PREFERENCES
  return { ...d, cardValues: { ...d.cardValues }, defaultLayout: { ...d.defaultLayout } }
}

/** Pure: parse a stored string (or null) into complete preferences, field by field. */
export function readPreferences(raw: string | null): Preferences {
  const out = defaults()
  if (raw === null) return out
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return out
  }
  if (!isRecord(parsed)) return out
  const o = out as unknown as Record<string, unknown>
  for (const key of KEYS) {
    if (key === 'cardValues') {
      const cv = parsed.cardValues
      if (isRecord(cv)) {
        for (const sub of ['massFlow', 'flow', 'temperature'] as const) {
          if (typeof cv[sub] === 'boolean') out.cardValues[sub] = cv[sub]
        }
      }
    } else if (key === 'defaultLayout') {
      if (isValidPref(key, parsed[key])) {
        const l = parsed[key] as Layout
        out.defaultLayout = { sides: l.sides, switched: l.switched }
      }
    } else if (isValidPref(key, parsed[key])) {
      o[key] = parsed[key]
    }
  }
  return out
}

function readStored(): string | null {
  try {
    return window.localStorage.getItem(PREFS_STORAGE_KEY)
  } catch {
    return null
  }
}

function persist(p: Preferences): void {
  const ordered: Record<string, unknown> = {}
  for (const k of KEYS) ordered[k] = p[k]
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(ordered))
  } catch {
    /* storage unavailable: the change still applies for this session */
  }
}

function snapshot(s: Preferences): Preferences {
  const out = {} as Record<string, unknown>
  for (const k of KEYS) out[k] = s[k]
  return out as unknown as Preferences
}

export interface PrefsState extends Preferences {
  /** Sets one preference. An invalid value is ignored (no state change, no write). */
  setPref<K extends keyof Preferences>(key: K, value: Preferences[K]): void
}

export const usePrefs: UseBoundStore<StoreApi<PrefsState>> = create<PrefsState>((set, get) => ({
  ...readPreferences(readStored()),
  setPref: (key, value) => {
    if (!isValidPref(key, value)) return
    set({ [key]: value } as Partial<PrefsState>)
    persist(snapshot(get()))
  },
}))

/** Every preference back to its default (one write), and the theme back to 'system'. */
export function resetPreferences(): void {
  const d = defaults()
  usePrefs.setState(d)
  persist(d)
  useTheme.getState().setPreference('system')
}

/** Writes --result-font and --label-font on `el` now and on every change. Returns the unsubscribe. */
export function bindPrefsCss(el: HTMLElement): () => void {
  const write = (s: Preferences) => {
    el.style.setProperty(RESULT_FONT_VAR, `${s.resultTextPt}pt`)
    el.style.setProperty(LABEL_FONT_VAR, `${s.labelTextPt}pt`)
  }
  write(usePrefs.getState())
  return usePrefs.subscribe((s, prev) => {
    if (s.resultTextPt !== prev.resultTextPt || s.labelTextPt !== prev.labelTextPt) write(s)
  })
}
