// V2.1.1-T15 tester cases (docs/tasks/t_9256c371/TEST_HANDOFF.md, cases 1-13): the whole app, driven
// through the Preferences dialog, the Show results button and the Inspector. Case 14 (geometry) needs a browser.
import { readFileSync } from 'node:fs'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'
import { parseDrawing } from '../../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../../model/schema'
import { PREFS_STORAGE_KEY, resetPreferences, usePrefs } from '../../prefs/prefs'
import { EMPTY_DOC, useFluidStore } from '../../store'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const parsed = parseDrawing(read('v4/valid/rc-s.json'))
if ('message' in parsed) throw new Error(parsed.message)
const DOC: SystemDescription = parsed.doc
const RESULT = read<CalculationResult>('v4/results/rc-s.result.json')

const st = () => useFluidStore.getState()
const pr = () => usePrefs.getState()
const COILS_AND_ROOMS = ['C1', 'C2', 'R1', 'R2', 'R3']
const NUMBERS = ['Mass flow', 'Flow', 'Temperature']
const ALL = [...NUMBERS, 'Duty']

/** Every duty on the canvas, by object id. */
const duties = () =>
  Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLElement>('.node-duty'), (e) => [
      e.dataset.testid!.replace('duty-', ''),
      e.textContent,
    ]),
  )
/** Every numeric card and pipe or duct label on the canvas, by test id. */
const numbers = () =>
  Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="result-"]'), (e) => [
      e.dataset.testid!,
      e.textContent,
    ]),
  )
const allCooling = Object.fromEntries(COILS_AND_ROOMS.map((id) => [id, 'Duty: Cooling']))
const dutyWords = () => screen.getByTestId('canvas').textContent!.match(/Duty/g)?.length ?? 0

async function open(view: 'airside' | 'water' = 'airside', doc = DOC) {
  const user = userEvent.setup()
  const app = render(<App />)
  act(() => {
    st().resetDocument(doc)
    st().setView(view)
    st().setResult(RESULT)
  })
  await screen.findByTestId('pipe-layer')
  await act(async () => {})
  return { user, app }
}
type User = ReturnType<typeof userEvent.setup>
/** Opens Preferences, runs `fn` on the "Values on result cards" group, closes it. */
async function inPrefs(user: User, fn: (group: ReturnType<typeof within>) => unknown) {
  await user.click(screen.getByRole('button', { name: 'Preferences' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Preferences' }))
  await fn(within(dialog.getByRole('group', { name: 'Values on result cards' })))
  await user.click(dialog.getByRole('button', { name: 'Close' }))
}
/** Leaves exactly `want` ticked, by clicking. */
const tick = (user: User, want: string[]) =>
  inPrefs(user, async (g) => {
    for (const name of ALL) {
      const box = g.getByRole('checkbox', { name }) as HTMLInputElement
      if (box.checked !== want.includes(name)) await user.click(box)
    }
  })
const boxes = (g: ReturnType<typeof within>) =>
  (g.getAllByRole('checkbox') as HTMLInputElement[]).map((b) => [b.parentElement!.textContent, b.checked])

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
  st().resetDocument(EMPTY_DOC)
})
afterEach(() => resetPreferences())

describe('the checkbox (cases 1-6)', () => {
  it('case 1: four boxes in the group, in order, all ticked on a clean browser', async () => {
    const { user } = await open()
    await inPrefs(user, (g) => expect(boxes(g)).toEqual(ALL.map((n) => [n, true])))
  })

  it('case 2: unticking Duty removes the duty lines at once, with every number unchanged', async () => {
    const { user } = await open()
    const before = numbers()
    expect(Object.keys(before).length).toBeGreaterThan(5)
    expect(duties()).toEqual(allCooling)
    await user.click(screen.getByRole('button', { name: 'Preferences' }))
    await user.click(screen.getByRole('checkbox', { name: 'Duty' }))
    // the dialog is still open
    expect(duties()).toEqual({})
    expect(numbers()).toEqual(before)
  })

  it('case 3: unticked, then ticked, each survives a reload of the preferences', async () => {
    const reload = async () => {
      vi.resetModules()
      return (await import('../../prefs/prefs')).usePrefs.getState()
    }
    const { user } = await open()
    await tick(user, NUMBERS)
    expect((await reload()).showDuty).toBe(false)
    await tick(user, ALL)
    expect((await reload()).showDuty).toBe(true)
  })

  it('case 4: Reset to defaults ticks Duty and the line comes back', async () => {
    const { user } = await open()
    await tick(user, NUMBERS)
    await user.click(screen.getByRole('button', { name: 'Preferences' }))
    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
    expect(screen.getByRole('checkbox', { name: 'Duty' })).toBeChecked()
    expect(duties()).toEqual(allCooling)
  })

  it.each([{}, { showDuty: 'no' }, { showDuty: 0 }, { showDuty: null }])(
    'case 5: a saved object with %j loads Duty on and keeps SI units',
    async (extra) => {
      const saved: Record<string, unknown> = { ...JSON.parse(JSON.stringify(pr())), units: 'si' }
      delete saved.showDuty
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ ...saved, ...extra }))
      vi.resetModules()
      const loaded = (await import('../../prefs/prefs')).usePrefs.getState()
      expect(loaded.showDuty).toBe(true)
      expect(loaded.units).toBe('si')
    },
  )

  it('case 6: toggling Duty keeps the drawing, undo history and result', async () => {
    const { user } = await open()
    const { doc, revision, history, result } = st()
    await tick(user, NUMBERS)
    await tick(user, ALL)
    expect(st().doc).toBe(doc)
    expect(st().revision).toBe(revision)
    expect(st().history).toBe(history)
    expect(st().result).toBe(result)
  })
})

