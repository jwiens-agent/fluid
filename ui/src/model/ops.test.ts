import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { defaultAirSideParameters } from './defaults'
import { addObject, deleteObjects, rename, setCoilType, setColor, updateParameters } from './ops'
import type { SystemDescription } from './schema'

const fixture = (name: string): SystemDescription => {
  const r = parseDrawing(JSON.parse(readFileSync(`${process.cwd()}/../schema/examples/v2/valid/${name}.json`, 'utf8')))
  if (!r.ok) throw new Error((r as { message: string }).message)
  return r.doc
}
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const mustParse = (d: SystemDescription): void => {
  const r = parseDrawing(clone(d))
  expect(r.ok, r.ok ? '' : (r as { message: string }).message).toBe(true)
  // parseDrawing must not need to change anything: the doc is already canonical.
  if (r.ok) expect(JSON.stringify(r.doc)).toBe(JSON.stringify(d))
}

describe('addObject', () => {
  it('adds a component with defaults, the next id, centred at the point', () => {
    const doc = fixture('ac5-bent')
    const before = JSON.stringify(doc)
    const r = addObject(doc, 'coil', { x: 3, y: -4 })!
    expect(JSON.stringify(doc)).toBe(before)
    const c = r.doc.components.at(-1)!
    expect(c.id).toBe(r.id)
    expect(c).toEqual({
      id: r.id,
      type: 'coil',
      position: { x: 3, y: -4 }, // the shown view only: no Airside copy (L87: R20.3 → R25.3, V2.1.1-T8)
      parameters: defaultAirSideParameters(), // V2.1.1-T1 (R25.1) replaces R22.1's Direct load default
    })
    expect(Object.keys(c)).toEqual(['id', 'type', 'position', 'parameters'])
    mustParse(r.doc)
  })

  it('continues each prefix sequence, across components, junctions and pipes', () => {
    let doc: SystemDescription = { version: 4, rooms: [], duct_nodes: [], ducts: [], components: [], nodes: [], pipes: [] }
    const ids: string[] = []
    for (const o of ['boiler', 'boiler', 'chiller', 'coil', 'junction', 'junction', 'coil'] as const) {
      const r = addObject(doc, o, { x: ids.length * 5, y: 0 })!
      doc = r.doc
      ids.push(r.id)
    }
    expect(ids).toEqual(['B1', 'B2', 'CH1', 'C1', 'J1', 'J2', 'C2'])
    mustParse(doc)
  })

  it('never reuses an id in use by another kind of object', () => {
    const doc: SystemDescription = {
      version: 4, rooms: [], duct_nodes: [], ducts: [],
      components: [],
      nodes: [],
      pipes: [{ id: 'J7', route: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }],
    }
    expect(addObject(doc, 'junction', { x: 0, y: 0 })!.id).toBe('J8')
  })

  it('does not write -0', () => {
    const r = addObject({ version: 4, rooms: [], duct_nodes: [], ducts: [], components: [], nodes: [], pipes: [] }, 'junction', { x: -0, y: -0 })!
    expect(Object.is(r.doc.nodes[0].position.x, 0)).toBe(true)
    expect(JSON.stringify(r.doc)).not.toContain('-0')
  })
})

describe('deleteObjects', () => {
  it('deleting a component removes its attached pipes only', () => {
    const doc = fixture('ac5-bent')
    const comp = doc.components.find((c) => c.type === 'coil')!
    const attached = doc.pipes.filter((p) => p.a?.id === comp.id || p.b?.id === comp.id).map((p) => p.id)
    expect(attached.length).toBeGreaterThan(0)
    const next = deleteObjects(doc, [comp.id])
    expect(next.components.find((c) => c.id === comp.id)).toBeUndefined()
    expect(next.pipes.map((p) => p.id)).toEqual(doc.pipes.filter((p) => !attached.includes(p.id)).map((p) => p.id))
    expect(next.nodes).toBe(doc.nodes)
    mustParse(next)
  })

  it('deleting a junction removes its pipes', () => {
    const doc = fixture('ac5-bent')
    const j = doc.nodes[0]
    const next = deleteObjects(doc, [j.id])
    expect(next.nodes.map((n) => n.id)).not.toContain(j.id)
    for (const p of next.pipes) {
      expect(p.a?.id).not.toBe(j.id)
      expect(p.b?.id).not.toBe(j.id)
    }
    expect(next.pipes.length).toBeLessThan(doc.pipes.length)
    mustParse(next)
  })

  it('deleting a pipe leaves its components and junctions', () => {
    const doc = fixture('ac5-bent')
    const next = deleteObjects(doc, [doc.pipes[0].id])
    expect(next.pipes).toHaveLength(doc.pipes.length - 1)
    expect(next.components).toBe(doc.components)
    expect(next.nodes).toBe(doc.nodes)
  })

  it('returns the same document for unknown ids or an empty list', () => {
    const doc = fixture('single-loop')
    expect(deleteObjects(doc, [])).toBe(doc)
    expect(deleteObjects(doc, ['nope'])).toBe(doc)
  })

  it('deleting everything gives an empty valid-shaped document', () => {
    const doc = fixture('ac5-bent')
    const next = deleteObjects(doc, [...doc.components.map((c) => c.id), ...doc.nodes.map((n) => n.id)])
    expect(next.pipes).toEqual([])
    expect(next.components).toEqual([])
    expect(next.nodes).toEqual([])
  })

  it('does not mutate the input', () => {
    const doc = fixture('ac5-bent')
    const before = JSON.stringify(doc)
    deleteObjects(doc, [doc.components[0].id])
    expect(JSON.stringify(doc)).toBe(before)
  })
})

