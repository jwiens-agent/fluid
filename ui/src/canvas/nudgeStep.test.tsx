// P3.2-T6 (PLAN 47.2): Shift+arrow moves the selection by the `nudgeStep` preference.
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import { moveSelected } from '../model/routing'
import type { SystemDescription } from '../model/schema'
import { resetPreferences, usePrefs } from '../prefs/prefs'
import { EMPTY_DOC, NOTICE_MOVE_REFUSED, useFluidStore } from '../store'
import { Canvas } from './Canvas'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length

const BENT: SystemDescription = (() => {
  const r = parseDrawing(
    JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-bent.json`, 'utf8')),
  )
  if ('message' in r) throw new Error(r.message)
  return r.doc
})()

const pos = (id: string) => [...st().doc.components, ...st().doc.nodes].find((o) => o.id === id)!.position

beforeEach(() => {
  st().resetDocument(BENT)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().setResult(null)
  st().showNotice(null)
})

afterEach(() => {
  resetPreferences()
  window.localStorage.clear()
})

function mountFocused() {
  render(<Canvas />)
  const canvas = screen.getByTestId('canvas')
  canvas.focus()
  return canvas
}

const KEYS = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
} as const

describe('Shift+arrow nudge step', () => {
  it('step 5: one move, one history entry, one Ctrl+Z restores doc', () => {
    const canvas = mountFocused()
    st().setSelection(['C1'])
    const before = st().doc
    const from = pos('C1')
    expect(usePrefs.getState().nudgeStep).toBe(5)
    expect(fireEvent.keyDown(canvas, { key: 'ArrowRight', shiftKey: true })).toBe(false)
    expect(pos('C1')).toEqual({ x: from.x + 5, y: from.y })
    expect(past()).toBe(1)
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    expect(st().doc).toBe(before)
    expect(past()).toBe(0)
  })

  for (const step of [2, 5, 10]) {
    for (const [key, d] of Object.entries(KEYS)) {
      it(`step ${step} ${key} moves step × direction (component and junction)`, () => {
        usePrefs.getState().setPref('nudgeStep', step)
        const canvas = mountFocused()
        st().setSelection(['B1', 'J2'])
        const b = pos('B1')
        const j = pos('J2')
        fireEvent.keyDown(canvas, { key, shiftKey: true })
        expect(pos('B1')).toEqual({ x: b.x + d.x * step, y: b.y + d.y * step })
        expect(pos('J2')).toEqual({ x: j.x + d.x * step, y: j.y + d.y * step })
        expect(past()).toBe(1)
      })
    }
  }

  it('plain arrows still move 1', () => {
    usePrefs.getState().setPref('nudgeStep', 10)
    const canvas = mountFocused()
    st().setSelection(['C1'])
    const from = pos('C1')
    fireEvent.keyDown(canvas, { key: 'ArrowDown' })
    expect(pos('C1')).toEqual({ x: from.x, y: from.y + 1 })
  })

  it('a segment selection moves by the step and one undo restores it', () => {
    usePrefs.getState().setPref('nudgeStep', 2)
    const canvas = mountFocused()
    st().selectSegment({ pipeId: 'P2', index: 1 })
    const before = st().doc
    fireEvent.keyDown(canvas, { key: 'ArrowRight', shiftKey: true })
    expect(st().doc).toEqual(moveSelected(before, [], [{ pipeId: 'P2', index: 1 }], { x: 2, y: 0 }).doc)
    expect(st().doc).not.toBe(before)
    expect(past()).toBe(1)
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    expect(st().doc).toBe(before)
  })

  it('a mixed selection equals moveSelected by {5, 0}', () => {
    const canvas = mountFocused()
    const segs = [{ pipeId: 'P4', index: 1 }]
    st().setSelection(['C3'], segs)
    const before = st().doc
    const want = moveSelected(before, ['C3'], segs, { x: 5, y: 0 })
    expect(want.refused).toBeFalsy()
    fireEvent.keyDown(canvas, { key: 'ArrowRight', shiftKey: true })
    expect(st().doc).toEqual(want.doc)
    expect(past()).toBe(1)
  })

  it('a Shift move across ±1,000,000 is refused whole with the notice', () => {
    const doc: SystemDescription = { ...EMPTY_DOC, nodes: [{ id: 'J1', position: { x: 999_998, y: 0 } }] }
    st().resetDocument(doc)
    const canvas = mountFocused()
    st().setSelection(['J1'])
    fireEvent.keyDown(canvas, { key: 'ArrowRight', shiftKey: true }) // step 5 → 1,000,003
    expect(st().doc).toBe(doc)
    expect(past()).toBe(0)
    expect(st().notice).toBe(NOTICE_MOVE_REFUSED)
  })

  it('Shift+arrow with nothing selected does nothing', () => {
    const canvas = mountFocused()
    const before = st().doc
    expect(fireEvent.keyDown(canvas, { key: 'ArrowRight', shiftKey: true })).toBe(true)
    expect(st().doc).toBe(before)
    expect(past()).toBe(0)
  })
})
