// T9 component tests: node handles, palette adds snapped nodes, pipe arrow.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MarkerType, ReactFlowProvider, useInternalNode, type EdgeProps, type NodeChange } from '@xyflow/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FluidNode } from '../model/serialize'
import { useFluidStore } from '../store'
import { Canvas, PIPE_EDGE_DEFAULTS, snapJunctionChanges } from './Canvas'
import { Palette } from './Palette'
import { PipeEdge, handleCentre } from './edges/PipeEdge'
import { freePosition } from './viewport'

vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>()
  return { ...actual, useInternalNode: vi.fn(actual.useInternalNode) }
})

function mount() {
  return render(
    <>
      <Palette />
      <Canvas />
    </>,
  )
}

beforeEach(() => {
  useFluidStore.getState().clearDrawing()
})

describe('node handles', () => {
  it.each(['boiler', 'chiller', 'coil'] as const)('%s renders labelled in and out handles', (type) => {
    const id = useFluidStore.getState().addComponent(type, { x: 100, y: 100 })
    mount()
    const node = screen.getByTestId(`node-${id}`)
    const inH = within(node).getByLabelText('in')
    const outH = within(node).getByLabelText('out')
    expect(inH).toHaveClass('target')
    expect(inH).toHaveClass('react-flow__handle-left')
    expect(outH).toHaveClass('source')
    expect(outH).toHaveClass('react-flow__handle-right')
    expect(node.querySelectorAll('.react-flow__handle')).toHaveLength(2)
  })

  it('junction renders one source and one target handle', () => {
    const id = useFluidStore.getState().addJunction({ x: 100, y: 100 })
    mount()
    const node = screen.getByTestId(`node-${id}`)
    expect(node.querySelectorAll('.react-flow__handle.source')).toHaveLength(1)
    expect(node.querySelectorAll('.react-flow__handle.target')).toHaveLength(1)
  })

  it('junction is drawn centred on its position (per-node origin)', () => {
    const id = useFluidStore.getState().addJunction({ x: 100, y: 100 })
    mount()
    const wrapper = screen.getByTestId(`node-${id}`).closest('.react-flow__node') as HTMLElement
    expect(wrapper.style.transform).toContain('translate(90px,90px)')
    // The stored position is still the grid point itself.
    expect(useFluidStore.getState().nodes[0].position).toEqual({ x: 100, y: 100 })
  })
})

describe('palette', () => {
  it.each([
    ['Boiler', 'boiler'],
    ['Chiller', 'chiller'],
    ['Coil', 'coil'],
    ['Junction', 'junction'],
  ])('clicking %s adds a %s at a snapped position', async (label, type) => {
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByRole('button', { name: label }))
    const nodes = useFluidStore.getState().nodes
    expect(nodes).toHaveLength(1)
    expect(nodes[0].type).toBe(type)
    expect(nodes[0].position.x % 20 === 0).toBe(true)
    expect(nodes[0].position.y % 20 === 0).toBe(true)
    expect(screen.getByTestId(`node-${nodes[0].id}`)).toBeInTheDocument()
  })

  it('a second click does not stack on the first node', async () => {
    const user = userEvent.setup()
    mount()
    await user.click(screen.getByRole('button', { name: 'Boiler' }))
    await user.click(screen.getByRole('button', { name: 'Boiler' }))
    const [a, b] = useFluidStore.getState().nodes
    expect(a.position).not.toEqual(b.position)
    expect(b.position.x % 20 === 0).toBe(true)
  })

  it('freePosition snaps and nudges past taken cells', () => {
    expect(freePosition({ x: 13, y: 27 }, [])).toEqual({ x: 20, y: 20 })
    expect(freePosition({ x: 20, y: 20 }, [{ x: 20, y: 20 }])).toEqual({ x: 40, y: 40 })
  })
})

