// T9 component tests: node handles, palette adds snapped nodes, pipe arrow.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MarkerType, ReactFlowProvider, type EdgeProps } from '@xyflow/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useFluidStore } from '../store'
import { Canvas, PIPE_EDGE_DEFAULTS } from './Canvas'
import { Palette } from './Palette'
import { PipeEdge } from './edges/PipeEdge'
import { freePosition } from './viewport'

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
