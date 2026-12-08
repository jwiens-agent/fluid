// P2-T12: pipe drawing gestures (clicks through the real dispatcher → store →
// pipeTool) and the DraftLayer render (L preview, target ring).
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import { portAnchor } from '../../model/geometry'
import type { GridPoint, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, useFluidStore } from '../../store'
import { createDispatcher, type PointerEventLike } from '../gestures'
import { DraftLayer } from './DraftLayer'

const st = () => useFluidStore.getState()

const BOILER = {
  id: 'B1',
  type: 'boiler',
  position: { x: 10, y: 10 },
  parameters: { supply_temp_f: 180 },
}
const COIL = {
  id: 'C1',
  type: 'coil',
  position: { x: 30, y: 10 },
  airside: { position: { x: 30, y: 10 } },
  parameters: { coil_type: 'direct_load', load_btu_hr: 125000, dt_f: 20, mode: 'heating' },
}
const base = (): SystemDescription =>
  ({
    ...EMPTY_DOC,
    components: [BOILER, COIL],
  }) as unknown as SystemDescription
const out = portAnchor(BOILER as never, 'out')
const inn = portAnchor(COIL as never, 'in')

// 1 grid unit = 1 px in the test dispatcher, so a client point is a grid point.
const disp = createDispatcher((x, y) => ({ x, y }))
function ev(x: number, y: number): PointerEventLike {
  return {
    button: 0,
    clientX: x,
    clientY: y,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    target: null,
  }
}
function click(g: GridPoint) {
  act(() => {
    disp.pointerDown(ev(g.x, g.y))
    disp.pointerUp(ev(g.x, g.y))
  })
}
const draft = () => {
  const t = st().tool
  return t.kind === 'pipe' ? t.draft : null
}

beforeEach(() => {
  st().resetDocument(base())
  st().setResult(null)
  st().setTool({ kind: 'pipe', draft: null })
  st().showNotice(null)
  st().setPointer(null)
})

