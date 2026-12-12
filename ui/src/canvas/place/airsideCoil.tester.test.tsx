// Tester cases for V2.1.1-T1 criteria 2, 3, 5 through the real Palette and Canvas.
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { defaultDirectLoadParameters } from '../../model/defaults'
import type { CoilComponent, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, selectViewDoc, useFluidStore } from '../../store'
import { Canvas } from '../Canvas'
import { Palette } from '../Palette'

const st = () => useFluidStore.getState()
const canvas = () => screen.getByTestId('canvas')
const clickPx = (x: number, y: number) => {
  const e = { clientX: x, clientY: y, button: 0 }
  fireEvent.pointerDown(canvas(), e)
  fireEvent.pointerUp(canvas(), e)
}
const coils = (d: SystemDescription) => d.components.filter((c): c is CoilComponent => c.type === 'coil')
const mount = () => render(<><Palette /><Canvas /></>)

beforeEach(() => {
  st().setView('water')
  st().resetDocument(EMPTY_DOC)
  st().setResult(null)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().showNotice(null)
})

describe('T1 tester: palettes', () => {
  it('Airside palette lists Room, Coil, Duct junction, Duct in that order', () => {
    st().setView('airside')
    mount()
    const names = screen.getAllByRole('button').map((b) => b.textContent)
    expect(names).toEqual(['Room', 'Coil', 'Duct junction', 'Duct'])
  })
  it('Water palette still has a Coil button', () => {
    mount()
    expect(screen.getByRole('button', { name: 'Coil' })).toBeInTheDocument()
  })
})

describe('T1 tester: placement and undo/redo', () => {
  it('two Airside placements are two undo steps; redo restores; snapping rounds to nearest grid point', async () => {
    st().setView('airside')
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    clickPx(3 * 20 + 4, 3 * 20 - 4)
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    clickPx(8 * 20 - 3, 5 * 20 + 3)
    expect(coils(st().doc).map((c) => c.airside.position)).toEqual([{ x: 3, y: 3 }, { x: 8, y: 5 }])
    st().undo()
    expect(coils(st().doc)).toHaveLength(1)
    st().undo()
    expect(coils(st().doc)).toHaveLength(0)
    st().redo()
    expect(coils(st().doc)[0].airside.position).toEqual({ x: 3, y: 3 })
  })
  it('an Airside placement leaves an existing Direct load coil untouched', async () => {
    const d: CoilComponent = { id: 'C1', type: 'coil', position: { x: 10, y: 10 }, airside: { position: { x: 12, y: 12 } }, parameters: defaultDirectLoadParameters('heating') }
    st().resetDocument({ ...EMPTY_DOC, components: [d] })
    st().setView('airside')
    mount()
    expect(screen.queryByTestId('node-C1')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    clickPx(6 * 20, 6 * 20)
    expect(coils(st().doc)).toHaveLength(2)
    expect(coils(st().doc).find((c) => c.id === 'C1')).toEqual(d)
    expect(selectViewDoc(st()).components.map((c) => c.id)).not.toContain('C1')
  })
  it('a Water-palette coil: one undo removes it and Airside shows it with its node', async () => {
    mount()
    await userEvent.click(screen.getByRole('button', { name: 'Coil' }))
    clickPx(5 * 20, 5 * 20)
    const id = coils(st().doc)[0].id
    st().setView('airside')
    expect(selectViewDoc(st()).components.map((c) => c.id)).toContain(id)
    st().undo()
    expect(coils(st().doc)).toHaveLength(0)
  })
})
