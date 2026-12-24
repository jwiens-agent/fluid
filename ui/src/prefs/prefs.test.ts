import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_LAYOUT } from '../model/connectors'
import { useFluidStore } from '../store'
import { THEME_STORAGE_KEY, useTheme } from '../theme/theme'
import {
  DEFAULT_PREFERENCES,
  LABEL_FONT_VAR,
  PREFS_STORAGE_KEY,
  RESULT_FONT_VAR,
  bindPrefsCss,
  isValidPref,
  readPreferences,
  resetPreferences,
  usePrefs,
} from './prefs'
import type { Preferences } from './prefs'

const D = DEFAULT_PREFERENCES

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
  window.localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

const stored = () => window.localStorage.getItem(PREFS_STORAGE_KEY)
const keys = (p: Preferences) => Object.keys(p).sort()

describe('defaults', () => {
  it('readPreferences(null) equals DEFAULT_PREFERENCES with the 44.1 values', () => {
    expect(readPreferences(null)).toEqual(D)
    expect(D).toEqual({
      resultTextPt: 10,
      showResults: true,
      cardValues: { massFlow: true, flow: true, temperature: true },
      showDuty: true, // L87 (V2.1.1-T15): R16.3 covers the duty line
      decimals: 'standard',
      labelTextPt: 8,
      showGrid: true,
      defaultLayout: DEFAULT_LAYOUT,
      nudgeStep: 5,
      confirmDeletes: false,
      confirmDeleteOver: 5,
      units: 'ip',
    })
  })
  it('returns fresh objects, not the shared defaults', () => {
    const a = readPreferences(null)
    a.cardValues.flow = false
    a.defaultLayout.switched = true
    expect(readPreferences(null)).toEqual(D)
    expect(D.cardValues.flow).toBe(true)
  })
})

describe('validation', () => {
  const bad: [keyof Preferences, unknown[]][] = [
    ['resultTextPt', [7, 17, 9.5, '10', null, true, NaN]],
    ['labelTextPt', [7, 17, 9.5, '10', null]],
    ['nudgeStep', [1, 11, 2.5, '5', null]],
    ['confirmDeleteOver', [1, 51, 5.5, '5', null]],
    ['showResults', ['true', 1, null]],
    ['showGrid', ['true', 0, null]],
    ['confirmDeletes', ['true', 1, null]],
    ['decimals', [4, -1, 1.5, '2', 'Standard', null]],
    ['units', ['SI', 'metric', 1, null]],
    ['defaultLayout', [null, 'left-right', [], {}, { sides: 'nope', switched: false }, { sides: 'top', switched: 'no' }]],
    ['cardValues', [null, 'x', 5, []]],
    ['showDuty', ['false', 0, null, {}]],
  ]
  for (const [key, values] of bad) {
    for (const v of values) {
      it(`${key}: ${JSON.stringify(v)} gives the default and keeps other fields`, () => {
        const p = readPreferences(JSON.stringify({ nudgeStep: 7, units: 'si', showGrid: false, [key]: v }))
        expect(p[key]).toEqual(D[key])
        if (key !== 'nudgeStep') expect(p.nudgeStep).toBe(7)
        if (key !== 'units') expect(p.units).toBe('si')
        if (key !== 'showGrid') expect(p.showGrid).toBe(false)
      })
    }
  }

  it('accepts valid values including the range ends', () => {
    const v = {
      resultTextPt: 16,
      labelTextPt: 8,
      nudgeStep: 2,
      confirmDeleteOver: 50,
      showResults: false,
      showGrid: false,
      confirmDeletes: true,
      decimals: 0,
      units: 'si',
      cardValues: { massFlow: false, flow: true, temperature: false },
      showDuty: false, // L87 (V2.1.1-T15): R16.3 covers the duty line
      defaultLayout: { sides: 'top-bottom', switched: true },
    }
    expect(readPreferences(JSON.stringify(v))).toEqual(v)
    for (const d of ['standard', 0, 1, 2, 3]) expect(readPreferences(JSON.stringify({ decimals: d })).decimals).toBe(d)
  })

  it('a cardValues with one bad sub-field keeps the other two', () => {
    const p = readPreferences(JSON.stringify({ cardValues: { massFlow: false, flow: 'x', temperature: false } }))
    expect(p.cardValues).toEqual({ massFlow: false, flow: true, temperature: false })
  })

  it('unparsable JSON, null, array, number, string give all defaults', () => {
    for (const raw of ['{oops', '', 'null', '[1,2]', '42', '"text"', 'true']) {
      expect(readPreferences(raw)).toEqual(D)
    }
  })

  it('ignores unknown keys, and the next write drops them', () => {
    const p = readPreferences(JSON.stringify({ extra: 1, nudgeStep: 3 }))
    expect(keys(p)).toEqual(keys(D))
    expect(p.nudgeStep).toBe(3)
    usePrefs.setState(p)
    usePrefs.getState().setPref('nudgeStep', 4)
    expect(stored()).not.toContain('extra')
  })

  it('isValidPref follows the same rules', () => {
    expect(isValidPref('resultTextPt', 8)).toBe(true)
    expect(isValidPref('resultTextPt', 7)).toBe(false)
    expect(isValidPref('decimals', 'standard')).toBe(true)
    expect(isValidPref('decimals', 4)).toBe(false)
    expect(isValidPref('cardValues', { massFlow: true, flow: true })).toBe(false)
    expect(isValidPref('defaultLayout', { sides: 'left', switched: false })).toBe(true)
    expect(isValidPref('units', 'si')).toBe(true)
  })
})