describe('PipeEdge', () => {
  it('renders a step path carrying the arrow marker', () => {
    const props = {
      id: 'pipe-1',
      source: 'a',
      target: 'b',
      sourceX: 80,
      sourceY: 20,
      targetX: 200,
      targetY: 100,
      sourcePosition: 'right',
      targetPosition: 'left',
      markerEnd: 'url(#arrow)',
    } as unknown as EdgeProps
    const { container } = render(
      <ReactFlowProvider>
        <svg>
          <PipeEdge {...props} />
        </svg>
      </ReactFlowProvider>,
    )
    const path = container.querySelector('path.react-flow__edge-path') as SVGPathElement
    expect(path).not.toBeNull()
    expect(path.getAttribute('marker-end')).toBe('url(#arrow)')
    // a step path is straight segments (corner radius 0)
    expect(path.getAttribute('d')).toMatch(/^M80 20L/)
  })

  it('canvas default edge options give every pipe the pipe type and an arrow', () => {
    expect(PIPE_EDGE_DEFAULTS.type).toBe('pipe')
    expect(PIPE_EDGE_DEFAULTS.markerEnd).toMatchObject({ type: MarkerType.ArrowClosed })
  })

  it('builds its path from the handle centres, not the handle-box outer edges', () => {
    // Component A at (100,100): out handle is an 8px box whose outer right edge is x=180,
    // centre x=176. B at (300,200): in handle box left edge x=300, centre x=304.
    const mkNode = (x: number, y: number, kind: 'source' | 'target', hx: number) =>
      ({
        internals: {
          positionAbsolute: { x, y },
          handleBounds: {
            [kind]: [{ id: kind === 'source' ? 'out' : 'in', x: hx, y: 16, width: 8, height: 8 }],
          },
        },
      }) as unknown as ReturnType<typeof useInternalNode>
    const nodes: Record<string, ReturnType<typeof useInternalNode>> = {
      a: mkNode(100, 100, 'source', 72),
      b: mkNode(300, 200, 'target', 0),
    }
    vi.mocked(useInternalNode).mockImplementation((id: string) => nodes[id])
    const props = {
      id: 'p',
      source: 'a',
      target: 'b',
      sourceHandleId: 'out',
      targetHandleId: 'in',
      sourceX: 180, // outer edge as supplied by React Flow
      sourceY: 120,
      targetX: 300,
      targetY: 220,
      sourcePosition: 'right',
      targetPosition: 'left',
    } as unknown as EdgeProps
    const { container } = render(
      <svg>
        <PipeEdge {...props} />
      </svg>,
    )
    const d = (container.querySelector('path.react-flow__edge-path') as SVGPathElement).getAttribute('d')!
    // centres: (100+72+4, 100+16+4) = (176,120) and (300+0+4, 200+16+4) = (304,220)
    expect(d).toMatch(/^M176 120L/)
    expect(d).toMatch(/304 220$/)
    expect(handleCentre(nodes.a as never, 'source', 'out')).toEqual({ x: 176, y: 120 })
    expect(handleCentre(undefined, 'source', 'out')).toBeNull()
  })
})

describe('junction drag snapping', () => {
  it('a drag-style position change (snapped top-left + half-size origin) lands on the grid', () => {
    const j = useFluidStore.getState().addJunction({ x: 100, y: 100 })
    mount()
    // React Flow: top-left snapped to (360,480), then origin 0.5*20 added => (370,490).
    const changes = [
      { type: 'position', id: j, position: { x: 370, y: 490 }, dragging: true },
    ] as NodeChange<FluidNode>[]
    const out = snapJunctionChanges(changes, useFluidStore.getState().nodes)
    expect(out[0]).toMatchObject({ position: { x: 380, y: 500 } })
    // Through the store: intermediate (dragging) and final (release) updates.
    act(() => useFluidStore.getState().onNodesChange(out))
    const end = snapJunctionChanges(
      [{ type: 'position', id: j, position: { x: -10, y: 10 }, dragging: false }] as NodeChange<FluidNode>[],
      useFluidStore.getState().nodes,
    )
    act(() => useFluidStore.getState().onNodesChange(end))
    const p = useFluidStore.getState().nodes[0].position
    expect(p.x % 20 === 0 && p.y % 20 === 0).toBe(true)
    expect(Object.is(p.x, -0)).toBe(false)
  })

  it('leaves component position changes untouched', () => {
    const b = useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
    const changes = [
      { type: 'position', id: b, position: { x: 33, y: 47 }, dragging: true },
    ] as NodeChange<FluidNode>[]
    expect(snapJunctionChanges(changes, useFluidStore.getState().nodes)).toEqual(changes)
  })

  it('both junction handles are centred identically', () => {
    const id = useFluidStore.getState().addJunction({ x: 100, y: 100 })
    mount()
    const node = screen.getByTestId(`node-${id}`)
    const inH = within(node).getByLabelText('in') as HTMLElement
    const outH = within(node).getByLabelText('out') as HTMLElement
    for (const h of [inH, outH]) {
      expect(h.style.left).toBe('50%')
      expect(h.style.top).toBe('50%')
      expect(h.style.right).toBe('auto')
      expect(h.style.transform).toBe('translate(-50%, -50%)')
    }
  })
})

describe('store wiring', () => {
  it('deleting a node through the store removes it from the canvas and drops its pipes', () => {
    const s = useFluidStore.getState()
    const b = s.addComponent('boiler', { x: 0, y: 0 })
    const c = s.addComponent('coil', { x: 200, y: 0 })
    s.onConnect({ source: b, target: c, sourceHandle: 'out', targetHandle: 'in' })
    mount()
    expect(useFluidStore.getState().edges).toHaveLength(1)
    act(() => useFluidStore.getState().deleteObject(b))
    expect(useFluidStore.getState().edges).toHaveLength(0)
    expect(screen.queryByTestId(`node-${b}`)).not.toBeInTheDocument()
  })
})
