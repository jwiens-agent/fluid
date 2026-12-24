// P3.2-T3 acceptance criteria 1, 2, 3, 5, 6 (docs/PLAN.md Part 5, section 45).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { EMPTY_DOC, useFluidStore } from '../store'
import { isEditableTarget } from '../canvas/gestures'
import { DEFAULT_PREFERENCES, PREFS_STORAGE_KEY, usePrefs } from './prefs'
import { useTheme } from '../theme/theme'
import { nextLayout } from '../model/layout'
import { CONNECTOR_SIDES } from '../model/connectors'
import type { Layout } from '../model/connectors'

const st = () => useFluidStore.getState()
const pr = () => usePrefs.getState()
const gear = () => screen.getByRole('button', { name: 'Preferences' })
const dialog = () => screen.getByRole('dialog', { name: 'Preferences' })
const inDialog = () => within(dialog())

function resetAll() {
  usePrefs.setState({
    ...DEFAULT_PREFERENCES,
    cardValues: { ...DEFAULT_PREFERENCES.cardValues },
    defaultLayout: { ...DEFAULT_PREFERENCES.defaultLayout },
  })
  useTheme.getState().setPreference('system')
  window.localStorage.clear()
}

beforeEach(() => {
  resetAll()
  st().resetDocument(EMPTY_DOC)
})
afterEach(() => resetAll())