describe('persistence', () => {
  it('setPref writes the complete object in interface order and a fresh module reads it back', async () => {
    const s = usePrefs.getState()
    s.setPref('resultTextPt', 14)
    s.setPref('units', 'si')
    s.setPref('cardValues', { massFlow: false, flow: true, temperature: true })
    const raw = stored()!
    expect(Object.keys(JSON.parse(raw))).toEqual(Object.keys(D))
    expect(JSON.parse(raw).resultTextPt).toBe(14)

    vi.resetModules()
    const fresh = await import('./prefs')
    const f = fresh.usePrefs.getState()
    expect(f.resultTextPt).toBe(14)
    expect(f.units).toBe('si')
    expect(f.cardValues.massFlow).toBe(false)
    expect(f.nudgeStep).toBe(5)
  })

  it('a fresh module with a corrupt stored value loads defaults', async () => {
    window.localStorage.setItem(PREFS_STORAGE_KEY, '{nope')
    vi.resetModules()
    const fresh = await import('./prefs')
    expect(fresh.readPreferences(null)).toEqual(D)
    expect(fresh.usePrefs.getState().resultTextPt).toBe(10)
  })

  it('an invalid setPref changes neither state nor storage', () => {
    const s = usePrefs.getState()
    const set = vi.spyOn(Storage.prototype, 'setItem')
    s.setPref('resultTextPt', 99)
    s.setPref('units', 'x' as never)
    s.setPref('decimals', 7 as never)
    expect(usePrefs.getState().resultTextPt).toBe(10)
    expect(usePrefs.getState().units).toBe('ip')
    expect(set).not.toHaveBeenCalled()
    expect(stored()).toBeNull()
  })

  it('getItem throwing loads defaults', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.resetModules()
    const fresh = await import('./prefs')
    expect(fresh.usePrefs.getState().nudgeStep).toBe(5)
  })

  it('setItem throwing still updates the state', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => usePrefs.getState().setPref('nudgeStep', 8)).not.toThrow()
    expect(usePrefs.getState().nudgeStep).toBe(8)
  })
})

