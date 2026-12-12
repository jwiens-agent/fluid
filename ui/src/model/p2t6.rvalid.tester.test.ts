import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { addObject, updateParameters, rename, setColor, deleteObjects, setCoilType } from './ops'
import { pasteComponents, copyComponents } from './clipboard'
import type { SystemDescription } from './schema'

const empty = (): SystemDescription => ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] }) as unknown as SystemDescription
const ok = (d: SystemDescription) => parseDrawing(JSON.parse(JSON.stringify(d))).ok

describe('R-VALID independent re-verification (tester)', () => {
  it('addObject: control accepted and refusal null at all four edges, junction and coil', () => {
    for (const kind of ['junction', 'coil'] as const) {
      for (const [x, y] of [[1e6, 0], [-1e6, 0], [0, 1e6], [0, -1e6]]) {
        const r = addObject(empty(), kind, { x, y })
        expect(r).not.toBeNull()
        expect(ok(r!.doc)).toBe(true)
      }
      for (const [x, y] of [[1e6 + 1, 0], [-1e6 - 1, 0], [0, 1e6 + 1], [0, -1e6 - 1]]) {
        expect(addObject(empty(), kind, { x, y })).toBeNull()
      }
    }
  })

  it('updateParameters: refusals return the same reference; controls apply and stay valid', () => {
    const boiler = addObject(empty(), 'boiler', { x: 0, y: 0 })!
    const coil = addObject(boiler.doc, 'coil', { x: 50, y: 0 })!
    const d = setCoilType(coil.doc, ['C1'], 'direct_load') // V2.1.1-T1: a new coil is Air side
    const cases: [Record<string, unknown>, boolean][] = [
      [{ supply_temp_f: 32 }, true],
      [{ supply_temp_f: 250 }, true],
      [{ supply_temp_f: 31.99 }, false],
      [{ supply_temp_f: 251 }, false],
      [{ dt_f: 0.01 }, true],
      [{ dt_f: 0 }, false],
      [{ dt_f: -1 }, false],
      [{ load_btu_hr: 0 }, false],
      [{ load_btu_hr: Infinity }, false],
      [{ load_btu_hr: NaN }, false],
      [{ load_btu_hr: '5' }, false],
    ]
    for (const [patch, accepted] of cases) {
      const id = 'supply_temp_f' in patch ? boiler.id : coil.id
      const r = updateParameters(d, id, patch as never)
      if (accepted) {
        expect(r).not.toBe(d)
        expect(ok(r)).toBe(true)
      } else {
        expect(r).toBe(d)
      }
    }
  })

  it('rename, setColor, deleteObjects keep validity; astral names counted by code point', () => {
    const base = addObject(empty(), 'coil', { x: 0, y: 0 })!
    const r = rename(base.doc, base.id, '😀'.repeat(64))
    expect(r).not.toBe(base.doc)
    expect(ok(r)).toBe(true)
    expect(rename(base.doc, base.id, '😀'.repeat(65))).toBe(base.doc)
    const c = setColor(base.doc, [base.id], '#aabbcc')
    expect(ok(c)).toBe(true)
    expect(setColor(base.doc, [base.id], 'red' as never)).toBe(base.doc)
    expect(ok(deleteObjects(c, [base.id]))).toBe(true)
  })

  it('paste near the edge is refused whole; ids are not consumed', () => {
    const a0 = addObject(empty(), 'coil', { x: 0, y: 0 })!
    const a1 = addObject(a0.doc, 'coil', { x: 20, y: 20 })!
    const doc = a1.doc
    const clip = copyComponents(doc, [a0.id, a1.id])
    const cases: [number, number, boolean][] = [
      [999990, 0, true], [999995, 0, false],
      [0, 999990, true], [0, 999995, false],
      [-999990, 0, true], [-999995, 0, false],
      [0, -999990, true], [0, -999995, false],
    ]
    for (const [x, y, accepted] of cases) {
      const r = pasteComponents(doc, clip, { x, y })
      if (accepted) {
        expect(r).not.toBeNull()
        expect(ok(r!.doc)).toBe(true)
      } else {
        expect(r).toBeNull()
      }
    }
    const first = pasteComponents(doc, clip, { x: 10, y: 10 })!
    expect(first.doc.components.length).toBe(4)
    expect(pasteComponents(doc, clip, { x: 10, y: 10 })!.ids).toEqual(first.ids)
  })
})