describe('pipe gestures', () => {
  it('connector to connector with a bend: one pipe, one history step, a valid doc', () => {
    click(out)
    expect(draft()?.points).toEqual([out])
    click({ x: out.x + 3, y: out.y + 4 })
    expect(draft()?.points.length).toBeGreaterThan(1)
    click(inn)
    const doc = st().doc
    expect(doc.pipes).toHaveLength(1)
    expect(doc.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    expect(doc.pipes[0].b).toEqual({ id: 'C1', port: 'in' })
    expect(doc.nodes).toHaveLength(0)
    expect(draft()).toBeNull()
    expect(st().tool.kind).toBe('pipe')
    expect(parseDrawing(JSON.parse(JSON.stringify(doc))).ok).toBe(true)
    act(() => st().undo())
    expect(st().doc.pipes).toHaveLength(0)
  })

  it('a press that moves 4 px or more is not a click', () => {
    act(() => {
      disp.pointerDown(ev(out.x, out.y))
      disp.pointerUp(ev(out.x + 4, out.y))
    })
    expect(draft()).toBeNull()
  })

  it('P2-7: crossing without a click makes no junction; both pipes stay untouched', () => {
    click(out)
    click({ x: 20, y: out.y })
    click({ x: 20, y: 5 })
    act(() => st().pipeEscape())
    expect(st().doc.pipes).toHaveLength(1)
    const first = JSON.stringify(st().doc.pipes[0])
    // a second pipe whose segment crosses the first one's vertical part; no click on it
    click({ x: 15, y: 8 })
    click({ x: 25, y: 8 })
    act(() => st().pipeEscape())
    expect(st().doc.pipes).toHaveLength(2)
    expect(st().doc.nodes).toHaveLength(0)
    expect(JSON.stringify(st().doc.pipes[0])).toBe(first)
  })

  it('P2-7: ending on a pipe creates exactly one junction and splits it', () => {
    click(out)
    click(inn)
    expect(st().doc.pipes).toHaveLength(1)
    const mid = { x: 20, y: out.y }
    click({ x: 20, y: 3 })
    click(mid)
    expect(st().doc.nodes).toHaveLength(1)
    expect(st().doc.nodes[0].position).toEqual(mid)
    expect(st().doc.pipes).toHaveLength(3) // original, its split half, the drawn pipe
    expect(parseDrawing(JSON.parse(JSON.stringify(st().doc))).ok).toBe(true)
  })

  it('P2-8: Esc mid-draw leaves an open end; Esc with no draft turns the tool off', () => {
    click(out)
    click({ x: 20, y: out.y })
    act(() => st().pipeEscape())
    expect(st().doc.pipes).toHaveLength(1)
    expect(st().doc.pipes[0].b).toBeUndefined()
    expect(st().tool.kind).toBe('pipe')
    act(() => st().pipeEscape())
    expect(st().tool.kind).toBe('select')
  })

  it('an occupied connector is refused with a notice and the draft is kept', () => {
    click(out)
    click(inn)
    click({ x: 20, y: 3 })
    const d = draft()
    click(out)
    expect(st().notice).toMatch(/already has a pipe/)
    expect(draft()).toEqual(d)
    expect(st().doc.pipes).toHaveLength(1)
  })

  it('a click on a component body is refused with the notice', () => {
    click({ x: BOILER.position.x, y: BOILER.position.y })
    expect(st().notice).toMatch(/Click a connector/)
    expect(draft()).toBeNull()
  })

  it('does not take the event when the pipe tool is off', () => {
    st().setTool({ kind: 'select' })
    click(out)
    expect(st().tool.kind).toBe('select')
    expect(st().doc.pipes).toHaveLength(0)
  })
})

describe('DraftLayer', () => {
  it('renders nothing unless the pipe tool is on', () => {
    st().setTool({ kind: 'select' })
    const { container } = render(<DraftLayer />)
    expect(container).toBeEmptyDOMElement()
  })

  it('no draft: only the target ring follows the pointer, no preview', () => {
    act(() => st().setPointer({ x: 5, y: 5 }))
    render(<DraftLayer />)
    expect(screen.queryByTestId('draft-preview')).toBeNull()
    const ring = screen.getByTestId('draft-target')
    expect(ring.getAttribute('cx')).toBe('100')
    expect(ring.getAttribute('data-refused')).toBe('false')
  })

  it('L preview: horizontal first from the start, and it follows the pointer', () => {
    act(() =>
      st().setTool({
        kind: 'pipe',
        draft: {
          start: { kind: 'empty', point: { x: 2, y: 2 } },
          points: [{ x: 2, y: 2 }],
        },
      }),
    )
    act(() => st().setPointer({ x: 6, y: 5 }))
    render(<DraftLayer />)
    expect(screen.getByTestId('draft-preview').getAttribute('d')).toBe('M40 40 L120 40 L120 100')
    expect(screen.getByTestId('draft-start')).toBeTruthy()
    act(() => st().setPointer({ x: 3, y: 9 }))
    expect(screen.getByTestId('draft-preview').getAttribute('d')).toBe('M40 40 L60 40 L60 180')
    act(() => st().setPointer({ x: 2, y: 8 }))
    expect(screen.getByTestId('draft-preview').getAttribute('d')).toBe('M40 40 L40 160')
  })

  it('draws committed bends and marks a refused target', () => {
    act(() =>
      st().setTool({
        kind: 'pipe',
        draft: {
          start: { kind: 'empty', point: { x: 2, y: 2 } },
          points: [
            { x: 2, y: 2 },
            { x: 6, y: 2 },
          ],
        },
      }),
    )
    act(() => st().setPointer({ x: BOILER.position.x, y: BOILER.position.y }))
    render(<DraftLayer />)
    expect(screen.getByTestId('draft-path').getAttribute('d')).toBe('M40 40 L120 40')
    expect(screen.getByTestId('draft-target').getAttribute('data-refused')).toBe('true')
  })
})
