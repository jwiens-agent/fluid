// V2.1-T11: Maximum water flow (L14, 57.5, 60.3, acceptance 5).
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { CalculateButton } from '../results/CalculateButton'
import { useFluidStore } from '../store'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { defaultAirSideParameters } from '../model/defaults'
import { L_S_PER_GPM } from '../units/units'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { coilOf, loadExample } from './testDocs'

// Windows runners are slow: 30 s per test.
vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const maxWater = (id = 'C1') => (coilOf(st().doc, id).parameters as { max_water_gpm?: number }).max_water_gpm

/** An Air side coil with the L86 defaults (nominal 4.8 GPM, so 2 × nominal = 9.6 GPM; L87: was the 4 GPM heating default). */
function heatingDoc(): SystemDescription {
  const doc = structuredClone(loadExample('rc-s'))
  coilOf(doc, 'C1').parameters = defaultAirSideParameters()
  return doc
}

function Harness() {
  return (
    <>
      <div data-testid="canvas">canvas</div>
      <Inspector />
      <CalculateButton />
    </>
  )
}

const field = (label = 'Maximum water flow (GPM)') => screen.getByLabelText(label) as HTMLInputElement

beforeEach(() => {
  st().resetDocument(heatingDoc())
  st().setResult(null)
  st().setView('water')
  usePrefs.setState({ units: 'ip' })
  act(() => st().setSelection(['C1']))
})
afterEach(() => {
  usePrefs.setState({ units: DEFAULT_PREFERENCES.units })
  vi.unstubAllGlobals()
})

describe('placeholder', () => {
  it('is empty with a "2 × nominal = 9.6 GPM" placeholder and a hint, and the doc has no max_water_gpm', () => {
    render(<Harness />)
    expect(field().value).toBe('')
    expect(field().placeholder).toBe('2 × nominal = 9.6 GPM')
    expect(screen.getByText('Default: 2 × nominal water flow. Leave empty to use it.')).toBeInTheDocument()
    expect('max_water_gpm' in coilOf(st().doc, 'C1').parameters).toBe(false)
  })

  it('reads "2 × nominal = 0.6057 L/s" in SI', () => {
    usePrefs.setState({ units: 'si' })
    render(<Harness />)
    expect(field('Maximum water flow (L/s)').placeholder).toBe('2 × nominal = 0.6057 L/s')
  })

  it('follows the nominal water flow once it is committed, and the doc still has no max_water_gpm', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    const nominal = screen.getByLabelText('Water flow (GPM)')
    await user.clear(nominal)
    await user.type(nominal, '5')
    await user.keyboard('{Enter}')
    expect(field().placeholder).toBe('2 × nominal = 10 GPM')
    expect('max_water_gpm' in coilOf(st().doc, 'C1').parameters).toBe(false)
  })
})

describe('set and clear', () => {
  it('committing 15 stores max_water_gpm: 15 as one undo step', async () => {
    const before = structuredClone(st().doc)
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field(), '15')
    expect(past()).toBe(0)
    expect(maxWater()).toBeUndefined()
    await user.keyboard('{Enter}')
    expect(maxWater()).toBe(15)
    expect(past()).toBe(1)
    act(() => st().undo())
    expect(st().doc).toEqual(before)
  })

  it('committing an empty draft removes the key (deep-equal to before) as one undo step', async () => {
    const before = structuredClone(st().doc)
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field(), '15')
    await user.keyboard('{Enter}')
    await user.clear(field())
    expect(maxWater()).toBe(15)
    await user.keyboard('{Enter}')
    expect(past()).toBe(2)
    expect(st().doc).toEqual(before)
    expect('max_water_gpm' in coilOf(st().doc, 'C1').parameters).toBe(false)
    act(() => st().undo())
    expect(maxWater()).toBe(15)
  })

  it('an empty draft on an empty field stores nothing and adds no step', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    await user.click(field())
    await user.click(screen.getByTestId('canvas'))
    expect(past()).toBe(0)
  })

  it('blur commits', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field(), '9')
    await user.click(screen.getByTestId('canvas'))
    expect(maxWater()).toBe(9)
    expect(past()).toBe(1)
  })

  it('Esc reverts the draft', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field(), '9')
    await user.keyboard('{Escape}')
    expect(field().value).toBe('')
    await user.click(screen.getByTestId('canvas'))
    expect(past()).toBe(0)
  })

  it('1 L/s in SI stores 1 / L_S_PER_GPM GPM', async () => {
    usePrefs.setState({ units: 'si' })
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field('Maximum water flow (L/s)'), '1')
    await user.keyboard('{Enter}')
    expect(maxWater()).toBe(1 / L_S_PER_GPM)
  })
})

describe('invalid values', () => {
  for (const bad of ['0', '-1']) {
    it(`${bad} shows "Must be greater than 0." and is not stored`, async () => {
      render(<Harness />)
      const user = userEvent.setup()
      await user.type(field(), bad)
      await user.keyboard('{Enter}')
      expect(screen.getByRole('alert')).toHaveTextContent('Must be greater than 0.')
      expect(maxWater()).toBeUndefined()
      expect(past()).toBe(0)
      expect(screen.getByRole('button', { name: /calculate/i })).toBeDisabled()
    })
  }

  it('text other than a number says "Enter a number."', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field(), 'abc')
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
  })
})

describe('the engine-only rule', () => {
  it('a value below the nominal flow is stored, and the engine message shows in the coil Issues', async () => {
    const message =
      'Coil C1: the maximum water flow (3.00 GPM) must be at least the nominal water flow (4.00 GPM). Raise the maximum water flow.'
    const result: CalculationResult = {
      version: 4,
      status: 'invalid',
      results: {},
      errors: [{ code: 'invalid_parameter', message, object_id: 'C1', field: 'parameters.max_water_gpm', related_ids: [] }],
      warnings: [],
    }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(result), { status: 200 })))
    render(<Harness />)
    const user = userEvent.setup()
    await user.type(field(), '3')
    await user.keyboard('{Enter}')
    expect(maxWater()).toBe(3)
    await user.click(screen.getByRole('button', { name: /calculate/i }))
    const issues = await screen.findByRole('region', { name: 'Issues' })
    expect(issues).toHaveTextContent(message)
  })
})