describe('showDuty (V2.1.1-T15)', () => {
  const reload = async () => {
    vi.resetModules()
    return (await import('./prefs')).usePrefs.getState()
  }

  it.each([false, true])('%s survives a reload', async (v) => {
    usePrefs.getState().setPref('showDuty', !v)
    usePrefs.getState().setPref('showDuty', v)
    expect((await reload()).showDuty).toBe(v)
  })

  it.each([
    ['without showDuty', {}],
    ['with an invalid showDuty', { showDuty: 'no' }],
  ])('an old saved object %s loads Duty on and keeps its other preferences', async (_, extra) => {
    const old: Partial<Preferences> = {
      ...D,
      resultTextPt: 14,
      showResults: false,
      cardValues: { massFlow: false, flow: true, temperature: false },
      units: 'si',
    }
    delete old.showDuty
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ ...old, ...extra }))
    expect(await reload()).toMatchObject({ ...old, showDuty: true })
  })

  it('resets to on', () => {
    usePrefs.getState().setPref('showDuty', false)
    resetPreferences()
    expect(usePrefs.getState().showDuty).toBe(true)
    expect(JSON.parse(stored()!).showDuty).toBe(true)
  })
})

describe('reset', () => {
  it('restores every default in state and storage and sets the theme to system', () => {
    const s = usePrefs.getState()
    s.setPref('resultTextPt', 15)
    s.setPref('units', 'si')
    s.setPref('showResults', false)
    s.setPref('defaultLayout', { sides: 'top', switched: true })
    s.setPref('cardValues', { massFlow: false, flow: false, temperature: false })
    useTheme.getState().setPreference('dark')
    resetPreferences()
    const st = usePrefs.getState()
    for (const k of Object.keys(D) as (keyof Preferences)[]) expect(st[k]).toEqual(D[k])
    expect(JSON.parse(stored()!)).toEqual(D)
    expect(useTheme.getState().preference).toBe('system')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system')
  })
})

describe('bindPrefsCss', () => {
  it('sets the variables, follows changes and stops after unsubscribe', () => {
    const el = document.createElement('div')
    const off = bindPrefsCss(el)
    expect(el.style.getPropertyValue(RESULT_FONT_VAR)).toBe('10pt')
    expect(el.style.getPropertyValue(LABEL_FONT_VAR)).toBe('8pt')
    usePrefs.getState().setPref('resultTextPt', 14)
    usePrefs.getState().setPref('labelTextPt', 12)
    expect(el.style.getPropertyValue(RESULT_FONT_VAR)).toBe('14pt')
    expect(el.style.getPropertyValue(LABEL_FONT_VAR)).toBe('12pt')
    off()
    usePrefs.getState().setPref('resultTextPt', 9)
    usePrefs.getState().setPref('labelTextPt', 9)
    expect(el.style.getPropertyValue(RESULT_FONT_VAR)).toBe('14pt')
    expect(el.style.getPropertyValue(LABEL_FONT_VAR)).toBe('12pt')
  })

  it('follows a reset', () => {
    const el = document.createElement('div')
    const off = bindPrefsCss(el)
    usePrefs.getState().setPref('resultTextPt', 16)
    resetPreferences()
    expect(el.style.getPropertyValue(RESULT_FONT_VAR)).toBe('10pt')
    off()
  })
})

describe('isolation', () => {
  it('preference changes leave the drawing, history and drawing storage alone', () => {
    const before = useFluidStore.getState()
    const { doc, revision, history } = before
    const s = usePrefs.getState()
    s.setPref('resultTextPt', 12)
    s.setPref('showResults', false)
    s.setPref('units', 'si')
    s.setPref('defaultLayout', { sides: 'bottom', switched: true })
    s.setPref('nudgeStep', 9)
    resetPreferences()
    const after = useFluidStore.getState()
    expect(after.doc).toBe(doc)
    expect(after.revision).toBe(revision)
    expect(after.history).toBe(history)
    expect(window.localStorage.getItem('fluid.drawing.v2')).toBeNull()
  })
})
