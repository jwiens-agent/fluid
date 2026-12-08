import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { migrateV2 } from '../model/migrate'
import { EMPTY_DOC, useFluidStore } from '../store'
import { DrawingMenu, NEW_DRAWING_CONFIRM } from './DrawingMenu'
import { AUTOSAVE_DEBOUNCE_MS, STORAGE_KEY, usePersistence } from './persistence'

function Harness() {
  usePersistence()
  return <DrawingMenu />
}

const GOOD = {
  version: 3,
  components: [
    {
      id: 'B1',
      type: 'boiler',
      position: { x: 4, y: 5 },
      parameters: { supply_temp_f: 180 },
    },
    {
      id: 'C1',
      type: 'coil',
      name: 'AHU',
      color: '#0090ff',
      position: { x: 20, y: 5 },
      airside: { position: { x: 20, y: 5 } },
      parameters: { coil_type: 'direct_load', load_btu_hr: 100000, dt_f: 20, mode: 'heating' },
    },
  ],
  nodes: [],
  pipes: [
    {
      id: 'P1',
      a: { id: 'B1', port: 'out' },
      b: { id: 'C1', port: 'in' },
      route: [
        { x: 6, y: 5 },
        { x: 18, y: 5 },
      ],
    },
  ],
  rooms: [],
  duct_nodes: [],
  ducts: [],
}

const st = () => useFluidStore.getState()
const stored = () => window.localStorage.getItem(STORAGE_KEY)

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('storage key', () => {
  it('is fluid.drawing.v3, with the v2 and v1 keys as read-only fallbacks', () => {
    expect(STORAGE_KEY).toBe('fluid.drawing.v3')
    window.localStorage.setItem(
      'fluid.drawing.v1',
      '{"version":1,"components":[],"nodes":[],"pipes":[]}',
    )
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(EMPTY_DOC))
    expect(window.localStorage.getItem('fluid.drawing.v1')).toBe(
      '{"version":1,"components":[],"nodes":[],"pipes":[]}',
    )
    expect(stored()).toBeNull()
  })
})

describe('load on start', () => {
  it('loads a valid stored drawing into the store without rewriting it, with an empty history', () => {
    const raw = JSON.stringify(GOOD)
    window.localStorage.setItem(STORAGE_KEY, raw)
    render(<Harness />)
    expect(st().doc).toEqual(GOOD)
    expect(st().history).toEqual({ past: [], future: [], coalesceKey: null })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(stored()).toBe(raw)
  })

  it('starts empty with no notice and writes nothing when storage is empty', () => {
    render(<Harness />)
    expect(st().doc).toEqual(EMPTY_DOC)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(stored()).toBeNull()
  })

  it('a stale document in the store is replaced by the stored one (and history is emptied)', () => {
    st().addObject('junction', { x: 1, y: 1 })
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(GOOD))
    render(<Harness />)
    expect(st().doc.nodes).toEqual([])
    expect(st().history.past).toEqual([])
  })
})

