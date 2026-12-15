// V2.1.1-T6, acceptance criteria 3 and 5 (R31, L86): no Mode field in any Inspector, signed loads, and the
// defaults of a new Air side coil, room and Direct load coil.
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from './Inspector'
import { DIRECT_LOAD_HINT, ROOM_LOAD_HINT } from './loadText'
import { coilOf, loadExample, roomOf } from './testDocs'
import { defaultAirSideParameters, defaultDirectLoadParameters, defaultRoomParameters } from '../model/defaults'
import { DEFAULT_PREFERENCES, usePrefs } from '../prefs/prefs'
import { useFluidStore } from '../store'

vi.setConfig({ testTimeout: 30_000 })

const st = () => useFluidStore.getState()
const rcS = loadExample('rc-s')

function show(ids: string[], view: 'water' | 'airside') {
  act(() => {
    st().setView(view)
    st().setSelection(ids)
  })
}

beforeEach(() => {
  st().resetDocument(structuredClone(rcS))
  st().setResult(null)
  usePrefs.setState({ ...DEFAULT_PREFERENCES, units: 'ip' })
})

function addDirectLoad(): string {
  let id = ''
  act(() => {
    st().setView('water')
    id = st().addObject('coil', { x: 40, y: 40 })
    st().setCoilType([id], 'direct_load')
  })
  return id
}

describe('criterion 3: no Mode field, signed loads', () => {
  it('no Inspector shows a Mode field (room, Air side coil, Direct load coil, both views, multi-selection)', () => {
    const id = addDirectLoad()
    const air = st().doc.components.find((c) => c.type === 'coil' && c.parameters.coil_type === 'air_side')!.id
    for (const [ids, view] of [
      [['R1'], 'airside'],
      [[air], 'water'],
      [[air], 'airside'],
      [[id], 'water'],
      [['R1', 'R2'], 'airside'],
      [[id, air], 'water'],
    ] as const) {
      show([...ids], view)
      const { unmount } = render(<Inspector />)
      expect(screen.queryByLabelText('Mode'), `${ids} in ${view}`).toBeNull()
      expect(screen.queryByText('Mode')).toBeNull()
      unmount()
    }
  })

  it('typing -5000 into a room load commits -5000', async () => {
    show(['R1'], 'airside')
    render(<Inspector />)
    const f = screen.getByLabelText('Sensible load (BTU/hr)')
    const user = userEvent.setup()
    await user.clear(f)
    await user.type(f, '-5000')
    await user.tab()
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(-5000)
    expect(f).toHaveValue('-5000')
  })

  it('a room accepts 0 as a load', async () => {
    show(['R1'], 'airside')
    render(<Inspector />)
    const f = screen.getByLabelText('Sensible load (BTU/hr)')
    const user = userEvent.setup()
    await user.clear(f)
    await user.type(f, '0')
    await user.tab()
    expect(roomOf(st().doc, 'R1').parameters.load_btu_hr).toBe(0)
  })

  it('a Direct load coil takes a signed load and refuses 0 with the field error', async () => {
    const id = addDirectLoad()
    show([id], 'water')
    render(<Inspector />)
    const f = screen.getByLabelText('Load (BTU/hr)')
    const user = userEvent.setup()
    await user.clear(f)
    await user.type(f, '-7500')
    await user.tab()
    expect(coilOf(st().doc, id).parameters).toMatchObject({ load_btu_hr: -7500 })
    await user.clear(f)
    await user.type(f, '0')
    await user.tab()
    expect(screen.getByText('Must not be 0.')).toBeInTheDocument()
    expect(coilOf(st().doc, id).parameters).toMatchObject({ load_btu_hr: -7500 })
  })

  it('the help texts are the plan words', () => {
    expect(ROOM_LOAD_HINT).toBe(
      'Positive: heat gained by the room, which warms the air (a cooling load). Negative: heat lost, a heating load.',
    )
    expect(DIRECT_LOAD_HINT).toBe(
      'Positive: heat added to the water (the coil cools the air). Negative: heat taken from the water (the coil heats the air).',
    )
    show(['R1'], 'airside')
    const { unmount } = render(<Inspector />)
    expect(screen.getByText(ROOM_LOAD_HINT)).toBeInTheDocument()
    unmount()
    const id = addDirectLoad()
    show([id], 'water')
    render(<Inspector />)
    expect(screen.getByText(DIRECT_LOAD_HINT)).toBeInTheDocument()
  })
})

describe('criterion 5: L86 defaults', () => {
  it('a new room is +12000 BTU/hr at 75 F', () => {
    expect(defaultRoomParameters()).toMatchObject({ load_btu_hr: 12000, setpoint_f: 75 })
    let id = ''
    act(() => {
      st().setView('airside')
      id = st().addObject('room', { x: 60, y: 60 })
    })
    expect(roomOf(st().doc, id).parameters).toMatchObject({ load_btu_hr: 12000, setpoint_f: 75 })
  })

  it('a new Air side coil has the L86 parameters and no Mode', () => {
    expect(defaultAirSideParameters()).toMatchObject({
      leaving_air_temp_f: 55,
      nominal: { capacity_btu_hr: 24000, water_gpm: 4.8, air_cfm: 800, entering_water_temp_f: 44, entering_air_temp_f: 78 },
      r_nominal: 2 / 3,
      n_w: 0.85,
      n_a: 0.8,
    })
    expect(defaultAirSideParameters()).not.toHaveProperty('mode')
  })

  it('a new Direct load coil is -10000 BTU/hr with dT 20 and no airside', () => {
    expect(defaultDirectLoadParameters()).toEqual({ coil_type: 'direct_load', load_btu_hr: -10000, dt_f: 20 })
    const id = addDirectLoad()
    expect(coilOf(st().doc, id).airside).toBeUndefined()
    expect(coilOf(st().doc, id).parameters).toEqual(defaultDirectLoadParameters())
  })
})
