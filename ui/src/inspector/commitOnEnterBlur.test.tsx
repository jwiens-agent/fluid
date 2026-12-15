// Inspector fields save only on Enter or blur (owner decision 2026-12-07).
// Every edit here is typed key by key with userEvent; nothing uses
// fireEvent.change, because per-keystroke storage is exactly what is tested.
import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { CalculateButton } from '../results/CalculateButton'
import { useFluidStore } from '../store'
import { KW_PER_BTU_HR } from '../units/units'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const AC5_DOC = (() => {
  const r = parseDrawing(read('v2/valid/ac5-parallel-coils.json'))
  if ('message' in r) throw new Error(r.message)
  return r.doc as SystemDescription
})()
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')

const st = () => useFluidStore.getState()
const param = (id: string, f: string): number => {
  const c = st().doc.components.find((x) => x.id === id)
  return (c?.parameters as unknown as Record<string, number>)[f]
}
const past = () => st().history.past.length
const setUnits = (u: 'ip' | 'si') => act(() => usePrefs.setState({ units: u }))

/** The Inspector next to a stand-in canvas, a toolbar button and Calculate. */
function Harness() {
  return (
    <>
      <div data-testid="canvas">canvas</div>
      <button type="button" onClick={() => st().select('C1')}>
        pick C1
      </button>
      <Inspector />
      <CalculateButton />
    </>
  )
}

beforeEach(() => {
  st().resetDocument(AC5_DOC)
  st().setResult(null)
  st().setCalcState({ state: 'idle' })
  usePrefs.setState({ units: 'ip' })
  act(() => st().select('B1'))
})
afterEach(() => {
  usePrefs.setState({ units: DEFAULT_PREFERENCES.units })
  vi.unstubAllGlobals()
})

const supply = () => screen.getByLabelText(/Supply temperature/) as HTMLInputElement

describe('typing changes only the draft', () => {
  it('typing 130 stores nothing on the way, then shows the message and keeps the old value on blur', async () => {
    setUnits('si') // 130 is out of range in °C (0 to 121.1)
    const user = userEvent.setup()
    render(<Harness />)
    const doc = st().doc
    await user.clear(supply())
    for (const key of ['1', '3', '0']) {
      await user.keyboard(key)
      expect(st().doc).toBe(doc)
      expect(past()).toBe(0)
    }
    expect(supply().value).toBe('130')
    await user.click(screen.getByTestId('canvas'))
    expect(st().doc).toBe(doc)
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
    // the invalid draft and its message stay visible so it can be fixed
    expect(supply().value).toBe('130')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be between 0 and 121.1 °C.')
    expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
  })

  it('typing 130 F is valid in IP: nothing is stored on the way, 130 on blur', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    for (const key of ['1', '3', '0']) {
      await user.keyboard(key)
      expect(param('B1', 'supply_temp_f')).toBe(180)
      expect(past()).toBe(0)
    }
    await user.click(screen.getByTestId('canvas'))
    expect(param('B1', 'supply_temp_f')).toBe(130)
    expect(past()).toBe(1) // not 1, 13 and 130
  })

  it('backspacing 80 to 8 stores nothing, and Esc reverts to the stored value', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '80')
    expect(param('B1', 'supply_temp_f')).toBe(180)
    await user.keyboard('{Backspace}')
    expect(supply().value).toBe('8')
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
    expect(screen.getByRole('alert')).toBeInTheDocument() // 8 F is out of range
    await user.keyboard('{Escape}')
    expect(supply().value).toBe('180')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(st().invalidFields).toEqual({})
    expect(screen.getByRole('button', { name: /calculate/i })).toBeEnabled()
    // leaving the field afterwards stores nothing
    await user.click(screen.getByTestId('canvas'))
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
  })

  it('typing a valid value stores nothing until Enter', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150')
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
  })

  it('a name is a draft too, stored on blur as one undo step', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Main boiler')
    expect(st().doc.components.find((c) => c.id === 'B1')?.name).toBe('Boiler 1')
    expect(past()).toBe(0)
    await user.click(screen.getByTestId('canvas'))
    expect(st().doc.components.find((c) => c.id === 'B1')?.name).toBe('Main boiler')
    expect(past()).toBe(1)
    await user.click(name)
    await user.type(name, '!{Escape}')
    expect(name).toHaveValue('Main boiler')
    await user.tab()
    expect(past()).toBe(1)
  })
})