describe('corrupted data', () => {
  const cases: [string, string][] = [
    ['unparseable JSON', '{not json'],
    [
      'schema-invalid document',
      JSON.stringify({ version: 3, components: 'x', nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] }),
    ],
    ['unsupported version', JSON.stringify({ ...GOOD, version: 4 })],
    [
      'a route that does not start at its connector',
      JSON.stringify({
        ...GOOD,
        pipes: [
          {
            ...GOOD.pipes[0],
            route: [
              { x: 0, y: 0 },
              { x: 18, y: 0 },
              { x: 18, y: 5 },
            ],
          },
        ],
      }),
    ],
    [
      'a diagonal segment',
      JSON.stringify({
        ...GOOD,
        pipes: [
          {
            ...GOOD.pipes[0],
            route: [
              { x: 6, y: 5 },
              { x: 18, y: 6 },
            ],
          },
        ],
      }),
    ],
    [
      'a dangling pipe end',
      JSON.stringify({
        ...GOOD,
        pipes: [{ ...GOOD.pipes[0], b: { id: 'Z9', port: 'in' } }],
      }),
    ],
    [
      'a fractional position',
      JSON.stringify({
        ...GOOD,
        components: [{ ...GOOD.components[0], position: { x: 4.5, y: 5 } }, GOOD.components[1]],
      }),
    ],
    ['an array', '[]'],
    ['null', 'null'],
  ]
  it.each(cases)('%s: starts empty, shows a notice, leaves storage untouched', (_n, raw) => {
    vi.useFakeTimers()
    window.localStorage.setItem(STORAGE_KEY, raw)
    st().addObject('junction', { x: 1, y: 1 }) // stale state must be cleared
    render(<Harness />)
    expect(st().doc).toEqual(EMPTY_DOC)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(stored()).toBe(raw)
  })

  it('the notice is dismissible, and the first edit overwrites the stored value', () => {
    vi.useFakeTimers()
    window.localStorage.setItem(STORAGE_KEY, '{bad')
    render(<Harness />)
    act(() => {
      screen.getByRole('button', { name: 'Dismiss' }).click()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(stored()).toBe('{bad')
    act(() => {
      st().addObject('boiler', { x: 0, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    expect(JSON.parse(stored()!).components).toHaveLength(1)
  })
})

describe('autosave', () => {
  it('saves JSON.stringify(doc) 500 ms after a change, debounced', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      st().addObject('boiler', { x: 0, y: 0 })
    })
    act(() => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 1)
    })
    expect(stored()).toBeNull()
    // a second change restarts the window
    act(() => {
      st().addObject('junction', { x: 2, y: 2 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 1)
    })
    expect(stored()).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(stored()).toBe(JSON.stringify(st().doc))
    expect(JSON.parse(stored()!).nodes).toHaveLength(1)
    expect(JSON.parse(stored()!).version).toBe(3)
  })

  it('does not save for selection-only changes', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      st().addObject('boiler', { x: 0, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    window.localStorage.removeItem(STORAGE_KEY)
    act(() => {
      st().select('B1')
      st().setTool({ kind: 'pipe', draft: null })
      st().setPointer({ x: 3, y: 3 })
      vi.advanceTimersByTime(2000)
    })
    expect(stored()).toBeNull()
  })

  it('saves after undo (the document changed back)', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      st().addObject('boiler', { x: 0, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    act(() => {
      st().undo()
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    expect(JSON.parse(stored()!).components).toEqual([])
  })

  it('flushes a pending save on pagehide', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      st().addObject('boiler', { x: 0, y: 0 })
    })
    expect(stored()).toBeNull()
    window.dispatchEvent(new Event('pagehide'))
    expect(JSON.parse(stored()!).components).toHaveLength(1)
  })

  it('round trip: a saved drawing is restored by a fresh mount (reload)', () => {
    vi.useFakeTimers()
    const first = render(<Harness />)
    act(() => {
      st().addObject('boiler', { x: 0, y: 0 })
      st().addObject('coil', { x: 10, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    const before = JSON.stringify(st().doc)
    first.unmount()
    st().resetDocument(EMPTY_DOC)
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(before)
  })

  it('survives a failing localStorage.setItem', () => {
    vi.useFakeTimers()
    render(<Harness />)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() =>
      act(() => {
        st().addObject('boiler', { x: 0, y: 0 })
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
      }),
    ).not.toThrow()
  })
})

describe('P2-8c: byte-identical reload (browser storage part)', () => {
  const dir = `${process.cwd()}/../schema/examples/v2/valid`
  it('ac5-bent: stored string → load → JSON.stringify(doc) is the identical string', () => {
    const raw = JSON.stringify(migrateV2(JSON.parse(readFileSync(`${dir}/ac5-bent.json`, 'utf8'))))
    window.localStorage.setItem(STORAGE_KEY, raw)
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(raw)
    expect(stored()).toBe(raw)
  })

  it('ac5-bent: a stored drawing survives edit → autosave → reload byte for byte', () => {
    vi.useFakeTimers()
    const raw = JSON.stringify(migrateV2(JSON.parse(readFileSync(`${dir}/ac5-bent.json`, 'utf8'))))
    window.localStorage.setItem(STORAGE_KEY, raw)
    const first = render(<Harness />)
    act(() => {
      st().updateParameters('C1', { load_btu_hr: 61000 })
      st().setColor(['P1'], '#8e4ec6')
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    const saved = stored()!
    expect(saved).toBe(JSON.stringify(st().doc))
    first.unmount()
    st().resetDocument(EMPTY_DOC)
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(saved)
  })
})

describe('New drawing', () => {
  function setup() {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(GOOD))
    render(<Harness />)
    return userEvent.setup()
  }

  it('does nothing when the confirmation is declined', async () => {
    const user = setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getByRole('button', { name: 'New drawing' }))
    expect(confirm).toHaveBeenCalledWith(NEW_DRAWING_CONFIRM)
    expect(st().doc.components).toHaveLength(2)
    expect(JSON.parse(stored()!)).toEqual(GOOD)
  })

  it('clears the drawing (undoable) and saves the empty drawing when confirmed', async () => {
    const user = setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'New drawing' }))
    expect(st().doc.components).toEqual([])
    expect(JSON.parse(stored()!)).toEqual({
      version: 3,
      components: [],
      nodes: [],
      pipes: [],
      rooms: [],
      duct_nodes: [],
      ducts: [],
    })
    act(() => st().undo())
    expect(st().doc.components).toHaveLength(2)
  })

  it('also clears the corrupted-data notice', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'oops')
    render(<Harness />)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await userEvent.setup().click(screen.getByRole('button', { name: 'New drawing' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(JSON.parse(stored()!).components).toEqual([])
  })
})
