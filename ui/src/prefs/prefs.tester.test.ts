import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const KEY = 'fluid.preferences.v1'
const DEFAULTS = {
  resultTextPt: 10,
  showResults: true,
  cardValues: { massFlow: true, flow: true, temperature: true },
  showDuty: true, // L87 (V2.1.1-T15): R16.3 covers the duty line
  decimals: 'standard',
  labelTextPt: 8,
  showGrid: true,
  defaultLayout: { sides: 'left-right', switched: false },
  nudgeStep: 5,
  confirmDeletes: false,
  confirmDeleteOver: 5,
  units: 'ip',
}

async function load() {
  vi.resetModules()
  return import('./prefs')
}
function plain(s: Record<string, unknown>) {
  const o: Record<string, unknown> = {}
  for (const k of Object.keys(DEFAULTS)) o[k] = s[k]
  return o
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

describe('tester: defaults (crit 1)', () => {
  it('fresh load with empty storage gives the defaults', async () => {
    const m = await load()
    expect(plain(m.usePrefs.getState() as never)).toEqual(DEFAULTS)
    expect(m.readPreferences(null)).toEqual(DEFAULTS)
  })
})

describe('tester: persistence across reload (crit 3)', () => {
  it('a set value survives a fresh module load', async () => {
    const m = await load()
    m.usePrefs.getState().setPref('resultTextPt', 14)
    m.usePrefs.getState().setPref('units', 'si')
    m.usePrefs.getState().setPref('cardValues', { massFlow: false, flow: true, temperature: true })
    const raw = window.localStorage.getItem(KEY)!
    expect(Object.keys(JSON.parse(raw))).toEqual(Object.keys(DEFAULTS))
    const m2 = await load()
    const s = m2.usePrefs.getState()
    expect(s.resultTextPt).toBe(14)
    expect(s.units).toBe('si')
    expect(s.cardValues).toEqual({ massFlow: false, flow: true, temperature: true })
    expect(s.labelTextPt).toBe(8)
  })
  it('a stored value written by hand is read at load', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...DEFAULTS, nudgeStep: 9, decimals: 0 }))
    const m = await load()
    expect(m.usePrefs.getState().nudgeStep).toBe(9)
    expect(m.usePrefs.getState().decimals).toBe(0)
  })
  it('an invalid setPref changes nothing and does not write', async () => {
    const m = await load()
    const spy = vi.spyOn(Storage.prototype, 'setItem')
    m.usePrefs.getState().setPref('resultTextPt', 99)
    m.usePrefs.getState().setPref('units', 'x' as never)
    expect(m.usePrefs.getState().resultTextPt).toBe(10)
    expect(spy).not.toHaveBeenCalled()
  })
  it('storage that throws does not break reads or writes', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const m = await load()
    expect(m.usePrefs.getState().resultTextPt).toBe(10)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    expect(() => m.usePrefs.getState().setPref('resultTextPt', 12)).not.toThrow()
    expect(m.usePrefs.getState().resultTextPt).toBe(12)
  })
})