describe('the canvas (cases 7-12)', () => {
  it('case 7: Duty alone is on the two coils and three rooms only, with no numbers', async () => {
    const { user } = await open()
    await tick(user, ['Duty'])
    expect(duties()).toEqual(allCooling)
    expect(numbers()).toEqual({})
    expect(dutyWords()).toBe(5)
  })

  it('case 8: in the Water view Duty alone is on C1 and C2, not CH1 or a pipe', async () => {
    const { user } = await open('water')
    await tick(user, ['Duty'])
    expect(duties()).toEqual({ C1: 'Duty: Cooling', C2: 'Duty: Cooling' })
    expect(numbers()).toEqual({})
    expect(dutyWords()).toBe(2)
  })

  it.each(['airside', 'water'] as const)('case 9: all four unticked leaves no card in the %s view', async (view) => {
    const { user } = await open(view)
    await tick(user, [])
    expect(duties()).toEqual({})
    expect(numbers()).toEqual({})
  })

  it('case 10: a dimmed Direct load coil has no duty in Airside, and has it in Water', async () => {
    const doc: SystemDescription = {
      ...DOC,
      components: DOC.components.map((c) =>
        c.id === 'C1' && c.type === 'coil'
          ? { ...c, parameters: { coil_type: 'direct_load', load_btu_hr: 36000, dt_f: 10 } }
          : c,
      ),
    }
    const { user } = await open('airside', doc)
    await tick(user, ['Duty'])
    expect(Object.keys(duties()).sort()).toEqual(['C2', 'R1', 'R2', 'R3'])
    act(() => st().setView('water'))
    expect(duties().C1).toBe('Duty: Cooling')
  })

  it("case 11: editing a room's load clears the duties with the result", async () => {
    const { user } = await open()
    await tick(user, ['Duty'])
    act(() => st().updateParameters('R1', { load_btu_hr: 1000 }))
    expect(st().result).toBeNull()
    expect(duties()).toEqual({})
    expect(pr().showDuty).toBe(true)
  })

  it('case 12: the Show results button hides a Duty-only card and brings it back', async () => {
    const { user } = await open()
    await tick(user, ['Duty'])
    const button = screen.getByRole('button', { name: 'Show results' })
    await user.click(button)
    expect(pr().showResults).toBe(false)
    expect(duties()).toEqual({})
    expect(dutyWords()).toBe(0)
    expect(st().result).toBe(RESULT)
    await inPrefs(user, (g) => expect(g.getByRole('checkbox', { name: 'Duty' })).toBeChecked())
    await user.click(button)
    expect(duties()).toEqual(allCooling)
    expect(numbers()).toEqual({})
  })
})

describe('the Inspector (case 13)', () => {
  it.each(['C1', 'R1'])('%s keeps every result and its duty with all four and Show results off', async (id) => {
    const { user } = await open()
    act(() => st().select(id))
    const section = () => screen.getByRole('region', { name: 'Results' })
    const before = section().textContent
    expect(before).toContain('Duty: Cooling')
    await tick(user, [])
    await user.click(screen.getByRole('button', { name: 'Show results' }))
    act(() => st().select(id))
    expect(dutyWords()).toBe(0)
    expect(section().textContent).toBe(before)
  })
})