describe('updateParameters', () => {
  it('patches only the given keys and keeps key order', () => {
    const doc = fixture('single-loop')
    const coil = doc.components.find((c) => c.type === 'coil')!
    const before = JSON.stringify(doc)
    const next = updateParameters(doc, coil.id, { dt_f: 25 })
    expect(JSON.stringify(doc)).toBe(before)
    const c = next.components.find((x) => x.id === coil.id)!
    expect(c.parameters).toEqual({ ...coil.parameters, dt_f: 25 })
    expect(Object.keys(c.parameters)).toEqual(Object.keys(coil.parameters))
    expect(Object.keys(c)).toEqual(Object.keys(coil))
    mustParse(next)
  })

  it('is a no-op (same document) for an unchanged value, unknown id or foreign key', () => {
    const doc = fixture('single-loop')
    const coil = doc.components.find((c) => c.type === 'coil')!
    const boiler = doc.components.find((c) => c.type === 'boiler')!
    expect(updateParameters(doc, coil.id, { dt_f: (coil.parameters as { dt_f: number }).dt_f })).toBe(doc)
    expect(updateParameters(doc, 'nope', { dt_f: 1 })).toBe(doc)
    expect(updateParameters(doc, boiler.id, { dt_f: 1 })).toBe(doc)
    expect(updateParameters(doc, coil.id, {})).toBe(doc)
  })

  it('updates a boiler and a coil load (the Mode field is gone, R31)', () => {
    const doc = fixture('single-loop')
    const boiler = doc.components.find((c) => c.type === 'boiler')!
    const coil = doc.components.find((c) => c.type === 'coil')!
    const a = updateParameters(doc, boiler.id, { supply_temp_f: 160 })
    expect(a.components.find((c) => c.id === boiler.id)!.parameters).toEqual({ supply_temp_f: 160 })
    const b = updateParameters(doc, coil.id, { load_btu_hr: -2500 })
    expect((b.components.find((c) => c.id === coil.id)!.parameters as { load_btu_hr: number }).load_btu_hr).toBe(-2500)
  })
})

describe('rename', () => {
  it('sets a name in the canonical position for components, junctions and pipes', () => {
    const doc = fixture('ac5-bent')
    const c = rename(doc, doc.components[0].id, 'Main boiler')
    expect(Object.keys(c.components[0]).slice(0, 3)).toEqual(['id', 'type', 'name'])
    const j = rename(doc, doc.nodes[0].id, 'Tee')
    expect(Object.keys(j.nodes[0])).toEqual(['id', 'name', 'position'])
    const p = rename(doc, doc.pipes[0].id, 'Supply')
    expect(Object.keys(p.pipes[0])).toEqual(['id', 'name', 'color', 'a', 'b', 'route'].filter((k) => k in p.pipes[0]))
    expect(p.pipes[0].name).toBe('Supply')
    for (const d of [c, j, p]) mustParse(d)
  })

  it('an empty name removes the key; the same name is a no-op', () => {
    const doc = fixture('ac5-bent')
    const named = rename(doc, doc.components[0].id, 'X')
    expect(rename(named, doc.components[0].id, 'X')).toBe(named)
    const cleared = rename(named, doc.components[0].id, '')
    expect('name' in cleared.components[0]).toBe(false)
    const unnamed: Record<string, unknown> = { ...doc.components[0] }
    delete unnamed.name
    expect(cleared.components[0]).toEqual(unnamed)
    expect(Object.keys(cleared.components[0])).toEqual(['id', 'type', 'color', 'position', 'parameters'])
    expect(rename(cleared, doc.components[0].id, '')).toBe(cleared)
  })

  it('refuses unknown ids and names over 64 characters', () => {
    const doc = fixture('single-loop')
    expect(rename(doc, 'nope', 'x')).toBe(doc)
    expect(rename(doc, doc.components[0].id, 'x'.repeat(65))).toBe(doc)
    mustParse(rename(doc, doc.components[0].id, 'x'.repeat(64)))
  })
})

