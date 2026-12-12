// Tester check (V2.1-T9 AC1): an Airside move of a coil survives the lens and
// the whole drawing still parses; a Water view doc is the document's own arrays.
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import type { SystemDescription } from './schema'
import { defaultAirSideParameters } from './defaults'
import { applyViewDoc, viewDoc } from './views'

const doc = {
  version: 3,
  components: [
    { id: 'B1', type: 'boiler', position: { x: 2, y: 2 }, parameters: { supply_temp_f: 180 } },
    {
      id: 'C1',
      type: 'coil',
      position: { x: 10, y: 2 },
      airside: { position: { x: 10, y: 2 } },
      parameters: defaultAirSideParameters('cooling'), // V2.1.1-T1: the Airside view shows Air side coils only
    },
  ],
} as unknown as SystemDescription

describe('tester: lens round trip', () => {
  it('moving a coil in Airside changes only airside.position and still parses', () => {
    const v = viewDoc(doc, 'airside')
    const edited = {
      ...v,
      components: v.components.map((c) => (c.id === 'C1' ? { ...c, position: { x: 20, y: 7 } } : c)),
    }
    const next = applyViewDoc(doc, 'airside', edited as typeof v)
    const c1 = next.components.find((c) => c.id === 'C1') as { position: unknown; airside: { position: unknown } }
    expect(c1.position).toEqual({ x: 10, y: 2 })
    expect(c1.airside.position).toEqual({ x: 20, y: 7 })
    expect(() => parseDrawing(JSON.stringify(next))).not.toThrow()
  })
  it('Water view doc shares the document arrays', () => {
    expect(viewDoc(doc, 'water').components).toBe(doc.components)
  })
})
