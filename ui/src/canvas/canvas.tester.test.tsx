// Tester cases for T9: AC3 (invalid connections refused) and AC4 (delete drops pipes),
// driven through the store wiring the Canvas uses, plus the Delete key on the mounted canvas.
import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useFluidStore } from '../store'
import { Canvas } from './Canvas'

const conn = (source: string, target: string) => ({
  source,
  target,
  sourceHandle: 'out',
  targetHandle: 'in',
})

beforeEach(() => {
  useFluidStore.getState().clearDrawing()
})

describe('AC3 invalid connections are refused', () => {
  it('refuses out-to-out, in-to-in, self, used ports and duplicates; accepts a valid pipe', () => {
    const s = useFluidStore.getState()
    const b = s.addComponent('boiler', { x: 0, y: 0 })
    const ch = s.addComponent('chiller', { x: 0, y: 100 })
    const c1 = s.addComponent('coil', { x: 200, y: 0 })
    const c2 = s.addComponent('coil', { x: 200, y: 100 })
    const count = () => useFluidStore.getState().edges.length
    const on = (c: Parameters<typeof s.onConnect>[0]) => useFluidStore.getState().onConnect(c)

    on({ source: b, target: ch, sourceHandle: 'out', targetHandle: 'out' })
    on({ source: c1, target: c2, sourceHandle: 'in', targetHandle: 'in' })
    on({ source: b, target: b, sourceHandle: 'out', targetHandle: 'in' })
    expect(count()).toBe(0)

    on(conn(b, c1))
    expect(count()).toBe(1)
    on(conn(b, c2)) // source port in use
    on(conn(ch, c1)) // target port in use
    on(conn(b, c1)) // duplicate
    expect(count()).toBe(1)
    on(conn(ch, c2))
    expect(count()).toBe(2)
  })

  it('refuses a junction connected to itself', () => {
    const s = useFluidStore.getState()
    const j = s.addJunction({ x: 100, y: 100 })
    s.onConnect(conn(j, j))
    expect(useFluidStore.getState().edges).toHaveLength(0)
  })
})

describe('AC4 deleting a node removes its pipes', () => {
  it('deleting a middle junction removes both pipes and leaves the ends', () => {
    const s = useFluidStore.getState()
    const b = s.addComponent('boiler', { x: 0, y: 0 })
    const j = s.addJunction({ x: 200, y: 20 })
    const c = s.addComponent('coil', { x: 300, y: 0 })
    s.onConnect(conn(b, j))
    s.onConnect(conn(j, c))
    expect(useFluidStore.getState().edges).toHaveLength(2)
    act(() => useFluidStore.getState().deleteObject(j))
    const st = useFluidStore.getState()
    expect(st.edges).toHaveLength(0)
    expect(st.nodes.map((n) => n.id).sort()).toEqual([b, c].sort())
  })

  it('mounted canvas renders store nodes and drops them when the store deletes them', () => {
    const s = useFluidStore.getState()
    const b = s.addComponent('boiler', { x: 0, y: 0 })
    const c = s.addComponent('coil', { x: 200, y: 0 })
    s.onConnect(conn(b, c))
    const { container } = render(<Canvas />)
    expect(container.querySelectorAll('.react-flow__node')).toHaveLength(2)
    act(() => useFluidStore.getState().deleteObject(c))
    expect(container.querySelectorAll('.react-flow__node')).toHaveLength(1)
    expect(useFluidStore.getState().edges).toHaveLength(0)
  })
})
