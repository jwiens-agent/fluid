// V2.1-T11: the Air side coil Inspector (60.3, acceptance 1, 2, 4, 6, 7).
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { CalculateButton } from '../results/CalculateButton'
import { useFluidStore } from '../store'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { L_S_PER_CFM } from '../units/units'
import { defaultAirSideParameters, defaultDirectLoadParameters } from '../model/defaults'
import { coilOf, loadExample } from './testDocs'

// Windows runners are slow: 30 s per test.
vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()
const past = () => st().history.past.length
const setUnits = (u: 'ip' | 'si') => act(() => usePrefs.setState({ units: u }))
const rcS = loadExample('rc-s')
const calcDisabled = () => screen.getByRole('button', { name: /calculate/i })

function Harness() {
  return (
    <>
      <div data-testid="canvas">canvas</div>
      <Inspector />
      <CalculateButton />
    </>
  )
}

function show(id: string, view: 'water' | 'airside' = 'water') {
  act(() => {
    st().setView(view)
    st().setSelection([id])
  })
}

beforeEach(() => {
  st().resetDocument(structuredClone(rcS))
  st().setResult(null)
  st().setView('water')
  usePrefs.setState({ units: 'ip' })
})
afterEach(() => usePrefs.setState({ units: DEFAULT_PREFERENCES.units }))

/** Every label of the Inspector, with the value of its control. */
function snapshot(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const el of Array.from(screen.getByTestId('inspector-id').closest('.inspector')!.querySelectorAll('input, select'))) {
    const id = el.getAttribute('id')
    const label = id ? document.querySelector(`label[for="${id}"]`)?.textContent : null
    if (label) out[label] = (el as HTMLInputElement).value
  }
  return out
}

describe('Air side coil fields', () => {
  it('shows the Coil type select, Mode, leaving air, the nominal group, Configuration and Advanced', () => {
    show('C1')
    render(<Harness />)
    expect((screen.getByLabelText('Coil type') as HTMLSelectElement).value).toBe('air_side')
    expect(screen.getByLabelText('Mode')).toBeInTheDocument()
    expect(screen.getByLabelText('Leaving air temperature (F)')).toHaveValue('55')
    const group = screen.getByRole('group', { name: 'Nominal condition' })
    expect(within(group).getByLabelText('Capacity (BTU/hr)')).toHaveValue('60000')
    expect(within(group).getByLabelText('Water flow (GPM)')).toHaveValue('12')
    expect(within(group).getByLabelText('Air flow (CFM)')).toHaveValue('2500')
    expect(within(group).getByLabelText('Entering water temperature (F)')).toHaveValue('44')
    expect(within(group).getByLabelText('Entering air temperature (F)')).toHaveValue('78')
    const config = screen.getByLabelText('Configuration') as HTMLSelectElement
    expect(Array.from(config.options).map((o) => o.text)).toEqual([
      'Counter flow',
      'Parallel flow',
      'Cross flow, both unmixed',
      'Cross flow, water mixed',
      'Cross flow, air mixed',
    ])
    expect(config.value).toBe('counter_flow')
    expect(screen.getByText('Advanced').tagName).toBe('SUMMARY')
    expect(screen.getByLabelText('r_nominal')).toHaveValue('0.6666666666666666')
    expect(screen.getByLabelText('n_w')).toHaveValue('0.85')
    expect(screen.getByLabelText('n_a')).toHaveValue('0.8')
  })

  it('shows no Direct load fields', () => {
    show('C1')
    render(<Harness />)
    expect(screen.queryByLabelText(/^Load/)).toBeNull()
    expect(screen.queryByLabelText(/^Design dT/)).toBeNull()
  })

  it('a configuration select change is one undo step', async () => {
    show('C1')
    render(<Harness />)
    await userEvent.setup().selectOptions(screen.getByLabelText('Configuration'), 'parallel_flow')
    expect(coilOf(st().doc, 'C1').parameters).toMatchObject({ configuration: 'parallel_flow' })
    expect(past()).toBe(1)
  })
})

describe('AC1: the same fields in the Water and the Airside view (R20.3)', () => {
  it('shows the same fields with the same values, and an edit in one view shows in the other', async () => {
    const user = userEvent.setup()
    show('C1', 'water')
    const { unmount } = render(<Harness />)
    const water = snapshot()
    unmount()
    show('C1', 'airside')
    render(<Harness />)
    expect(snapshot()).toEqual(water)
    expect(Object.keys(water)).toContain('Capacity (BTU/hr)')

    const cap = screen.getByLabelText('Capacity (BTU/hr)')
    await user.clear(cap)
    await user.type(cap, '65000')
    expect(past()).toBe(0)
    await user.keyboard('{Enter}')
    expect(past()).toBe(1)
    expect(coilOf(st().doc, 'C1').parameters).toMatchObject({ nominal: { capacity_btu_hr: 65000 } })

    act(() => st().setView('water'))
    expect(screen.getByLabelText('Capacity (BTU/hr)')).toHaveValue('65000')
    act(() => st().undo())
    expect(coilOf(st().doc, 'C1').parameters).toMatchObject({ nominal: { capacity_btu_hr: 60000 } })
  })
})