describe('tester: corrupt, partial, out-of-range (crit 2)', () => {
  it.each(['{oops', 'null', '[1,2]', '42', '"text"', ''])('raw %j gives all defaults', async (raw) => {
    window.localStorage.setItem(KEY, raw)
    const m = await load()
    expect(plain(m.usePrefs.getState() as never)).toEqual(DEFAULTS)
  })
  it('partial object keeps valid fields, defaults the rest', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ resultTextPt: 12, units: 'si' }))
    const m = await load()
    expect(plain(m.usePrefs.getState() as never)).toEqual({ ...DEFAULTS, resultTextPt: 12, units: 'si' })
  })
  it.each([
    ['resultTextPt', 7], ['resultTextPt', 17], ['resultTextPt', 9.5], ['resultTextPt', '10'],
    ['labelTextPt', 7], ['labelTextPt', 17], ['labelTextPt', null],
    ['nudgeStep', 1], ['nudgeStep', 11], ['nudgeStep', 2.5],
    ['confirmDeleteOver', 1], ['confirmDeleteOver', 51], ['confirmDeleteOver', 'x'],
    ['showResults', 'true'], ['showGrid', 1], ['confirmDeletes', null],
    ['decimals', 4], ['decimals', '2'], ['decimals', -1],
    ['units', 'metric'], ['units', 1],
    ['defaultLayout', { sides: 'diag', switched: false }],
    ['defaultLayout', { sides: 'top', switched: 'no' }],
    ['defaultLayout', 'top'],
  ])('invalid %s=%j falls back to default, other fields kept', async (key, bad) => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...DEFAULTS, nudgeStep: 3, units: 'si', [key as string]: bad }))
    const m = await load()
    const s = plain(m.usePrefs.getState() as never)
    const want: Record<string, unknown> = { ...DEFAULTS, nudgeStep: 3, units: 'si' }
    want[key as string] = (DEFAULTS as Record<string, unknown>)[key as string]
    expect(s).toEqual(want)
  })
  it('range ends are accepted', async () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ resultTextPt: 16, labelTextPt: 16, nudgeStep: 2, confirmDeleteOver: 50 }),
    )
    const s = (await load()).usePrefs.getState()
    expect([s.resultTextPt, s.labelTextPt, s.nudgeStep, s.confirmDeleteOver]).toEqual([16, 16, 2, 50])
  })
  it('cardValues is validated per sub-field', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ cardValues: { massFlow: false, flow: 'x', temperature: false } }))
    expect((await load()).usePrefs.getState().cardValues).toEqual({ massFlow: false, flow: true, temperature: false })
  })
  it('unknown keys are ignored and dropped on next write', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ bogus: 1, units: 'si' }))
    const m = await load()
    expect('bogus' in m.usePrefs.getState()).toBe(false)
    m.usePrefs.getState().setPref('showGrid', false)
    expect('bogus' in JSON.parse(window.localStorage.getItem(KEY)!)).toBe(false)
  })
  it('decimals 0 is valid', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ decimals: 0 }))
    expect((await load()).usePrefs.getState().decimals).toBe(0)
  })
  it('readPreferences returns fresh objects; defaults not mutated', async () => {
    const m = await load()
    const a = m.readPreferences(null)
    a.cardValues.flow = false
    a.defaultLayout.switched = true
    expect(m.readPreferences(null)).toEqual(DEFAULTS)
    expect(m.DEFAULT_PREFERENCES.cardValues.flow).toBe(true)
  })
})

describe('tester: reset (crit 4)', () => {
  it('reset restores defaults in state and storage, and theme to system', async () => {
    const m = await load()
    const { useTheme } = await import('../theme/theme')
    const p = m.usePrefs.getState()
    p.setPref('resultTextPt', 15)
    p.setPref('showGrid', false)
    p.setPref('units', 'si')
    p.setPref('defaultLayout', { sides: 'top', switched: true })
    useTheme.getState().setPreference('dark')
    m.resetPreferences()
    expect(plain(m.usePrefs.getState() as never)).toEqual(DEFAULTS)
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual(DEFAULTS)
    expect(useTheme.getState().preference).toBe('system')
    expect(plain((await load()).usePrefs.getState() as never)).toEqual(DEFAULTS)
  })
})

describe('tester: CSS binding (crit 5)', () => {
  it('writes, updates and stops on unsubscribe', async () => {
    const m = await load()
    const el = document.createElement('div')
    const off = m.bindPrefsCss(el)
    expect(el.style.getPropertyValue('--result-font')).toBe('10pt')
    expect(el.style.getPropertyValue('--label-font')).toBe('8pt')
    m.usePrefs.getState().setPref('resultTextPt', 14)
    m.usePrefs.getState().setPref('labelTextPt', 12)
    expect(el.style.getPropertyValue('--result-font')).toBe('14pt')
    expect(el.style.getPropertyValue('--label-font')).toBe('12pt')
    off()
    m.usePrefs.getState().setPref('resultTextPt', 9)
    expect(el.style.getPropertyValue('--result-font')).toBe('14pt')
  })
})

describe('tester: isolation from drawing and history (crit 6)', () => {
  it('prefs changes leave doc, revision, history and drawing storage untouched', async () => {
    const m = await load()
    const { useFluidStore } = await import('../store')
    const before = useFluidStore.getState()
    const { doc, revision, history } = before
    const keysBefore = Object.keys(window.localStorage).sort()
    m.usePrefs.getState().setPref('resultTextPt', 13)
    m.usePrefs.getState().setPref('defaultLayout', { sides: 'top', switched: true })
    m.usePrefs.getState().setPref('confirmDeletes', true)
    m.resetPreferences()
    const after = useFluidStore.getState()
    expect(after.doc).toBe(doc)
    expect(after.revision).toBe(revision)
    expect(after.history).toBe(history)
    expect(window.localStorage.getItem('fluid.drawing.v2')).toBeNull()
    expect(Object.keys(window.localStorage).sort().filter((k) => k !== KEY && k !== 'fluid.theme')).toEqual(
      keysBefore.filter((k) => k !== KEY && k !== 'fluid.theme'),
    )
  })
})