describe('Enter and blur commit', () => {
  it('Enter commits only the final value as one undo step, and the field keeps focus', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150{Enter}')
    expect(param('B1', 'supply_temp_f')).toBe(150)
    expect(past()).toBe(1)
    expect(supply()).toHaveFocus()
    act(() => st().undo())
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(supply().value).toBe('180')
    expect(past()).toBe(0)
  })

  it('Enter then blur is still one history entry', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150{Enter}')
    await user.click(screen.getByTestId('canvas'))
    expect(past()).toBe(1)
  })

  it.each([
    ['the canvas', () => screen.getByTestId('canvas')],
    ['the toolbar', () => screen.getByRole('button', { name: 'pick C1' })],
  ])('clicking %s commits', async (_n, target) => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150')
    await user.click(target())
    expect(param('B1', 'supply_temp_f')).toBe(150)
    expect(past()).toBe(1)
  })

  it('Tab commits', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150')
    await user.tab()
    expect(param('B1', 'supply_temp_f')).toBe(150)
    expect(past()).toBe(1)
  })

  it('selecting another object commits to the object that was edited, not the new one', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150')
    await user.click(screen.getByRole('button', { name: 'pick C1' }))
    expect(st().selection).toEqual(['C1'])
    expect(param('B1', 'supply_temp_f')).toBe(150)
    expect(param('C1', 'load_btu_hr')).toBe(-60000)
    expect(param('C1', 'dt_f')).toBe(20)
    expect(past()).toBe(1)
  })

  it('a selection change with no blur event (canvas swallowed the press) still commits to the edited object', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150')
    act(() => st().select('C2'))
    expect(param('B1', 'supply_temp_f')).toBe(150)
    expect(param('C2', 'load_btu_hr')).toBe(-40000)
    expect(past()).toBe(1)
  })

  it('an invalid draft is dropped, not stored, when the selection moves away', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '300')
    act(() => st().select('C2'))
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
    expect(st().invalidFields).toEqual({})
  })

  it('undo is not undone again by the field going away: a pending draft is not re-applied', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150{Enter}')
    await user.type(supply(), '1') // new pending draft "1501"
    act(() => st().undo())
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
  })
})

describe('unchanged values and invalid drafts', () => {
  it('committing the stored value adds no history entry', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const doc = st().doc
    await user.clear(supply())
    await user.type(supply(), '180{Enter}')
    await user.tab()
    expect(past()).toBe(0)
    expect(st().doc).toBe(doc)
  })

  it('typing away and back to the stored value adds no history entry', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '15')
    await user.type(supply(), '{Backspace}{Backspace}180')
    await user.tab()
    expect(past()).toBe(0)
  })

  it('focusing and leaving a field without typing stores nothing (SI round trip)', async () => {
    setUnits('si')
    const user = userEvent.setup()
    render(<Harness />)
    const doc = st().doc
    await user.click(supply())
    await user.tab()
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
  })

  it('an invalid draft on Enter is not stored and keeps its message', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '300{Enter}')
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
    expect(screen.getByRole('alert')).toHaveTextContent('Must be between 32 and 250 F.')
    expect(supply()).toHaveAttribute('aria-invalid', 'true')
    expect(st().invalidFields).toHaveProperty('B1.supply_temp_f')
  })

  it('fixing an invalid draft and leaving the field commits it and re-enables Calculate', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '300')
    await user.tab()
    expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    await user.clear(supply())
    await user.type(supply(), '200')
    await user.tab()
    expect(param('B1', 'supply_temp_f')).toBe(200)
    expect(past()).toBe(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /calculate/i })).toBeEnabled()
  })

  it('a coil field refuses 0 on blur and keeps the stored load', async () => {
    const user = userEvent.setup()
    act(() => st().select('C1'))
    render(<Harness />)
    const load = screen.getByLabelText('Load (BTU/hr)')
    await user.clear(load)
    await user.type(load, '0')
    await user.tab()
    expect(param('C1', 'load_btu_hr')).toBe(-60000)
    expect(screen.getByRole('alert')).toHaveTextContent('Must not be 0.')
    expect(past()).toBe(0)
  })
})

