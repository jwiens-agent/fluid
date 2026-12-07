// P3.2-T5 tests: canvas.css text rules, the component label wrapper and Show results.
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import type { CalculationResult, SystemDescription } from '../model/schema'
import { resetPreferences, usePrefs } from '../prefs/prefs'
import { useFluidStore } from '../store'
import { Canvas } from './Canvas'

const root = `${process.cwd()}/../schema/examples`
const read = <T,>(p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8')) as T
const load = (name: string): SystemDescription => {
  const r = parseDrawing(read(`v2/valid/${name}.json`))
  if ('message' in r) throw new Error(r.message)
  return r.doc
}
const AC5 = load('ac5-parallel-coils')
const AC5_RESULT = read<CalculationResult>('v2/results/ac5.result.json')
const st = () => useFluidStore.getState()

const css = readFileSync(`${process.cwd()}/src/canvas/canvas.css`, 'utf8')
const rule = (selector: string): string => {
  const esc = selector.replace(/[.]/g, '\\.')
  const m = css.match(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`))
  if (!m) throw new Error(`no rule ${selector}`)
  return m[1]
}

beforeEach(() => {
  window.localStorage.clear()
  resetPreferences()
  st().resetDocument(AC5)
  st().setResult(AC5_RESULT)
})

describe('canvas.css text rules (PLAN 46.1, 46.2)', () => {
  it('result text sizes follow --result-font', () => {
    expect(rule('.node-result')).toContain('font-size: var(--result-font, 10pt);')
    expect(rule('.pipe-label')).toContain(
      'font-size: calc(var(--result-font, 10pt) * var(--result-scale, 1));',
    )
  })
  it('.node-label has the 46.2 declarations', () => {
    const r = rule('.node-label')
    for (const d of [
      'position: absolute;',
      'left: 50%;',
      'top: 50%;',
      'transform: translate(-50%, -50%) scale(var(--result-scale, 1));',
      'transform-origin: 50% 50%;',
      'display: flex;',
      'flex-direction: column;',
      'align-items: center;',
      'font-size: var(--label-font, 8pt);',
      'line-height: 1.2;',
      'white-space: nowrap;',
      'pointer-events: none;',
    ])
      expect(r).toContain(d)
  })
  it('.node-name max-width shrinks with the scale', () => {
    expect(rule('.component-node .node-name')).toContain(
      'max-width: calc(72px / var(--result-scale, 1));',
    )
  })
})

describe('component label markup (46.2)', () => {
  it('every component has one .node-label with .node-type and .node-name', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const comps = AC5.components
    expect(comps.length).toBeGreaterThan(0)
    for (const n of comps) {
      const box = screen.getByTestId(`node-${n.id}`)
      const labels = box.querySelectorAll(':scope > .node-label')
      expect(labels).toHaveLength(1)
      const label = labels[0]
      expect(label.children).toHaveLength(2)
      expect(label.children[0].className).toBe('node-type')
      expect(label.children[1].className).toBe('node-name')
      expect(label.children[0].textContent).toBe(n.type)
      expect(label.children[1].textContent).toBe(n.name || n.id)
    }
  })
})

describe('Show results (46.3)', () => {
  const counts = () => ({
    cards: document.querySelectorAll('.node-result').length,
    labels: Array.from(document.querySelectorAll('text.pipe-label')).map((t) => t.textContent),
    arrows: document.querySelectorAll('[data-testid^="pipe-arrow-"]').length,
    outlines: document.querySelectorAll('.error, .warning').length,
  })

  it('hides and restores all result text, leaving arrows and outlines alone', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const on = counts()
    expect(on.cards).toBeGreaterThan(0)
    expect(on.labels.length).toBeGreaterThan(0)
    expect(on.arrows).toBeGreaterThan(0)
    act(() => usePrefs.getState().setPref('showResults', false))
    const off = counts()
    expect(off.cards).toBe(0)
    expect(document.querySelectorAll('text.pipe-label')).toHaveLength(0)
    expect(off.arrows).toBe(on.arrows)
    expect(off.outlines).toBe(on.outlines)
    act(() => usePrefs.getState().setPref('showResults', true))
    expect(counts()).toEqual(on)
  })

  it('keeps result, doc and history references and writes no drawing', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    window.localStorage.removeItem('fluid.drawing.v2')
    const { result, doc, history } = st()
    act(() => usePrefs.getState().setPref('showResults', false))
    act(() => usePrefs.getState().setPref('showResults', true))
    expect(st().result).toBe(result)
    expect(st().doc).toBe(doc)
    expect(st().history).toBe(history)
    expect(window.localStorage.getItem('fluid.drawing.v2')).toBeNull()
  })

  it('Ctrl+Z after a toggle undoes the edit, not the toggle', async () => {
    render(<Canvas />)
    await screen.findByTestId('pipe-layer')
    const before = st().doc
    const id = AC5.components[0].id
    act(() => st().rename(id, 'Renamed'))
    expect(st().doc).not.toBe(before)
    act(() => usePrefs.getState().setPref('showResults', false))
    const canvas = screen.getByTestId('canvas')
    canvas.focus()
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    expect(st().doc).toBe(before)
    expect(usePrefs.getState().showResults).toBe(false)
  })
})