describe('AC2: type change', () => {
  it('Direct load to Air side gives the 60.6 defaults for the coil mode, as one undo step', async () => {
    const doc = structuredClone(rcS)
    act(() => st().resetDocument(doc))
    show('C1')
    render(<Harness />)
    const select = screen.getByLabelText('Coil type')
    await userEvent.setup().selectOptions(select, 'direct_load')
    expect(coilOf(st().doc, 'C1').parameters).toEqual({
      coil_type: 'direct_load',
      load_btu_hr: 10000,
      dt_f: 20,
      mode: 'cooling',
    })
    expect(past()).toBe(1)
    const direct = structuredClone(st().doc)
    await userEvent.setup().selectOptions(screen.getByLabelText('Coil type'), 'air_side')
    expect(coilOf(st().doc, 'C1').parameters).toEqual(defaultAirSideParameters('cooling'))
    expect(past()).toBe(2)
    expect(screen.getByLabelText('Capacity (BTU/hr)')).toHaveValue('24000')
    act(() => st().undo())
    expect(st().doc).toEqual(direct)
    act(() => st().undo())
    expect(st().doc).toEqual(doc)
  })

  it('heating coils get the heating defaults', () => {
    const doc = structuredClone(rcS)
    const c = coilOf(doc, 'C2')
    c.parameters = defaultDirectLoadParameters('heating')
    st().resetDocument(doc)
    act(() => st().setCoilType(['C2'], 'air_side'))
    expect(coilOf(st().doc, 'C2').parameters).toEqual(defaultAirSideParameters('heating'))
    expect(defaultAirSideParameters('heating')).toMatchObject({
      leaving_air_temp_f: 95,
      nominal: { capacity_btu_hr: 40000, water_gpm: 4, air_cfm: 1000, entering_water_temp_f: 180, entering_air_temp_f: 60 },
      r_nominal: 2 / 3,
      n_w: 0.85,
      n_a: 0.8,
    })
    expect('max_water_gpm' in defaultAirSideParameters('heating')).toBe(false)
  })

  it('Air side to Direct load keeps the duct routes and opens their ends on the coil; undo restores everything', async () => {
    const before = structuredClone(st().doc)
    show('C1', 'airside')
    render(<Harness />)
    await userEvent.setup().selectOptions(screen.getByLabelText('Coil type'), 'direct_load')
    const after = st().doc
    expect(past()).toBe(1)
    const d1 = after.ducts.find((d) => d.id === 'D1')!
    const d6 = after.ducts.find((d) => d.id === 'D6')!
    expect(d1.a).toBeUndefined()
    expect(d1.b).toEqual({ id: 'DJ1' })
    expect(d6.b).toBeUndefined()
    expect(d6.a).toEqual({ id: 'DJ2' })
    expect(d1.route).toEqual(before.ducts.find((d) => d.id === 'D1')!.route)
    // ducts on the other coil are untouched
    expect(after.ducts.find((d) => d.id === 'D7')).toEqual(before.ducts.find((d) => d.id === 'D7'))
    // V2.1.1-T1 (R25.2): the Direct load coil leaves the Airside view; its Load field is in the Water view.
    expect(screen.queryByLabelText(/^Load/)).toBeNull()
    act(() => st().undo())
    expect(st().doc).toEqual(before)
  })

  it('choosing the type a coil already has stores nothing', () => {
    const before = st().doc
    act(() => st().setCoilType(['C1'], 'air_side'))
    expect(st().doc).toBe(before)
    expect(past()).toBe(0)
  })
})

describe('AC4: SI input', () => {
  it('500 L/s in Air flow stores 500 / L_S_PER_CFM CFM', async () => {
    setUnits('si')
    show('C1')
    render(<Harness />)
    const input = screen.getByLabelText('Air flow (L/s)')
    const user = userEvent.setup()
    await user.clear(input)
    await user.type(input, '500')
    await user.keyboard('{Enter}')
    const cfm = (coilOf(st().doc, 'C1').parameters as { nominal: { air_cfm: number } }).nominal.air_cfm
    expect(cfm).toBe(500 / L_S_PER_CFM)
  })

  it('shows SI labels for every Air side field', () => {
    setUnits('si')
    show('C1')
    render(<Harness />)
    for (const l of [
      'Leaving air temperature (°C)',
      'Capacity (kW)',
      'Water flow (L/s)',
      'Air flow (L/s)',
      'Entering water temperature (°C)',
      'Entering air temperature (°C)',
      'Maximum water flow (L/s)',
    ])
      expect(screen.getByLabelText(l)).toBeInTheDocument()
  })
})