describe('one undo step per commit', () => {
  it('two commits of one field are two undo steps', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150{Enter}')
    await user.clear(supply())
    await user.type(supply(), '160{Enter}')
    expect(past()).toBe(2)
    act(() => st().undo())
    expect(param('B1', 'supply_temp_f')).toBe(150)
    act(() => st().undo())
    expect(param('B1', 'supply_temp_f')).toBe(180)
  })

  it('dropdowns still apply immediately', async () => {
    const user = userEvent.setup()
    act(() => st().select('C1'))
    render(<Harness />)
    await user.selectOptions(screen.getByLabelText('Coil type'), 'air_side') // the Mode dropdown is gone (R31)
    expect(st().doc.components.find((c) => c.id === 'C1')?.parameters).toMatchObject({ coil_type: 'air_side' })
    expect(past()).toBe(1)
  })
})

describe('Esc inside a field', () => {
  it('does not reach the canvas Esc handler on window', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const seen = vi.fn()
    window.addEventListener('keydown', seen)
    try {
      await user.type(supply(), '5{Escape}')
      expect(seen.mock.calls.filter(([e]) => (e as KeyboardEvent).key === 'Escape')).toHaveLength(0)
      expect(supply().value).toBe('180')
      expect(st().selection).toEqual(['B1'])
    } finally {
      window.removeEventListener('keydown', seen)
    }
  })
})

describe('Calculate', () => {
  it('commits a pending valid draft first, so the calculation uses the new value', async () => {
    const user = userEvent.setup()
    const bodies: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: unknown, init?: RequestInit) => {
        bodies.push(String(init?.body))
        return new Response(JSON.stringify(AC5_RESULT), { status: 200 })
      }),
    )
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '150')
    expect(param('B1', 'supply_temp_f')).toBe(180)
    await user.click(screen.getByRole('button', { name: /calculate/i }))
    expect(bodies).toHaveLength(1)
    const sent = JSON.parse(bodies[0]) as SystemDescription
    expect(sent.components.find((c) => c.id === 'B1')?.parameters).toMatchObject({ supply_temp_f: 150 })
    expect(past()).toBe(1)
  })

  it('stays disabled and sends nothing while an invalid draft is present', async () => {
    const user = userEvent.setup()
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    render(<Harness />)
    await user.clear(supply())
    await user.type(supply(), '300')
    await user.click(screen.getByRole('button', { name: /calculate/i }))
    expect(f).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
  })
})

