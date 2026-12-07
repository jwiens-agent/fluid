// P3.2-T6 (PLAN 47.3, 46.5): confirm large deletes, and the grid toggle.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from '../inspector/Inspector'
import { parseDrawing } from '../model/checkDrawing'
import type { SystemDescription } from '../model/schema'
import { resetPreferences, usePrefs } from '../prefs/prefs'
import { EMPTY_DOC, useFluidStore } from '../store'
import { Canvas } from './Canvas'
import { deleteConfirmText, deleteCount, deleteSelectionGuarded } from './deleteGuard'

const st = () => useFluidStore.getState()
const past = () => st().history.past.length

const BENT: SystemDescription = (() => {
  const r = parseDrawing(
    JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-bent.json`, 'utf8')),
  )
  if ('message' in r) throw new Error(r.message)
  return r.doc
})()

let confirm: ReturnType<typeof vi.fn>

beforeEach(() => {
  st().resetDocument(BENT)
  st().setTool({ kind: 'select' })
  st().setGesture(null)
  st().setPointer(null)
  st().setResult(null)
  confirm = vi.fn(() => false)
  vi.stubGlobal('confirm', confirm)
})

afterEach(() => {
  vi.unstubAllGlobals()
  resetPreferences()
  window.localStorage.clear()
})

const guardOn = (n: number) => {
  usePrefs.getState().setPref('confirmDeletes', true)
  usePrefs.getState().setPref('confirmDeleteOver', n)
}

describe('deleteCount', () => {
  it('counts attached pipes that go with the object', () => {
    expect(deleteCount(BENT, ['B1'])).toBe(3) // B1 + P1 + P8
    expect(deleteCount(BENT, ['C1'])).toBe(3) // C1 + P2 + P5
    expect(deleteCount(BENT, ['J1'])).toBe(5) // J1 + P1..P4
    expect(deleteCount(BENT, ['P1'])).toBe(1)
    expect(deleteCount(BENT, [])).toBe(0)
  })
  it('a selected segment counts its pipe once', () => {
    st().selectSegment({ pipeId: 'P2', index: 1 })
    st().addSegment({ pipeId: 'P2', index: 2 })
    expect(st().segments).toHaveLength(2)
    guardOn(1)
    deleteSelectionGuarded()
    expect(confirm).not.toHaveBeenCalled() // 1 is not more than 1
    expect(st().doc.pipes).toHaveLength(BENT.pipes.length - 1)
  })
  it('text', () => {
    expect(deleteConfirmText(6)).toBe('Delete 6 objects? You can undo this with Ctrl+Z.')
  })
})

describe('deleteSelectionGuarded', () => {
  it('never asks with confirmation off (the default)', () => {
    st().setSelection(['J1'])
    deleteSelectionGuarded()
    expect(confirm).not.toHaveBeenCalled()
    expect(st().doc.nodes.map((n) => n.id)).toEqual(['J2'])
    expect(past()).toBe(1)
  })

  it('N = 5: five objects do not ask, six ask with the text', () => {
    guardOn(5)
    st().setSelection(['J1']) // 5
    deleteSelectionGuarded()
    expect(confirm).not.toHaveBeenCalled()
    st().resetDocument(BENT)
    st().setSelection(['J1', 'C3']) // J1 + P1..P4 + C3 + P7 = 7 (P4 shared)
    const n = deleteCount(st().doc, ['J1', 'C3'])
    expect(n).toBeGreaterThan(5)
    deleteSelectionGuarded()
    expect(confirm).toHaveBeenCalledWith(deleteConfirmText(n))
  })

  it('cancel changes nothing (same references); accept is one undo step', () => {
    guardOn(2)
    st().setSelection(['B1'])
    const { doc, selection, segments, history, notice } = st()
    confirm.mockReturnValueOnce(false)
    deleteSelectionGuarded()
    expect(confirm).toHaveBeenCalledWith(deleteConfirmText(3))
    expect(st().doc).toBe(doc)
    expect(st().selection).toBe(selection)
    expect(st().segments).toBe(segments)
    expect(st().history).toBe(history)
    expect(st().notice).toBe(notice)

    confirm.mockReturnValueOnce(true)
    deleteSelectionGuarded()
    expect(st().doc.components.some((c) => c.id === 'B1')).toBe(false)
    expect(past()).toBe(1)
    st().undo()
    expect(st().doc).toBe(doc)
  })

  for (const key of ['Delete', 'Backspace']) {
    it(`${key} on the canvas: cancel then accept`, () => {
      guardOn(2)
      render(<Canvas />)
      const canvas = screen.getByTestId('canvas')
      canvas.focus()
      st().setSelection(['B1'])
      const before = st().doc
      fireEvent.keyDown(canvas, { key })
      expect(confirm).toHaveBeenCalledTimes(1)
      expect(st().doc).toBe(before)
      expect(past()).toBe(0)
      confirm.mockReturnValueOnce(true)
      fireEvent.keyDown(canvas, { key })
      expect(st().doc.components.some((c) => c.id === 'B1')).toBe(false)
      expect(past()).toBe(1)
    })
  }
})

describe('Inspector Delete buttons', () => {
  const cases: Array<[string, string[]]> = [
    ['Details', ['B1']],
    ['MultiView', ['B1', 'J1']],
    ['SameTypeView', ['C1', 'C2']],
  ]
  for (const [name, ids] of cases) {
    it(`${name}: cancel leaves everything, accept deletes in one step`, () => {
      guardOn(2)
      st().setSelection(ids)
      render(<Inspector />)
      const before = st().doc
      const sel = st().selection
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      expect(confirm).toHaveBeenCalledWith(deleteConfirmText(deleteCount(before, ids)))
      expect(st().doc).toBe(before)
      expect(st().selection).toBe(sel)
      expect(past()).toBe(0)
      confirm.mockReturnValueOnce(true)
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      expect(st().doc).not.toBe(before)
      expect(past()).toBe(1)
    })
  }

  it('does not ask when confirmation is off', () => {
    st().setSelection(['B1', 'J1'])
    render(<Inspector />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(confirm).not.toHaveBeenCalled()
    expect(past()).toBe(1)
  })
})

describe('grid', () => {
  const bg = (c: HTMLElement) => c.querySelector('.react-flow__background')

  it('is present by default and absent with showGrid false, reacting live', () => {
    const { container } = render(<Canvas />)
    expect(bg(container)).not.toBeNull()
    act(() => usePrefs.getState().setPref('showGrid', false))
    expect(bg(container)).toBeNull()
    act(() => usePrefs.getState().setPref('showGrid', true))
    expect(bg(container)).not.toBeNull()
  })

  it('placement at a grid point gives the same doc either way', () => {
    st().resetDocument(EMPTY_DOC)
    st().addObject('boiler', { x: 4, y: 6 })
    const withGrid = st().doc.components.map((c) => ({ type: c.type, position: c.position }))
    st().resetDocument(EMPTY_DOC)
    usePrefs.getState().setPref('showGrid', false)
    st().addObject('boiler', { x: 4, y: 6 })
    expect(st().doc.components.map((c) => ({ type: c.type, position: c.position }))).toEqual(withGrid)
  })
})
