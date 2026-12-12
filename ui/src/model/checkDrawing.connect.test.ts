// V2.1.1-T9 (PLAN 70.3.2): `parseDrawing` runs the geometric pass on load. Checked by
// removing `connectByGeometry` from `checkDrawing.ts`: both tests must fail.
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'

const P = (x: number, y: number) => ({ x, y })
const boiler = { id: 'B1', type: 'boiler', position: P(10, 10), parameters: { supply_temp_f: 180 } }
const chiller = { id: 'CH1', type: 'chiller', position: P(10, 10), parameters: { supply_temp_f: 44 } }
const v3 = (over: Record<string, unknown>): unknown => ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [], ...over })

describe('parseDrawing runs the geometric pass (70.3.2)', () => {
  it('an open end exactly on one matching connector loads with that reference', () => {
    const r = parseDrawing(v3({ components: [boiler], pipes: [{ id: 'P1', route: [P(12, 10), P(12, 4)] }] }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.doc.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    expect(r.doc.pipes[0].b).toBeUndefined()
  })

  it('a cross-network reference whose route end lies on nothing loads with that end open', () => {
    // A duct end naming a chiller port: G3 skips ends on the other network, geometry says nothing is there.
    const duct = { id: 'D1', a: { id: 'CH1', port: 'out' }, route: [P(30, 30), P(30, 36)] }
    const r = parseDrawing(v3({ components: [chiller], ducts: [duct] }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.doc.ducts?.[0].a).toBeUndefined()
    expect(r.doc.ducts?.[0].route).toEqual(duct.route)
  })
})