describe('open and close (P3.2-1)', () => {
  it('the gear opens a modal dialog named Preferences with focus on the first control', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(gear())
    expect(dialog()).toHaveAttribute('aria-modal', 'true')
    expect(gear()).toHaveAttribute('aria-expanded', 'true')
    expect(inDialog().getByLabelText('Result text size')).toHaveFocus()
  })

  it('Ctrl+, and Meta+, open it (also from a text field) and call preventDefault', () => {
    render(<App />)
    act(() => {
      st().addObject('coil', { x: 0, y: 0 })
      st().select(st().doc.components[0].id)
    })
    for (const mod of [{ ctrlKey: true }, { metaKey: true }]) {
      const name = screen.getByLabelText('Name')
      name.focus()
      const ev = new KeyboardEvent('keydown', { key: ',', code: 'Comma', bubbles: true, cancelable: true, ...mod })
      act(() => {
        name.dispatchEvent(ev)
      })
      expect(ev.defaultPrevented).toBe(true)
      expect(dialog()).toBeInTheDocument()
      fireEvent.click(inDialog().getByRole('button', { name: 'Close' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    }
  })

  it('Ctrl+, while open does nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.keyboard('{Control>},{/Control}')
    expect(dialog()).toBeInTheDocument()
    await user.tab()
    const focused = document.activeElement
    await user.keyboard('{Control>},{/Control}')
    expect(document.activeElement).toBe(focused)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('Esc, Close and a click on the backdrop each close it and focus the gear', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(gear())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(gear()).toHaveFocus()

    await user.click(gear())
    await user.click(inDialog().getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(gear()).toHaveFocus()

    await user.click(gear())
    fireEvent.click(dialog())
    fireEvent.click(inDialog().getByRole('heading', { name: 'Preferences' }))
    expect(dialog()).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('prefs-backdrop'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(gear()).toHaveFocus()
  })

  it('Tab wraps from the last control to the first and Shift+Tab back', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(gear())
    const first = inDialog().getByLabelText('Result text size')
    const last = inDialog().getByRole('button', { name: 'Close' })
    last.focus()
    await user.tab()
    expect(first).toHaveFocus()
    await user.tab({ shift: true })
    expect(last).toHaveFocus()
  })
})

describe('a mouse press on non-control content keeps the dialog modal', () => {
  for (const [name, find] of [
    ['the Preferences heading', () => inDialog().getByRole('heading', { name: 'Preferences' })],
    ['the Display legend', () => inDialog().getByText('Display', { selector: 'legend' })],
  ] as const) {
    it(`after a click on ${name}`, async () => {
      const user = userEvent.setup()
      render(<App />)
      act(() => {
        st().addObject('coil', { x: 0, y: 0 })
      })
      expect(st().history.past).toHaveLength(1)
      await user.click(gear())
      await user.click(find())
      expect(document.activeElement).toBe(dialog())

      const before = { doc: st().doc, history: st().history }
      await user.keyboard('{Control>}z{/Control}')
      await user.keyboard('{Meta>}z{/Meta}')
      expect(st().doc.components).toHaveLength(1)
      expect(st().doc).toBe(before.doc)
      expect(st().history).toBe(before.history)
      expect(dialog()).toBeInTheDocument()

      await user.tab({ shift: true })
      expect(inDialog().getByRole('button', { name: 'Close' })).toHaveFocus()
      await user.click(find())
      expect(document.activeElement).toBe(dialog())
      await user.tab()
      expect(inDialog().getByLabelText('Result text size')).toHaveFocus()

      await user.click(find())
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(gear()).toHaveFocus()
    })
  }
})

describe('shortcuts are blocked while open', () => {
  it('leaves doc, selection, tool and history unchanged', async () => {
    const user = userEvent.setup()
    render(<App />)
    act(() => {
      const id = st().addObject('coil', { x: 0, y: 0 })
      st().select(id)
      st().setTool({ kind: 'place', object: 'boiler' })
    })
    expect(st().history.past).toHaveLength(1)
    await user.click(gear())
    const before = { doc: st().doc, selection: st().selection, tool: st().tool, history: st().history, revision: st().revision }
    const target = inDialog().getByRole('button', { name: 'Reset to defaults' })
    target.focus()
    for (const init of [
      { key: 'Delete' },
      { key: 'ArrowRight' },
      { key: 'z', ctrlKey: true },
      { key: 'x', ctrlKey: true },
      { key: 'v', ctrlKey: true },
    ]) {
      fireEvent.keyDown(target, init)
    }
    expect(st().doc).toBe(before.doc)
    expect(st().selection).toBe(before.selection)
    expect(st().tool).toBe(before.tool)
    expect(st().history).toBe(before.history)
    fireEvent.keyDown(target, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(st().doc).toBe(before.doc)
    expect(st().selection).toBe(before.selection)
    expect(st().tool).toBe(before.tool)
    expect(st().history).toBe(before.history)
  })

  it('isEditableTarget is true inside [aria-modal] and false outside', () => {
    const modal = document.createElement('div')
    modal.setAttribute('aria-modal', 'true')
    const inside = document.createElement('button')
    modal.appendChild(inside)
    const outside = document.createElement('button')
    document.body.append(modal, outside)
    expect(isEditableTarget(inside)).toBe(true)
    expect(isEditableTarget(outside)).toBe(false)
    modal.remove()
    outside.remove()
  })
})

describe('controls (45.4)', () => {
  async function open() {
    const user = userEvent.setup()
    render(<App />)
    await user.click(gear())
    return user
  }

  it('every select and checkbox writes its preference', async () => {
    const user = await open()
    const d = inDialog()
    await user.selectOptions(d.getByLabelText('Result text size'), '12')
    expect(pr().resultTextPt).toBe(12)
    expect(d.getByRole('option', { name: '12 pt', selected: true })).toBeInTheDocument()
    await user.selectOptions(d.getByLabelText('Component label size'), '14')
    expect(pr().labelTextPt).toBe(14)
    await user.selectOptions(d.getByLabelText('Decimal places'), '2')
    expect(pr().decimals).toBe(2)
    await user.selectOptions(d.getByLabelText('Decimal places'), 'standard')
    expect(pr().decimals).toBe('standard')
    await user.selectOptions(d.getByLabelText('Shift+arrow step'), '7')
    expect(pr().nudgeStep).toBe(7)

    await user.click(d.getByLabelText('Show results'))
    expect(pr().showResults).toBe(false)
    await user.click(d.getByLabelText('Show grid'))
    expect(pr().showGrid).toBe(false)

    const cards = within(d.getByRole('group', { name: 'Values on result cards' }))
    await user.click(cards.getByLabelText('Mass flow'))
    await user.click(cards.getByLabelText('Flow'))
    await user.click(cards.getByLabelText('Temperature'))
    expect(pr().cardValues).toEqual({ massFlow: false, flow: false, temperature: false })
    // L87 (V2.1.1-T15): R16.3 covers the duty line, on its own checkbox.
    expect(cards.getAllByRole('checkbox')).toHaveLength(4)
    const duty = cards.getByRole('checkbox', { name: 'Duty' })
    expect(duty).toBeChecked()
    await user.click(duty)
    expect(duty).not.toBeChecked()
    expect(pr().showDuty).toBe(false)
    expect(pr().cardValues).toEqual({ massFlow: false, flow: false, temperature: false })
    await user.click(duty)
    expect(pr().showDuty).toBe(true)
  })

  it('the delete-count select is disabled while Confirm large deletes is off', async () => {
    const user = await open()
    const d = inDialog()
    const n = d.getByLabelText('Ask when deleting more than')
    expect(n).toBeDisabled()
    await user.click(d.getByLabelText('Confirm large deletes'))
    expect(pr().confirmDeletes).toBe(true)
    expect(n).toBeEnabled()
    await user.selectOptions(n, '20')
    expect(pr().confirmDeleteOver).toBe(20)
    await user.click(d.getByLabelText('Confirm large deletes'))
    expect(n).toBeDisabled()
  })

  it('the unit system radios write units', async () => {
    const user = await open()
    const group = within(inDialog().getByRole('radiogroup', { name: 'Unit system' }))
    await user.click(group.getByLabelText('SI (°C, kW, kg/s, L/s)'))
    expect(pr().units).toBe('si')
    expect(group.getByLabelText('SI (°C, kW, kg/s, L/s)')).toBeChecked()
    await user.click(group.getByLabelText('IP (F, BTU/hr, lb/hr, GPM)'))
    expect(pr().units).toBe('ip')
  })

  it('the theme group changes the theme', async () => {
    const user = await open()
    await user.click(within(inDialog().getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'Dark' }))
    expect(useTheme.getState().preference).toBe('dark')
  })

  it('the layout picker produces each of the 12 layouts, following nextLayout', async () => {
    const user = await open()
    const d = inDialog()
    const seen = new Set<string>()
    const key = (l: Layout) => `${l.sides}/${l.switched}`
    for (const switched of [false, true]) {
      for (const sides of CONNECTOR_SIDES) {
        // Move to the wanted switch state, then arrangement, then sides, using only the controls.
        if (pr().defaultLayout.switched !== switched) {
          await user.click(d.getByLabelText('Switch in/out'))
        }
        const same = sides !== 'left-right' && sides !== 'top-bottom'
        const want = same ? 'Same side' : 'Opposite sides'
        const arr = d.getByRole('radio', { name: want })
        if (arr.getAttribute('aria-checked') !== 'true') {
          const expected = nextLayout(pr().defaultLayout, { arrangement: same ? 'same' : 'opposite' })
          await user.click(arr)
          expect(pr().defaultLayout).toEqual(expected)
        }
        const label = { 'left-right': 'Horizontal', 'top-bottom': 'Vertical', top: 'Top', right: 'Right', bottom: 'Bottom', left: 'Left' }[sides]
        const side = within(d.getByRole('radiogroup', { name: 'Sides' })).getByRole('radio', { name: label })
        if (side.getAttribute('aria-checked') !== 'true') await user.click(side)
        expect(pr().defaultLayout).toEqual({ sides, switched })
        expect((d.getByLabelText('Switch in/out') as HTMLInputElement).checked).toBe(switched)
        seen.add(key(pr().defaultLayout))
      }
    }
    expect(seen.size).toBe(12)
  })
})

describe('Reset to defaults', () => {
  it('restores every preference and the theme, and the dialog stays open', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(gear())
    const d = inDialog()
    await user.selectOptions(d.getByLabelText('Result text size'), '15')
    await user.selectOptions(d.getByLabelText('Component label size'), '15')
    await user.selectOptions(d.getByLabelText('Decimal places'), '3')
    await user.selectOptions(d.getByLabelText('Shift+arrow step'), '9')
    await user.click(d.getByLabelText('Show results'))
    await user.click(d.getByLabelText('Show grid'))
    await user.click(d.getByLabelText('Confirm large deletes'))
    await user.selectOptions(d.getByLabelText('Ask when deleting more than'), '30')
    await user.click(d.getByLabelText('Mass flow'))
    await user.click(d.getByLabelText('Duty')) // L87 (V2.1.1-T15)
    expect(pr().showDuty).toBe(false)
    await user.click(d.getByLabelText('SI (°C, kW, kg/s, L/s)'))
    await user.click(d.getByLabelText('Switch in/out'))
    await user.click(within(d.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'Dark' }))

    await user.click(d.getByRole('button', { name: 'Reset to defaults' }))
    const s = pr()
    for (const k of Object.keys(DEFAULT_PREFERENCES) as (keyof typeof DEFAULT_PREFERENCES)[]) {
      expect(s[k]).toEqual(DEFAULT_PREFERENCES[k])
    }
    expect(useTheme.getState().preference).toBe('system')
    expect(dialog()).toBeInTheDocument()
    expect(d.getByRole('button', { name: 'Reset to defaults' })).toHaveFocus()
    expect(d.getByLabelText('Result text size')).toHaveValue('10')
    expect(d.getByLabelText('Decimal places')).toHaveValue('standard')
    expect(d.getByLabelText('Show results')).toBeChecked()
    expect(d.getByLabelText('Duty')).toBeChecked() // L87 (V2.1.1-T15)
    expect(d.getByLabelText('Confirm large deletes')).not.toBeChecked()
    expect(d.getByLabelText('Ask when deleting more than')).toBeDisabled()
    expect(d.getByLabelText('IP (F, BTU/hr, lb/hr, GPM)')).toBeChecked()
    expect(within(d.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('no drawing effect', () => {
  it('the Duty checkbox leaves the drawing and undo history alone and writes only the preferences', async () => {
    const user = userEvent.setup()
    render(<App />)
    act(() => {
      st().addObject('coil', { x: 0, y: 0 })
    })
    const { doc, revision, history } = st()
    await user.click(gear())
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    try {
      await user.click(inDialog().getByLabelText('Duty'))
      await user.click(inDialog().getByLabelText('Duty'))
      expect(writes.mock.calls.map(([k]) => k)).toEqual([PREFS_STORAGE_KEY, PREFS_STORAGE_KEY])
    } finally {
      writes.mockRestore()
    }
    expect(st().doc).toBe(doc)
    expect(st().revision).toBe(revision)
    expect(st().history).toBe(history)
  })

  it('preference changes leave doc, revision and history alone and never write the drawing', async () => {
    const user = userEvent.setup()
    render(<App />)
    act(() => {
      st().addObject('coil', { x: 0, y: 0 })
    })
    const writes: string[] = []
    const orig = Storage.prototype.setItem
    Storage.prototype.setItem = function (k: string, v: string) {
      writes.push(k)
      return orig.call(this, k, v)
    }
    try {
      const before = { doc: st().doc, revision: st().revision, history: st().history, past: st().history.past, future: st().history.future }
      writes.length = 0
      await user.click(gear())
      const d = inDialog()
      await user.click(d.getByLabelText('Show results'))
      await user.selectOptions(d.getByLabelText('Result text size'), '13')
      await user.click(d.getByLabelText('Switch in/out'))
      await user.click(d.getByLabelText('SI (°C, kW, kg/s, L/s)'))
      await user.click(d.getByRole('button', { name: 'Reset to defaults' }))
      await user.keyboard('{Escape}')
      expect(st().doc).toBe(before.doc)
      expect(st().revision).toBe(before.revision)
      expect(st().history).toBe(before.history)
      expect(st().history.past).toBe(before.past)
      expect(st().history.future).toBe(before.future)
      expect(writes).not.toContain('fluid.drawing.v2')
      expect(writes).toContain(PREFS_STORAGE_KEY)
    } finally {
      Storage.prototype.setItem = orig
    }
  })
})