describe('AC6: Enter or blur (48.7) for an Air side nominal field', () => {
  const field = () => screen.getByLabelText('Water flow (GPM)') as HTMLInputElement

  it('typing key by key stores nothing; Enter commits one step', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    const doc = st().doc
    await user.clear(field())
    for (const k of ['1', '3']) {
      await user.keyboard(k)
      expect(st().doc).toBe(doc)
    }
    await user.keyboard('{Enter}')
    expect(coilOf(st().doc, 'C1').parameters).toMatchObject({ nominal: { water_gpm: 13 } })
    expect(past()).toBe(1)
  })

  it('blur commits one step', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    await user.clear(field())
    await user.type(field(), '14')
    expect(past()).toBe(0)
    await user.click(screen.getByTestId('canvas'))
    expect(coilOf(st().doc, 'C1').parameters).toMatchObject({ nominal: { water_gpm: 14 } })
    expect(past()).toBe(1)
  })

  it('Esc reverts the draft', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    await user.clear(field())
    await user.type(field(), '14')
    await user.keyboard('{Escape}')
    expect(field().value).toBe('12')
    await user.click(screen.getByTestId('canvas'))
    expect(past()).toBe(0)
  })

  it('an invalid draft is not stored and keeps Calculate disabled', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    await user.clear(field())
    await user.type(field(), '0')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be greater than 0.')
    expect(past()).toBe(0)
    expect(coilOf(st().doc, 'C1').parameters).toMatchObject({ nominal: { water_gpm: 12 } })
    expect(calcDisabled()).toBeDisabled()
    await user.clear(field())
    await user.type(field(), '12.5')
    await user.keyboard('{Enter}')
    expect(calcDisabled()).toBeEnabled()
  })

  it('refuses out-of-range air temperatures with the IP message', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    const t = screen.getByLabelText('Leaving air temperature (F)')
    await user.clear(t)
    await user.type(t, '303')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be between -99.67 and 302 F.')
    expect(past()).toBe(0)
  })

  it('refuses r_nominal above 1', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    const r = screen.getByLabelText('r_nominal')
    await user.clear(r)
    await user.type(r, '1.5')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Must be greater than 0 and at most 1.')
    expect(past()).toBe(0)
  })
})

describe('AC7: multi-edit of coils', () => {
  it('a mix of Air side and Direct load coils shows the mixed view', () => {
    const doc = structuredClone(rcS)
    coilOf(doc, 'C2').parameters = defaultDirectLoadParameters('cooling')
    st().resetDocument(doc)
    act(() => st().setSelection(['C1', 'C2']))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi')).toHaveTextContent('2 objects selected')
    expect(screen.queryByLabelText(/^Load/)).toBeNull()
    expect(screen.queryByLabelText('Coil type')).toBeNull()
  })

  it('two Direct load coils still edit together', () => {
    const doc = structuredClone(rcS)
    coilOf(doc, 'C1').parameters = defaultDirectLoadParameters('cooling')
    coilOf(doc, 'C2').parameters = defaultDirectLoadParameters('cooling')
    st().resetDocument(doc)
    act(() => st().setSelection(['C1', 'C2']))
    render(<Inspector />)
    expect(screen.getByTestId('inspector-multi')).toHaveTextContent('2 coils selected')
    expect(screen.getByLabelText(/^Load/)).toBeInTheDocument()
  })
})

describe('multi-edit rule, round 1 (60.3: Air side coils are never edited together)', () => {
  for (const view of ['water', 'airside'] as const) {
    it(`two Air side coils (RC-S C1 + C2) show the count view in the ${view} view`, () => {
      act(() => {
        st().setView(view)
        st().setSelection(['C1', 'C2'])
      })
      render(<Inspector />)
      expect(screen.getByTestId('inspector-multi')).toHaveTextContent('2 objects selected')
      expect(screen.queryByLabelText('Coil type')).toBeNull()
      expect(screen.queryByLabelText(/^Load/)).toBeNull()
      expect(screen.queryByText('Connectors')).toBeNull()
    })
  }
})

describe('a hidden invalid Advanced draft stays visible', () => {
  it('collapsing Advanced with Maximum water flow = 0 keeps a marker and Calculate disabled', async () => {
    show('C1')
    render(<Harness />)
    const user = userEvent.setup()
    const summary = screen.getByText('Advanced')
    await user.click(summary)
    await user.type(screen.getByLabelText('Maximum water flow (GPM)'), '0')
    await user.click(summary)
    expect(summary.closest('details')).not.toHaveAttribute('open')
    expect(summary.closest('summary')).toHaveTextContent('Advanced — fix the value below')
    expect(calcDisabled()).toBeDisabled()
  })
})
