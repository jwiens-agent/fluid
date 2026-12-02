import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serialize } from '../model/serialize'
import { useFluidStore } from '../store'
import { DrawingMenu, NEW_DRAWING_CONFIRM } from './DrawingMenu'
import { AUTOSAVE_DEBOUNCE_MS, STORAGE_KEY, usePersistence } from './persistence'

function Harness() {
  usePersistence()
  return <DrawingMenu />
}

const GOOD = {
  version: 1,
  components: [
    { id: 'boiler1', type: 'boiler', position: { x: 40, y: 60 }, parameters: { supply_temp_f: 180 } },
    {
      id: 'coil1',
      type: 'coil',
      name: 'AHU',
      position: { x: 240, y: 60 },
      parameters: { load_btu_hr: 100000, dt_f: 20, mode: 'heating' },
    },
  ],
  nodes: [],
  pipes: [{ id: 'pipe1', from: { id: 'boiler1', port: 'out' }, to: { id: 'coil1', port: 'in' } }],
}

const stored = () => window.localStorage.getItem(STORAGE_KEY)

beforeEach(() => {
  window.localStorage.clear()
  useFluidStore.getState().clearDrawing()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('load on start', () => {
  it('loads a valid stored drawing into the store without rewriting it', () => {
    const raw = JSON.stringify(GOOD)
    window.localStorage.setItem(STORAGE_KEY, raw)
    render(<Harness />)
    const { nodes, edges } = useFluidStore.getState()
    expect(nodes.map((n) => n.id)).toEqual(['boiler1', 'coil1'])
    expect(edges.map((e) => e.id)).toEqual(['pipe1'])
    expect(serialize(nodes, edges)).toEqual(GOOD)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(stored()).toBe(raw)
  })

  it('starts empty with no notice and writes nothing when storage is empty', () => {
    render(<Harness />)
    expect(useFluidStore.getState().nodes).toEqual([])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(stored()).toBeNull()
  })
})

describe('corrupted data', () => {
  const cases: [string, string][] = [
    ['unparseable JSON', '{not json'],
    ['schema-invalid document', JSON.stringify({ version: 1, components: 'x', nodes: [], pipes: [] })],
    ['version 2', JSON.stringify({ ...GOOD, version: 2 })],
  ]
  it.each(cases)('%s: starts empty, shows a notice, leaves storage untouched', async (_n, raw) => {
    vi.useFakeTimers()
    window.localStorage.setItem(STORAGE_KEY, raw)
    useFluidStore.getState().addJunction({ x: 0, y: 0 }) // stale state must be cleared
    render(<Harness />)
    expect(useFluidStore.getState().nodes).toEqual([])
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
      useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    expect(JSON.parse(stored()!).components).toHaveLength(1)
  })
})

describe('autosave', () => {
  it('saves serialize() 500 ms after a change, debounced', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
    })
    act(() => {
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 1)
    })
    expect(stored()).toBeNull()
    // a second change restarts the window
    act(() => {
      useFluidStore.getState().addJunction({ x: 20, y: 20 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS - 1)
    })
    expect(stored()).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    const { nodes, edges } = useFluidStore.getState()
    expect(JSON.parse(stored()!)).toEqual(serialize(nodes, edges))
    expect(JSON.parse(stored()!).nodes).toHaveLength(1)
  })

  it('does not save for selection-only changes', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    window.localStorage.removeItem(STORAGE_KEY)
    act(() => {
      useFluidStore.getState().select('boiler1')
      vi.advanceTimersByTime(2000)
    })
    expect(stored()).toBeNull()
  })

  it('flushes a pending save on pagehide', () => {
    vi.useFakeTimers()
    render(<Harness />)
    act(() => {
      useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
    })
    expect(stored()).toBeNull()
    window.dispatchEvent(new Event('pagehide'))
    expect(JSON.parse(stored()!).components).toHaveLength(1)
  })

  it('round trip: a saved drawing is restored by a fresh mount (reload)', () => {
    vi.useFakeTimers()
    const first = render(<Harness />)
    act(() => {
      useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
      useFluidStore.getState().addComponent('coil', { x: 200, y: 0 })
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    const before = serialize(useFluidStore.getState().nodes, useFluidStore.getState().edges)
    first.unmount()
    useFluidStore.getState().clearDrawing()
    render(<Harness />)
    const s = useFluidStore.getState()
    expect(serialize(s.nodes, s.edges)).toEqual(before)
  })

  it('survives a failing localStorage.setItem', () => {
    vi.useFakeTimers()
    render(<Harness />)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() =>
      act(() => {
        useFluidStore.getState().addComponent('boiler', { x: 0, y: 0 })
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
      }),
    ).not.toThrow()
  })
})

describe('New drawing', () => {
  async function setup() {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(GOOD))
    render(<Harness />)
    return userEvent.setup()
  }

  it('does nothing when the confirmation is declined', async () => {
    const user = await setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getByRole('button', { name: 'New drawing' }))
    expect(confirm).toHaveBeenCalledWith(NEW_DRAWING_CONFIRM)
    expect(useFluidStore.getState().nodes).toHaveLength(2)
    expect(JSON.parse(stored()!)).toEqual(GOOD)
  })

  it('clears the drawing and saves the empty drawing when confirmed', async () => {
    const user = await setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: 'New drawing' }))
    expect(useFluidStore.getState().nodes).toEqual([])
    expect(JSON.parse(stored()!)).toEqual({ version: 1, components: [], nodes: [], pipes: [] })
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
