// P2-T9 AC4: the JSON view is `doc` and updates live.
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { JsonView } from './JsonView'
import { parseDrawing } from '../model/checkDrawing'
import { EMPTY_DOC, useFluidStore } from '../store'

const st = () => useFluidStore.getState()
const expected = () => JSON.stringify(st().doc, null, 2)
const shown = () => screen.getByTestId('json-output').textContent

beforeEach(() => {
  st().resetDocument(EMPTY_DOC)
})

describe('JsonView', () => {
  it('renders the v2 document of an empty drawing', () => {
    render(<JsonView />)
    expect(shown()).toBe(expected())
    expect(JSON.parse(shown()!)).toEqual({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] })
  })

  it('renders exactly doc, including routes, colours and open ends', () => {
    const r = parseDrawing(
      JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/ac5-bent.json`, 'utf8')),
    )
    if ('message' in r) throw new Error(r.message)
    st().resetDocument(r.doc)
    render(<JsonView />)
    expect(shown()).toBe(JSON.stringify(r.doc, null, 2))
    expect(shown()).toContain('"route"')
    expect(shown()).toContain('"color": "#e5484d"')
  })

  it('updates live after store actions, undo and redo', () => {
    const boiler = st().addObject('boiler', { x: 5, y: 5 })
    const coil = st().addObject('coil', { x: 25, y: 5 })
    st().setCoilType([coil], 'direct_load') // V2.1.1-T1: a new coil is Air side (R25.1)
    render(<JsonView />)
    expect(shown()).toBe(expected())
    act(() => st().updateParameters(coil, { load_btu_hr: 42000 }))
    expect(shown()).toContain('42000')
    expect(shown()).toBe(expected())
    act(() => {
      st().rename(coil, 'AHU-1')
      st().setColor([boiler], '#8e4ec6')
    })
    expect(shown()).toContain('AHU-1')
    expect(shown()).toContain('#8e4ec6')
    expect(shown()).toBe(expected())
    act(() => st().undo())
    expect(shown()).not.toContain('#8e4ec6')
    expect(shown()).toBe(expected())
    act(() => st().redo())
    expect(shown()).toContain('#8e4ec6')
    act(() => {
      st().setSelection([coil])
      st().deleteSelection()
    })
    expect(shown()).toBe(expected())
    expect(shown()).not.toContain('AHU-1')
  })

  it('does not change for selection-only actions', () => {
    st().addObject('boiler', { x: 5, y: 5 })
    render(<JsonView />)
    const before = shown()
    act(() => st().select('B1'))
    expect(shown()).toBe(before)
  })

  it('copies the JSON text', async () => {
    const user = userEvent.setup()
    st().addObject('chiller', { x: 0, y: 0 })
    render(<JsonView />)
    const spy = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(spy).toHaveBeenCalledWith(expected())
    expect(screen.getByRole('status')).toHaveTextContent('Copied')
  })
})
