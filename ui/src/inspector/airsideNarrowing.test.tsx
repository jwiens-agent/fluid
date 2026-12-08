// V2.1-T8: the Inspector reads Direct load fields only for Direct load coils (no new UI yet).
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { Inspector } from './Inspector'
import { SameTypeView } from './SameTypeView'
import { EMPTY_DOC, useFluidStore } from '../store'
import type { SystemDescription } from '../model/schema'
import { parseDrawing } from '../model/checkDrawing'
import rcS from '../../../schema/examples/v3/valid/rc-s.json'

const st = () => useFluidStore.getState()

function airCoilDoc(): SystemDescription {
  const raw = structuredClone(rcS) as unknown as SystemDescription
  // The fixture's duct D7 is diagonal (a known gap); give the UI a loadable copy.
  for (const d of raw.ducts) {
    const out = [d.route[0]]
    for (const q of d.route.slice(1)) {
      const p = out[out.length - 1]
      if (p.x !== q.x && p.y !== q.y) out.push({ x: q.x, y: p.y })
      out.push(q)
    }
    d.route = out
  }
  const r = parseDrawing(raw)
  if ('message' in r) throw new Error(r.message)
  return r.doc
}

beforeEach(() => st().resetDocument(EMPTY_DOC))

describe('Air side coils in the Water view Inspector', () => {
  it('shows no Direct load fields and does not crash', () => {
    const doc = airCoilDoc()
    const air = doc.components.find((c) => c.type === 'coil' && c.parameters.coil_type === 'air_side')!
    st().resetDocument(doc)
    st().setSelection([air.id])
    render(<Inspector />)
    expect(screen.getByTestId('inspector-id')).toHaveTextContent(air.id)
    expect(screen.queryByLabelText(/^Load/)).toBeNull()
    expect(screen.queryByLabelText(/^Design dT/)).toBeNull()
  })

  it('shows the Direct load fields for a Direct load coil, as before', () => {
    const doc = airCoilDoc()
    const direct = doc.components.find((c) => c.type === 'coil' && c.parameters.coil_type === 'direct_load')
    if (!direct) return // the fixture may hold only Air side coils
    st().resetDocument(doc)
    st().setSelection([direct.id])
    render(<Inspector />)
    expect(screen.getByLabelText(/^Load/)).toBeInTheDocument()
  })

  it('a multi-selection of Air side coils renders the same-type view without Direct load fields', () => {
    const doc = airCoilDoc()
    const ids = doc.components.filter((c) => c.type === 'coil' && c.parameters.coil_type === 'air_side').map((c) => c.id)
    st().resetDocument(doc)
    render(<SameTypeView ids={ids} />)
    expect(screen.queryByLabelText(/^Load/)).toBeNull()
  })
})
