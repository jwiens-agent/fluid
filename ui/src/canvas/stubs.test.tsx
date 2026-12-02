// E20: every stub module of PLAN section 17 exists, is typed, and does nothing
// until its wave-5 task fills it. The dispatcher must not depend on them.
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { EMPTY_DOC, useFluidStore } from '../store'
import { NO_POINTER_HANDLERS, type CanvasPointer, type Hit } from './gestureTypes'
import { handleKeyDown } from './keyboard'
import { DraftLayer } from './pipe/DraftLayer'
import { pipeGestures } from './pipe/pipeGestures'
import { GhostLayer } from './place/GhostLayer'
import { placeTool } from './place/placeTool'
import { BoxOverlay } from './select/BoxOverlay'
import { segmentGestures } from './select/segmentGestures'
import { selectGestures } from './select/selectGestures'

const p: CanvasPointer = {
  button: 0,
  clientX: 1,
  clientY: 2,
  grid: { x: 0, y: 0 },
  exact: { x: 0.1, y: 0.2 },
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
}
const hits: Hit[] = [{ kind: 'pane' }, { kind: 'node', id: 'C1' }, { kind: 'segment', pipeId: 'P1', index: 0 }]

describe('wave-5 stub modules', () => {
  it.each([
    ['selectGestures', selectGestures],
    ['segmentGestures', segmentGestures],
    ['placeTool', placeTool],
    ['pipeGestures', pipeGestures],
  ])('%s: pointerDown returns false for every hit, move/up do nothing, the store is untouched', (_n, h) => {
    useFluidStore.getState().resetDocument(EMPTY_DOC)
    const before = useFluidStore.getState()
    for (const hit of hits) expect(h.pointerDown(hit, p)).toBe(false)
    h.pointerMove(p)
    h.pointerUp(p)
    expect(useFluidStore.getState()).toBe(before)
    expect(h).toBe(NO_POINTER_HANDLERS)
  })

  it('keyboard: the handler consumes nothing and never calls preventDefault', () => {
    const ev = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true })
    expect(handleKeyDown(ev)).toBe(false)
    expect(ev.defaultPrevented).toBe(false)
  })

  it.each([
    ['GhostLayer', GhostLayer],
    ['DraftLayer', DraftLayer],
    ['BoxOverlay', BoxOverlay],
  ])('%s renders nothing', (_n, C) => {
    const { container } = render(<C />)
    expect(container).toBeEmptyDOMElement()
  })
})
