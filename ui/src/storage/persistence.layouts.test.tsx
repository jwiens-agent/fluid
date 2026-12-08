// P3-6 persistence: all 12 connector layouts survive Save to file -> Open file,
// autosave -> reload, and copy -> paste.
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDrawing } from '../model/checkDrawing'
import { copyComponents, pasteComponents } from '../model/clipboard'
import { CONNECTOR_SIDES, layoutOf } from '../model/connectors'
import { setConnectorLayout } from '../model/layout'
import { makeComponent } from '../model/ops'
import type { SystemDescription } from '../model/schema'
import { EMPTY_DOC, useFluidStore } from '../store'
import { drawingFileText, openDrawingFile } from './fileio'
import { AUTOSAVE_DEBOUNCE_MS, STORAGE_KEY, readStoredDrawing, usePersistence } from './persistence'

const st = () => useFluidStore.getState()

function Harness() {
  usePersistence()
  return null
}

const LAYOUTS = CONNECTOR_SIDES.flatMap((sides) => [false, true].map((switched) => ({ sides, switched })))

/** One coil per layout, every layout reached through `setConnectorLayout` calls. */
function buildDoc(): SystemDescription {
  let doc: SystemDescription = {
    version: 3,
    components: LAYOUTS.map((_, i) =>
      makeComponent({
        id: `C${i + 1}`,
        type: 'coil',
        position: { x: i * 10, y: 0 },
        parameters: { coil_type: 'direct_load', load_btu_hr: 10000, dt_f: 20, mode: 'heating' },
      }),
    ),
    nodes: [],
    pipes: [],
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }
  LAYOUTS.forEach((l, i) => {
    doc = setConnectorLayout(doc, [`C${i + 1}`], { sides: l.sides }).doc
    doc = setConnectorLayout(doc, [`C${i + 1}`], { switched: l.switched }).doc
  })
  return doc
}

beforeEach(() => {
  window.localStorage.clear()
  st().resetDocument(EMPTY_DOC)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a document with all 12 layouts', () => {
  it('really contains 12 distinct layouts and passes parseDrawing unchanged', () => {
    const doc = buildDoc()
    expect(doc.components.map((c) => layoutOf(c))).toEqual(LAYOUTS)
    // The default layout has no connectors key; switched is only written when true.
    expect(doc.components.filter((c) => !('connectors' in c))).toHaveLength(1)
    expect(doc.components.filter((c) => c.connectors?.switched === true)).toHaveLength(6)
    expect(doc.components.filter((c) => c.connectors && !('switched' in c.connectors))).toHaveLength(5)
    const r = parseDrawing(JSON.parse(JSON.stringify(doc)))
    expect(r.ok).toBe(true)
    if (r.ok) expect(JSON.stringify(r.doc)).toBe(JSON.stringify(doc))
  })

  it('Save to file -> Open file gives JSON.stringify equality', async () => {
    const doc = buildDoc()
    st().resetDocument(doc)
    const text = drawingFileText()
    st().resetDocument(EMPTY_DOC)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const res = await openDrawingFile(new File([text], 'layouts.json', { type: 'application/json' }))
    expect(res.status).toBe('loaded')
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(doc))
    expect(drawingFileText()).toBe(text)
  })

  it('autosave -> reload gives JSON.stringify equality', () => {
    vi.useFakeTimers()
    const doc = buildDoc()
    const first = render(<Harness />)
    act(() => {
      st().loadDocument(doc)
      vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS)
    })
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(doc))
    first.unmount()
    st().resetDocument(EMPTY_DOC)
    const read = readStoredDrawing()
    expect(read.status).toBe('loaded')
    render(<Harness />)
    expect(JSON.stringify(st().doc)).toBe(JSON.stringify(doc))
  })

  it('copy -> paste keeps every layout', () => {
    const doc = buildDoc()
    const clip = copyComponents(doc, doc.components.map((c) => c.id))!
    const r = pasteComponents(doc, clip, { x: 500, y: 100 })!
    expect(r.ids).toHaveLength(12)
    const pasted = r.doc.components.slice(12)
    expect(pasted.map((c) => layoutOf(c))).toEqual(LAYOUTS)
    expect(pasted.map((c) => JSON.stringify(c.connectors))).toEqual(
      doc.components.map((c) => JSON.stringify(c.connectors)),
    )
    expect(parseDrawing(JSON.parse(JSON.stringify(r.doc))).ok).toBe(true)
  })
})