describe('setColor', () => {
  it('applies to components and pipes and ignores junctions', () => {
    const doc = fixture('single-loop')
    const ids = [...doc.components.map((c) => c.id), ...doc.nodes.map((n) => n.id), ...doc.pipes.map((p) => p.id)]
    const next = setColor(doc, ids, '#e5484d')
    for (const c of next.components) expect(c.color).toBe('#e5484d')
    for (const p of next.pipes) expect(p.color).toBe('#e5484d')
    expect(next.nodes).toBe(doc.nodes)
    for (const n of next.nodes) expect('color' in n).toBe(false)
    expect(Object.keys(next.components[0])).toEqual(['id', 'type', ...(next.components[0].name ? ['name'] : []), 'color', 'position', 'parameters'])
    mustParse(next)
  })

  it('only the listed ids change', () => {
    const doc = fixture('single-loop')
    const next = setColor(doc, [doc.components[0].id], '#0090ff')
    expect(next.components[0].color).toBe('#0090ff')
    expect(next.components[1]).toBe(doc.components[1])
    expect(next.pipes).toBe(doc.pipes)
  })

  it('null removes the key and restores the original JSON', () => {
    const doc = fixture('single-loop')
    const ids = [...doc.components.map((c) => c.id), ...doc.pipes.map((p) => p.id)]
    const colored = setColor(doc, ids, '#0090ff')
    const back = setColor(colored, ids, null)
    for (const c of back.components) expect('color' in c).toBe(false)
    for (const p of back.pipes) expect('color' in p).toBe(false)
    expect(JSON.stringify(back)).toBe(JSON.stringify(doc))
  })

  it('removes an existing colour from ac5-bent', () => {
    const doc = fixture('ac5-bent')
    const withColor = [...doc.components, ...doc.pipes].filter((o) => o.color !== undefined)
    expect(withColor.length).toBeGreaterThan(0)
    const next = setColor(doc, withColor.map((o) => o.id), null)
    for (const o of [...next.components, ...next.pipes]) expect('color' in o).toBe(false)
    mustParse(next)
  })

  it('is a no-op for the same colour, junction-only, unknown ids, or an invalid colour', () => {
    const doc = fixture('single-loop')
    expect(setColor(doc, [doc.nodes[0]?.id ?? 'J1'], '#0090ff')).toBe(doc)
    expect(setColor(doc, ['nope'], '#0090ff')).toBe(doc)
    expect(setColor(doc, [doc.components[0].id], null)).toBe(doc)
    expect(setColor(doc, [doc.components[0].id], 'red')).toBe(doc)
    expect(setColor(doc, [doc.components[0].id], '#ABCDEF')).toBe(doc)
    const c = setColor(doc, [doc.components[0].id], '#0090ff')
    expect(setColor(c, [doc.components[0].id], '#0090ff')).toBe(c)
  })
})

describe('every op output passes parseDrawing and keeps key order', () => {
  it('chain of ops over every valid fixture', () => {
    for (const name of ['ac5-bent', 'ac5-backwards', 'single-loop', 'two-loops', 'series-coils']) {
      let doc = fixture(name)
      doc = addObject(doc, 'boiler', { x: 50, y: 50 })!.doc
      doc = addObject(doc, 'junction', { x: 60, y: 50 })!.doc
      doc = rename(doc, doc.components[0].id, 'A')
      doc = setColor(doc, [doc.components[0].id, doc.pipes[0].id], '#30a46c')
      doc = updateParameters(doc, doc.components.at(-1)!.id, { supply_temp_f: 150 })
      mustParse(doc)
      doc = deleteObjects(doc, [doc.components[0].id])
      mustParse(doc)
    }
  })
})

