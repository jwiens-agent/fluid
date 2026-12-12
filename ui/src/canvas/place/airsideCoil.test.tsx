// V2.1.1-T1 criteria 2, 3 and 5 (R25.2, 70.1.3, 70.1.5): the Airside palette's Coil button, and the
// Airside view that shows Air side coils only. jsdom has no layout, so client (x·20, y·20) is grid (x, y).
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { defaultAirSideParameters, defaultDirectLoadParameters } from '../../model/defaults'
import { portAnchor } from '../../model/geometry'
import { classify } from '../../model/pipeTool'
import type { CoilComponent, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, selectViewDoc, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { Palette } from '../Palette'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length

function mount() {
  return render(
    <>
      <Palette />
      <Canvas />
    </>,
  )
}
const canvas = () => screen.getByTestId('canvas')
const at = (px: number, py: number) => ({ clientX: px, clientY: py, button: 0 })
const clickPx = (px: number, py: number) => {
  fireEvent.pointerDown(canvas(), at(px, py))
  fireEvent.pointerUp(canvas(), at(px, py))
}
const coilsOf = (d: SystemDescription) => d.components.filter((c): c is CoilComponent => c.type === 'coil')

/** A Direct load coil C1 and an Air side coil C2, each with a duct to room R1. */
function twoCoils(): SystemDescription {
  const c1: CoilComponent = {
    id: 'C1',
    type: 'coil',
    position: { x: 10, y: 10 },
    airside: { position: { x: 10, y: 30 } },
    parameters: defaultDirectLoadParameters('cooling'),
  }
  const c2: CoilComponent = {
    id: 'C2',
    type: 'coil',
    position: { x: 30, y: 10 },
    airside: { position: { x: 30, y: 30 } },
    parameters: defaultAirSideParameters('cooling'),
  }
  const room = { id: 'R1', position: { x: 50, y: 30 }, parameters: { mode: 'cooling' as const, load_btu_hr: 12000, setpoint_f: 75 } }
  return {
    ...EMPTY_DOC,
    components: [c1, c2],
    rooms: [room],
    ducts: [
      {
        id: 'D1',
        a: { id: 'C1', port: 'out' },
        b: { id: 'R1', port: 'in' },
        route: [portAnchor({ position: c1.airside.position }, 'out'), portAnchor(room, 'in')],
      },
    ],
  }
}

beforeEach(() => {
  st().setView('water')
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().showNotice(null)
})

describe('the Airside palette Coil button (criterion 2)', () => {
  it('places an Air side coil under the pointer on the grid, in one undo step', async () => {
    st().setView('airside')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    expect(st().tool).toEqual({ kind: 'place', object: 'coil' })
    const before = past()
    clickPx(7 * 20 + 6, 9 * 20 - 5) // near (7, 9): R8 snaps to the grid point
    const c = coilsOf(st().doc)[0]
    expect(c.parameters.coil_type).toBe('air_side')
    expect(c.airside.position).toEqual({ x: 7, y: 9 })
    expect(c.position).toEqual({ x: 7, y: 9 }) // the interim copy (70.1.5)
    expect(past()).toBe(before + 1)
    expect(screen.getByTestId(`node-${c.id}`)).toBeInTheDocument()
    st().undo()
    expect(coilsOf(st().doc)).toHaveLength(0)
    expect(past()).toBe(before)
  })

  it('the coil is in the Water view at the same grid point', async () => {
    st().setView('airside')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    clickPx(7 * 20, 9 * 20)
    const id = coilsOf(st().doc)[0].id
    st().setView('water')
    const shown = selectViewDoc(st()).components.find((c) => c.id === id)!
    expect(shown.position).toEqual({ x: 7, y: 9 })
    expect(shown.parameters).toMatchObject({ coil_type: 'air_side' })
  })

  it('a coil placed from the Water palette is Air side too, and is in the Airside view', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    clickPx(4 * 20, 4 * 20)
    const c = coilsOf(st().doc)[0]
    expect(c.parameters.coil_type).toBe('air_side')
    st().setView('airside')
    expect(selectViewDoc(st()).components.some((x) => x.id === c.id)).toBe(true)
  })
})

describe('a Direct load coil is not in the Airside view (criterion 3)', () => {
  it('has no node, no dimmed box, and no duct end can snap to it', () => {
    st().resetDocument(twoCoils())
    st().setView('airside')
    mount()
    expect(screen.queryByTestId('node-C1')).toBeNull()
    expect(document.querySelector('.coil-direct-airside')).toBeNull()
    expect(screen.getByTestId('node-C2')).toBeInTheDocument()
    const view = selectViewDoc(st())
    expect(view.components.map((c) => c.id)).toEqual(['R1', 'C2'])
    const spot = { position: { x: 10, y: 30 } }
    for (const port of ['in', 'out'] as const) {
      expect(classify(view, portAnchor(spot, port), 'airside')).not.toMatchObject({ kind: 'port', id: 'C1' })
    }
  })

  it('switching to Air side brings it back at its saved Airside position; switching back hides it and opens its duct ends', () => {
    st().resetDocument(twoCoils())
    st().setView('airside')
    const before = past()
    st().setCoilType(['C1'], 'air_side')
    expect(past()).toBe(before + 1)
    let c1 = selectViewDoc(st()).components.find((c) => c.id === 'C1')!
    expect(c1.position).toEqual({ x: 10, y: 30 })
    expect(st().doc.ducts[0].a).toEqual({ id: 'C1', port: 'out' })
    st().setCoilType(['C1'], 'direct_load')
    expect(past()).toBe(before + 2)
    c1 = selectViewDoc(st()).components.find((c) => c.id === 'C1')!
    expect(c1).toBeUndefined()
    expect(st().doc.ducts[0].a).toBeUndefined() // an open end
    expect(st().doc.ducts[0].b).toEqual({ id: 'R1', port: 'in' })
    expect(coilsOf(st().doc).find((c) => c.id === 'C1')!.airside.position).toEqual({ x: 10, y: 30 })
  })
})

describe('one undo step each (criterion 5)', () => {
  it('each type switch undoes in one step', () => {
    st().resetDocument(twoCoils())
    const start = st().doc
    st().setCoilType(['C1'], 'air_side')
    st().undo()
    expect(st().doc).toBe(start)
    st().setCoilType(['C2'], 'direct_load')
    expect(past()).toBe(1)
    st().undo()
    expect(st().doc).toBe(start)
  })
})
