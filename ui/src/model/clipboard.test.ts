import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { copyComponents, cutComponents, pasteComponents } from './clipboard'
import type { Component, SystemDescription } from './schema'

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const fixture = (name: string): SystemDescription => {
  const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${name}.json`, 'utf8')))
  if (!r.ok) throw new Error((r as { message: string }).message)
  return r.doc
}
const mustParse = (d: SystemDescription): void => {
  const r = parseDrawing(clone(d))
  expect(r.ok, r.ok ? '' : (r as { message: string }).message).toBe(true)
  if (r.ok) expect(JSON.stringify(r.doc)).toBe(JSON.stringify(d))
}

/** B1 (10,5) named+coloured, C1 (20,5), C2 (20,11), junction J1, one pipe B1→J1. */
function base(): SystemDescription {
  return {
    version: 4, rooms: [], duct_nodes: [], ducts: [],
    components: [
      { id: 'B1', type: 'boiler', name: 'Main', color: '#e5484d', position: { x: 10, y: 5 }, parameters: { supply_temp_f: 170 } },
      { id: 'C1', type: 'coil', position: { x: 20, y: 5 }, parameters: { coil_type: 'direct_load', load_btu_hr: 5000, dt_f: 15 } },
      { id: 'C2', type: 'coil', name: 'Second', position: { x: 20, y: 11 }, parameters: { coil_type: 'direct_load', load_btu_hr: -7000, dt_f: 25 } },
    ],
    nodes: [{ id: 'J1', position: { x: 14, y: 5 } }],
    pipes: [
      { id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [{ x: 12, y: 5 }, { x: 14, y: 5 }] },
      { id: 'P2', a: { id: 'J1' }, b: { id: 'C1', port: 'in' }, route: [{ x: 14, y: 5 }, { x: 18, y: 5 }] },
    ],
  }
}

describe('copyComponents', () => {
  // L87 (R2 → R29.1, V2.1.1-T13): junctions and pipes are copied too.
  it('copies the selected components, junctions and pipes, each in document order', () => {
    const doc = base()
    const clip = copyComponents(doc, ['P1', 'C2', 'J1', 'B1'])!
    expect(clip.map((c) => c.id)).toEqual(['B1', 'C2', 'J1', 'P1'])
    expect(clip[0]).toEqual(doc.components[0])
  })

  // L87 (R2 → R29.1, V2.1.1-T13): was "when no component is selected".
  it('returns null when nothing is selected', () => {
    const doc = base()
    expect(copyComponents(doc, [])).toBeNull()
    expect(copyComponents(doc, ['J1', 'P1'])!.map((c) => c.id)).toEqual(['J1', 'P1'])
    expect(copyComponents(doc, ['ZZ'])).toBeNull()
  })

  it('takes deep copies: later edits to the document do not change the clipboard', () => {
    const doc = base()
    const clip = copyComponents(doc, ['B1', 'C1'])!
    expect(clip[0]).not.toBe(doc.components[0])
    expect(clip[0].parameters).not.toBe(doc.components[0].parameters)
    expect(clip[0].position).not.toBe(doc.components[0].position)
    const snapshot = JSON.stringify(clip)
    ;(doc.components[0].parameters as { supply_temp_f: number }).supply_temp_f = 99
    doc.components[0].position.x = 999
    expect(JSON.stringify(clip)).toBe(snapshot)
  })
})

describe('cutComponents', () => {
  it('removes the components and their attached pipes, and returns the clipboard', () => {
    const doc = base()
    const r = cutComponents(doc, ['B1', 'J1'])!
    // L87 (R2 → R29.3, V2.1.1-T13): cut is copy plus Delete, so the selected junction is cut too.
    expect(r.clipboard.map((c) => c.id)).toEqual(['B1', 'J1'])
    expect(r.doc.components.map((c) => c.id)).toEqual(['C1', 'C2'])
    expect(r.doc.pipes).toEqual([]) // P1 was attached to B1, both pipes to J1
    expect(r.doc.nodes).toEqual([])
    mustParse(r.doc)
  })

  // L87 (R2 → R29.3, V2.1.1-T13): was "when no component is selected".
  it('does nothing when nothing is selected', () => {
    expect(cutComponents(base(), ['J1', 'P1'])!.clipboard.map((c) => c.id)).toEqual(['J1', 'P1'])
    expect(cutComponents(base(), [])).toBeNull()
  })

  it('cut then paste brings the components back with fresh ids, unconnected', () => {
    const doc = base()
    const cut = cutComponents(doc, ['C1'])!
    const pasted = pasteComponents(cut.doc, cut.clipboard, { x: 20, y: 5 })!
    expect(pasted.ids).toEqual(['C3']) // ids are 1 + the highest in use (C2 remains), never reused
    expect(pasted.doc.components.at(-1)).toEqual({ ...doc.components[1], id: 'C3' })
  })
})

describe('pasteComponents', () => {
  it('continues each type sequence in document order and copies name, colour and parameters', () => {
    const doc = base()
    const clip = copyComponents(doc, ['B1', 'C1', 'C2'])!
    const r = pasteComponents(doc, clip, { x: 30, y: 30 })!
    expect(r.ids).toEqual(['B2', 'C3', 'C4'])
    const added = r.doc.components.slice(3)
    expect(added.map((c) => c.id)).toEqual(['B2', 'C3', 'C4'])
    expect(added[0].name).toBe('Main')
    expect(added[0].color).toBe('#e5484d')
    expect(added[0].parameters).toEqual({ supply_temp_f: 170 })
    expect(added[1].parameters).toEqual({ coil_type: 'direct_load', load_btu_hr: 5000, dt_f: 15 })
    expect('name' in added[1]).toBe(false)
    expect(added[2].name).toBe('Second')
    expect(r.doc.components.slice(0, 3)).toEqual(doc.components)
    mustParse(r.doc)
  })

  it('ids skip numbers used by any object kind and are not shared with the clipboard objects', () => {
    const doc = base()
    doc.components.push({ id: 'C9', type: 'coil', position: { x: 0, y: 0 }, parameters: { coil_type: 'direct_load', load_btu_hr: -1, dt_f: 1 } })
    const r = pasteComponents(doc, copyComponents(doc, ['C1'])!, { x: 0, y: 20 })!
    expect(r.ids).toEqual(['C10'])
  })

  it('keeps the relative layout and puts the group centre on the target', () => {
    const doc = base()
    const clip = copyComponents(doc, ['B1', 'C1', 'C2'])! // x 10..20, y 5..11 → centre (15,8)
    const r = pasteComponents(doc, clip, { x: 40, y: -7 })!
    const added = r.doc.components.slice(3)
    expect(added.map((c) => c.position)).toEqual([
      { x: 35, y: -10 },
      { x: 45, y: -10 },
      { x: 45, y: -4 },
    ])
    const xs = added.map((c) => c.position.x)
    const ys = added.map((c) => c.position.y)
    expect([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]).toEqual([40, -7])
  })

  it('rounds a half-cell centre with Math.round', () => {
    const doc = base()
    const clip = copyComponents(doc, ['B1', 'C1'])! // x 10 and 20 → 15; y 5 → 5
    const odd: Component[] = [clip[0], { ...clip[1], position: { x: 21, y: 6 } } as Component] // centre (15.5, 5.5) → (16, 6)
    const r = pasteComponents(doc, odd, { x: 0, y: 0 })!
    expect(r.doc.components.slice(3).map((c) => c.position)).toEqual([
      { x: -6, y: -1 },
      { x: 5, y: 0 },
    ])
  })

  it('pasted components are not connected', () => {
    const doc = base()
    const r = pasteComponents(doc, copyComponents(doc, ['B1', 'C1'])!, { x: 50, y: 50 })!
    expect(r.doc.pipes).toBe(doc.pipes)
    expect(r.doc.nodes).toBe(doc.nodes)
  })

  it('repeated paste makes more copies with continuing ids', () => {
    let doc = base()
    const clip = copyComponents(doc, ['B1'])!
    const all: string[] = []
    for (let i = 0; i < 3; i++) {
      const r = pasteComponents(doc, clip, { x: 30 + i, y: 0 })!
      doc = r.doc
      all.push(...r.ids)
    }
    expect(all).toEqual(['B2', 'B3', 'B4'])
    expect(doc.components.filter((c) => c.type === 'boiler')).toHaveLength(4)
    mustParse(doc)
  })

  it('does not alias the clipboard: editing a pasted copy leaves the clipboard alone', () => {
    const doc = base()
    const clip = copyComponents(doc, ['B1'])!
    const before = JSON.stringify(clip)
    const r = pasteComponents(doc, clip, { x: 0, y: 0 })!
    const pasted = r.doc.components.at(-1)!
    expect(pasted.parameters).not.toBe(clip[0].parameters)
    ;(pasted.parameters as { supply_temp_f: number }).supply_temp_f = 1
    expect(JSON.stringify(clip)).toBe(before)
  })

  it('returns null for an empty or null clipboard', () => {
    expect(pasteComponents(base(), null, { x: 0, y: 0 })).toBeNull()
    expect(pasteComponents(base(), [], { x: 0, y: 0 })).toBeNull()
  })

  it('does not mutate the input document and keeps key order', () => {
    const doc = base()
    const before = JSON.stringify(doc)
    const r = pasteComponents(doc, copyComponents(doc, ['B1'])!, { x: 3, y: 3 })!
    expect(JSON.stringify(doc)).toBe(before)
    expect(Object.keys(r.doc.components.at(-1)!)).toEqual(['id', 'type', 'name', 'color', 'position', 'parameters'])
  })

  it('works on a real fixture', () => {
    const doc = fixture('ac5-bent')
    const clip = copyComponents(doc, doc.components.map((c) => c.id))!
    const r = pasteComponents(doc, clip, { x: 0, y: 40 })!
    expect(r.ids).toHaveLength(doc.components.length)
    mustParse(r.doc)
  })
})

describe('pasteComponents R-VALID boundary (refused as a whole, never clamped)', () => {
  const pair = (): { doc: SystemDescription; clip: Component[] } => {
    const doc: SystemDescription = {
      version: 4, rooms: [], duct_nodes: [], ducts: [],
      components: [
        { id: 'C1', type: 'coil', position: { x: 0, y: 0 }, parameters: { coil_type: 'direct_load', load_btu_hr: 5000, dt_f: 15 } },
        { id: 'C2', type: 'coil', position: { x: 20, y: 20 }, parameters: { coil_type: 'direct_load', load_btu_hr: 5000, dt_f: 15 } },
      ],
      nodes: [],
      pipes: [],
    }
    return { doc, clip: copyComponents(doc, ['C1', 'C2'])! }
  }
  const cases: Array<[string, number, number, boolean]> = [
    ['+x control', 999_990, 0, true],
    ['+x refused', 999_995, 0, false],
    ['+y control', 0, 999_990, true],
    ['+y refused', 0, 999_995, false],
    ['-x control', -999_990, 0, true],
    ['-x refused', -999_995, 0, false],
    ['-y control', 0, -999_990, true],
    ['-y refused', 0, -999_995, false],
  ]
  for (const [label, x, y, ok] of cases) {
    it(label, () => {
      const { doc, clip } = pair()
      const before = JSON.stringify(doc)
      const r = pasteComponents(doc, clip, { x, y })
      expect(JSON.stringify(doc)).toBe(before)
      if (ok) {
        expect(r).not.toBeNull()
        mustParse(r!.doc)
        expect(r!.ids).toEqual(['C3', 'C4'])
      } else {
        expect(r).toBeNull()
      }
    })
  }
  it('a refused paste consumes no ids: the next accepted paste still gets C3, C4', () => {
    const { doc, clip } = pair()
    expect(pasteComponents(doc, clip, { x: 999_995, y: 0 })).toBeNull()
    expect(pasteComponents(doc, clip, { x: 50, y: 50 })!.ids).toEqual(['C3', 'C4'])
  })
})