describe('SI input', () => {
  it('typing 80 in the °C field stores nothing until blur, then 176 F as one step', async () => {
    setUnits('si')
    const user = userEvent.setup()
    render(<Harness />)
    const input = screen.getByLabelText('Supply temperature (°C)') as HTMLInputElement
    expect(input.value).toBe('82.2222')
    await user.clear(input)
    await user.type(input, '80')
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
    await user.click(screen.getByTestId('canvas'))
    expect(param('B1', 'supply_temp_f')).toBe(176)
    expect(past()).toBe(1)
  })

  it('typing 130 °C is refused on blur with the SI message and the old value is kept', async () => {
    setUnits('si')
    const user = userEvent.setup()
    render(<Harness />)
    const input = screen.getByLabelText('Supply temperature (°C)') as HTMLInputElement
    await user.clear(input)
    await user.type(input, '130')
    await user.click(screen.getByTestId('canvas'))
    expect(param('B1', 'supply_temp_f')).toBe(180)
    expect(past()).toBe(0)
    expect(screen.getByRole('alert')).toHaveTextContent('Must be between 0 and 121.1 °C.')
    expect(input.value).toBe('130')
  })

  it('SI Esc reverts to the SI text of the stored value', async () => {
    setUnits('si')
    const user = userEvent.setup()
    render(<Harness />)
    const input = screen.getByLabelText('Supply temperature (°C)') as HTMLInputElement
    await user.clear(input)
    await user.type(input, '8{Escape}')
    expect(input.value).toBe('82.2222')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('coil load in kW commits on Enter, converted from SI', async () => {
    setUnits('si')
    act(() => st().select('C1'))
    const user = userEvent.setup()
    render(<Harness />)
    const load = screen.getByLabelText('Load (kW)')
    await user.clear(load)
    await user.type(load, '3{Enter}')
    expect(param('C1', 'load_btu_hr')).toBeCloseTo(3 / KW_PER_BTU_HR, 9)
    expect(past()).toBe(1)
  })
})

describe('multi-edit', () => {
  beforeEach(() => {
    act(() => st().setSelection(['C1', 'C2']))
  })
  const dt = () => screen.getByLabelText('Design dT (F)') as HTMLInputElement
  const load = () => screen.getByLabelText('Load (BTU/hr)') as HTMLInputElement

  it('typing stores nothing for any coil; blur stores one value on both as one undo step', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(load().placeholder).toBe('mixed')
    await user.clear(dt())
    await user.type(dt(), '25')
    expect([param('C1', 'dt_f'), param('C2', 'dt_f')]).toEqual([20, 15])
    expect(past()).toBe(0)
    await user.click(screen.getByTestId('canvas'))
    expect([param('C1', 'dt_f'), param('C2', 'dt_f')]).toEqual([25, 25])
    expect(past()).toBe(1)
    act(() => st().undo())
    expect([param('C1', 'dt_f'), param('C2', 'dt_f')]).toEqual([20, 15])
  })

  it('Enter commits; the mixed field stays mixed until typed into', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(dt())
    await user.clear(dt())
    await user.type(dt(), '12{Enter}')
    expect([param('C1', 'dt_f'), param('C2', 'dt_f')]).toEqual([12, 12])
    expect(load().placeholder).toBe('mixed')
    expect([param('C1', 'load_btu_hr'), param('C2', 'load_btu_hr')]).toEqual([-60000, -40000])
  })

  it('an untouched mixed field commits nothing, and an emptied one is not invalid', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(load())
    await user.type(load(), ' ')
    await user.tab()
    expect(past()).toBe(0)
    expect(st().invalidFields).toEqual({})
  })

  it('an invalid multi draft is not stored on blur, keeps its message and blocks Calculate', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(load(), '0')
    await user.click(screen.getByTestId('canvas'))
    expect([param('C1', 'load_btu_hr'), param('C2', 'load_btu_hr')]).toEqual([-60000, -40000])
    expect(screen.getByRole('alert')).toHaveTextContent('Must not be 0.')
    expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    expect(past()).toBe(0)
  })

  it('Esc reverts a multi draft, a mixed field back to empty', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.type(load(), '700{Escape}')
    expect(load().value).toBe('')
    await user.tab()
    expect(past()).toBe(0)
  })

  it('a pending multi draft is committed to the selected coils when the selection changes', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.clear(dt())
    await user.type(dt(), '25')
    act(() => st().select('C3'))
    expect([param('C1', 'dt_f'), param('C2', 'dt_f'), param('C3', 'dt_f')]).toEqual([25, 25, 10])
    expect(past()).toBe(1)
  })
})