describe('R-VALID gate at the model boundary', () => {
  const empty = (): SystemDescription => ({ version: 4, rooms: [], duct_nodes: [], ducts: [], components: [], nodes: [], pipes: [] })
  const withParts = (): SystemDescription => {
    let d = addObject(empty(), 'boiler', { x: 0, y: 0 })!.doc
    d = setCoilType(addObject(d, 'coil', { x: 10, y: 0 })!.doc, ['C1'], 'direct_load') // V2.1.1-T1: a new coil is Air side
    return d
  }

  it('addObject: junction and coil at ±1,000,000 accepted, ±1,000,001 refused (null)', () => {
    for (const kind of ['junction', 'coil'] as const) {
      for (const [x, y] of [[1_000_000, 0], [-1_000_000, 0], [0, 1_000_000], [0, -1_000_000]]) {
        const r = addObject(empty(), kind, { x, y })
        expect(r, `${kind} ${x},${y}`).not.toBeNull()
        mustParse(r!.doc)
      }
      for (const [x, y] of [[1_000_001, 0], [-1_000_001, 0], [0, 1_000_001], [0, -1_000_001]]) {
        expect(addObject(empty(), kind, { x, y }), `${kind} ${x},${y}`).toBeNull()
      }
    }
  })

  it('updateParameters: supply_temp_f 32 and 250 accepted; 31.99 and 251 refused', () => {
    const doc = withParts()
    for (const v of [32, 250]) {
      const r = updateParameters(doc, 'B1', { supply_temp_f: v })
      expect(r).not.toBe(doc)
      mustParse(r)
    }
    for (const v of [31.99, 251]) expect(updateParameters(doc, 'B1', { supply_temp_f: v })).toBe(doc)
  })

  it('updateParameters: dt_f 0.01 accepted; 0 and -1 refused', () => {
    const doc = withParts()
    const ok = updateParameters(doc, 'C1', { dt_f: 0.01 })
    expect(ok).not.toBe(doc)
    mustParse(ok)
    for (const v of [0, -1]) expect(updateParameters(doc, 'C1', { dt_f: v })).toBe(doc)
  })

  it('updateParameters: load_btu_hr positive accepted; 0, Infinity, NaN, string refused', () => {
    const doc = withParts()
    mustParse(updateParameters(doc, 'C1', { load_btu_hr: 1 }))
    for (const v of [0, Infinity, -Infinity, NaN, '5000']) {
      expect(updateParameters(doc, 'C1', { load_btu_hr: v as unknown as number })).toBe(doc)
    }
  })

  it('rename: 64 astral characters accepted (code points), 65 refused', () => {
    const doc = withParts()
    const ok = rename(doc, 'B1', '😀'.repeat(64))
    expect(ok).not.toBe(doc)
    mustParse(ok)
    expect(rename(doc, 'B1', '😀'.repeat(65))).toBe(doc)
  })

  it('setColor and deleteObjects keep the same-document refusal for bad input', () => {
    const doc = withParts()
    expect(setColor(doc, ['B1'], '#12345')).toBe(doc)
    mustParse(setColor(doc, ['B1'], '#123456'))
    mustParse(deleteObjects(doc, ['B1']))
  })

  it('op sequence: parseDrawing ok after every op, including attempts at the boundary', () => {
    for (const name of ['ac5-bent', 'single-loop', 'two-loops']) {
      let doc = fixture(name)
      const step = (next: SystemDescription | { doc: SystemDescription } | null): void => {
        if (next === null) return
        doc = 'doc' in next ? next.doc : next
        mustParse(doc)
      }
      step(addObject(doc, 'boiler', { x: 1_000_000, y: -1_000_000 }))
      step(addObject(doc, 'junction', { x: 1_000_001, y: 0 })) // refused
      step(addObject(doc, 'coil', { x: -1_000_001, y: 5 })) // refused
      step(addObject(doc, 'chiller', { x: -1_000_000, y: 0 }))
      const coil = doc.components.find((c) => c.type === 'coil')
      const boiler = doc.components.find((c) => c.type === 'boiler')!
      step(updateParameters(doc, boiler.id, { supply_temp_f: 251 }))
      step(updateParameters(doc, boiler.id, { supply_temp_f: 250 }))
      if (coil) {
        step(updateParameters(doc, coil.id, { dt_f: 0 }))
        step(updateParameters(doc, coil.id, { load_btu_hr: Infinity }))
        step(updateParameters(doc, coil.id, { load_btu_hr: 1234 }))
      }
      step(rename(doc, boiler.id, 'x'.repeat(65)))
      step(rename(doc, boiler.id, 'Plant'))
      step(setColor(doc, [boiler.id], '#abcdef'))
      step(deleteObjects(doc, [boiler.id]))
    }
  })
})
