// V2.1.1-T5 (R26.3, acceptance criterion 2): a coil's Water layout (`connectors`) and Airside layout
// (`airside.connectors`) change independently and survive save and reload.
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from '../inspector/Inspector'
import { layoutOf } from '../model/connectors'
import type { CoilComponent, SystemDescription } from '../model/schema'
import { EMPTY_DOC, selectViewDoc, useFluidStore } from '../store'
import { drawingFileText, openDrawingFile } from './fileio'
import { AUTOSAVE_DEBOUNCE_MS, STORAGE_KEY, readStoredDrawing, usePersistence } from './persistence'

const st = () => useFluidStore.getState()

function Harness() {
  usePersistence()
  return null
}

function airDoc(): SystemDescription {
  return {
    ...EMPTY_DOC,
    components: [
      {
        id: 'C1',
        type: 'coil',
        position: { x: 10, y: 10 },
        airside: { position: { x: 10, y: 30 } },
        parameters: {
          coil_type: 'air_side',
          mode: 'cooling',
          leaving_air_temp_f: 55,
          nominal: {
            capacity_btu_hr: 24000,
            water_gpm: 4.8,
            air_cfm: 800,
            entering_water_temp_f: 44,
            entering_air_temp_f: 78,
          },
          configuration: 'counter_flow',
          r_nominal: 2 / 3,
          n_w: 0.85,
          n_a: 0.8,
        },
      },
    ],
  }
}

const coil = (): CoilComponent => st().doc.components.find((c) => c.id === 'C1') as CoilComponent
const waterLayout = () => layoutOf(coil())
const airLayout = () => layoutOf({ connectors: coil().airside.connectors })

beforeEach(() => {
  window.localStorage.clear()
  st().setView('water')
  st().resetDocument(airDoc())
  st().setSelection([])
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Water layout vertical, Airside layout `top` switched: two different layouts through the store. */
function setBoth() {
  act(() => {
    st().setView('water')
    st().setConnectorLayout(['C1'], { sides: 'top-bottom' })
    st().setView('airside')
    st().setConnectorLayout(['C1'], { sides: 'top' })
    st().setConnectorLayout(['C1'], { switched: true })
    st().setView('water')
  })
}

describe('a coil has one layout per view (R26.3)', () => {
  it('a Water change leaves the Airside layout alone', () => {
    act(() => st().setConnectorLayout(['C1'], { sides: 'top-bottom' }))
    expect(waterLayout()).toEqual({ sides: 'top-bottom', switched: false })
    expect(coil().airside.connectors).toBeUndefined()
  })

  it('an Airside change leaves the Water layout alone', () => {
    act(() => {
      st().setView('airside')
      st().setConnectorLayout(['C1'], { sides: 'right' })
    })
    expect(airLayout()).toEqual({ sides: 'right', switched: false })
    expect(coil().connectors).toBeUndefined()
  })

  it('both layouts differ after changes in each view', () => {
    setBoth()
    expect(waterLayout()).toEqual({ sides: 'top-bottom', switched: false })
    expect(airLayout()).toEqual({ sides: 'top', switched: true })
  })

  it('a layout change in one view does not move the coil position in the other', () => {
    setBoth()
    expect(coil().position).toEqual({ x: 10, y: 10 })
    expect(coil().airside.position).toEqual({ x: 10, y: 30 })
  })

  it('the Inspector shows the layout of the shown view', async () => {
    setBoth()
    act(() => st().setSelection(['C1']))
    const r = render(<Inspector />)
    const checkedIn = () =>
      within(screen.getByRole('group', { name: 'Connectors' }))
        .getAllByRole('radio')
        .filter((b) => b.getAttribute('aria-checked') === 'true')
        .map((b) => b.getAttribute('aria-label'))
    expect(checkedIn()).toContain('Vertical')
    expect(within(screen.getByRole('group', { name: 'Connectors' })).getByLabelText('Switch in/out')).not.toBeChecked()
    r.unmount()
    act(() => {
      st().setView('airside')
      st().setSelection(['C1'])
    })
    render(<Inspector />)
    expect(checkedIn()).toContain('Top')
    expect(within(screen.getByRole('group', { name: 'Connectors' })).getByLabelText('Switch in/out')).toBeChecked()
  })

  it('a click in the Airside Inspector changes only the Airside layout, in one undo step', async () => {
    act(() => {
      st().setView('airside')
      st().setSelection(['C1'])
    })
    render(<Inspector />)
    const user = userEvent.setup()
    const before = st().history.past.length
    await user.click(within(screen.getByRole('group', { name: 'Connectors' })).getByRole('radio', { name: 'Vertical' }))
    expect(st().history.past.length).toBe(before + 1)
    expect(airLayout().sides).toBe('top-bottom')
    expect(coil().connectors).toBeUndefined()
    act(() => st().undo())
    expect(coil().airside.connectors).toBeUndefined()
  })

  it('the shown view document holds the layout of that view', () => {
    setBoth()
    const water = selectViewDoc(st()).components.find((c) => c.id === 'C1')!
    expect(layoutOf(water)).toEqual({ sides: 'top-bottom', switched: false })
    act(() => st().setView('airside'))
    const air = selectViewDoc(st()).components.find((c) => c.id === 'C1')!
    expect(layoutOf(air)).toEqual({ sides: 'top', switched: true })
  })
})

describe('both layouts survive save and reload', () => {
  it('Save to file -> Open file: JSON.stringify equality, both layouts intact', async () => {
    setBoth()
    const doc = st().doc
    const text = drawingFileText()
    st().resetDocument(EMPTY_DOC)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const res = await openDrawingFile(new File([text], 'coil.json', { type: 'application/json' }))
    expect(res.status).toBe('loaded')
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(doc))
    expect(waterLayout()).toEqual({ sides: 'top-bottom', switched: false })
    expect(airLayout()).toEqual({ sides: 'top', switched: true })
    expect(drawingFileText()).toBe(text)
  })

  it('autosave -> reload: JSON.stringify equality, both layouts intact', () => {
    vi.useFakeTimers()
    setBoth()
    const doc = st().doc
    const first = render(<Harness />)
    act(() => {
      st().loadDocument(doc)
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(doc))
    first.unmount()
    st().resetDocument(EMPTY_DOC)
    expect(readStoredDrawing().status).toBe('loaded')
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(doc))
    expect(waterLayout().sides).toBe('top-bottom')
    expect(airLayout()).toEqual({ sides: 'top', switched: true })
  })

  it('after reload, a Water change still leaves the Airside layout alone', async () => {
    setBoth()
    const text = drawingFileText()
    st().resetDocument(EMPTY_DOC)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await openDrawingFile(new File([text], 'coil.json', { type: 'application/json' }))
    act(() => {
      st().setView('water')
      st().setConnectorLayout(['C1'], { sides: 'left-right' })
    })
    expect(waterLayout()).toEqual({ sides: 'left-right', switched: false })
    expect(airLayout()).toEqual({ sides: 'top', switched: true })
  })
})
