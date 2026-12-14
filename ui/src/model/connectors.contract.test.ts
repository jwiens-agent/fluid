import { readFileSync, readdirSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { CONNECTOR_SIDES, canonicalConnectors, layoutOf } from './connectors'
import { crossings } from './geometry'
import { copyComponents, pasteComponents } from './clipboard'
import { migrateV2 } from './migrate'
import { makeComponent, rename, setColor, updateParameters } from './ops'
import { classify, click } from './pipeTool'
import type { PipeDraft } from './pipeTool'
import { moveObjects } from './routing'
import type { Component, GridPoint, SystemDescription } from './schema'
import type { SystemDescription as SystemDescriptionV2 } from './schemaV2'

// Vitest runs with cwd = ui/, the shared contract lives one level up.
const schemaDir = `${process.cwd()}/../schema`
const v2Dir = `${schemaDir}/examples/v2`
const cDir = `${v2Dir}/connectors`

const readJson = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'))
const files = (dir: string): string[] => readdirSync(dir).filter((f) => f.endsWith('.json')).sort()

const schema = readJson(`${schemaDir}/system-description.v2.schema.json`) as {
  $defs: { connectors: { properties: { sides: { enum: string[] } } } }
}
const validate = new Ajv2020({ strict: true, allErrors: true }).compile(schema as object)

const P = (x: number, y: number): GridPoint => ({ x, y })

describe('schema: connectors', () => {
  it('CONNECTOR_SIDES equals the schema enum, in order', () => {
    expect([...CONNECTOR_SIDES]).toEqual(schema.$defs.connectors.properties.sides.enum)
  })

  for (const dir of ['valid', 'geometry-invalid'] as const) {
    for (const f of files(`${cDir}/${dir}`)) {
      it(`ajv accepts connectors/${dir}/${f}`, () => {
        expect(validate(readJson(`${cDir}/${dir}/${f}`))).toBe(true)
      })
    }
  }

  const invalid = files(`${cDir}/invalid`)
  it('has the six invalid fixtures', () => {
    expect(invalid).toEqual([
      'bad-sides.json',
      'connectors-on-junction.json',
      'connectors-on-pipe.json',
      'null-connectors.json',
      'switched-string.json',
      'unknown-connectors-field.json',
    ])
  })
  for (const f of invalid) {
    it(`ajv rejects connectors/invalid/${f}`, () => {
      expect(validate(readJson(`${cDir}/invalid/${f}`))).toBe(false)
      expect(parseDrawing(readJson(`${cDir}/invalid/${f}`)).ok).toBe(false)
    })
  }

  it('the Phase 2 fixtures keep their verdicts: valid and results-free sets accept, invalid rejects', () => {
    for (const f of files(`${v2Dir}/valid`)) expect(validate(readJson(`${v2Dir}/valid/${f}`))).toBe(true)
    for (const f of files(`${v2Dir}/engine-invalid`)) expect(validate(readJson(`${v2Dir}/engine-invalid/${f}`))).toBe(true)
    for (const f of files(`${v2Dir}/invalid`)) expect(validate(readJson(`${v2Dir}/invalid/${f}`))).toBe(false)
  })

  it('the Phase 2 directories still hold exactly 8 valid and 8 invalid files', () => {
    expect(files(`${v2Dir}/valid`)).toHaveLength(8)
    expect(files(`${v2Dir}/invalid`)).toHaveLength(8)
  })
})

describe('parseDrawing and the connectors fixtures', () => {
  for (const f of files(`${cDir}/valid`)) {
    it(`accepts connectors/valid/${f} unchanged`, () => {
      const raw = readJson(`${cDir}/valid/${f}`)
      const r = parseDrawing(structuredClone(raw))
      if ('message' in r) throw new Error(r.message)
      const expected = migrateV2(raw as SystemDescriptionV2)
      expect(r.doc).toEqual(expected)
      expect(JSON.stringify(r.doc)).toBe(JSON.stringify(expected))
      expect(r.migrated).toBe(true)
    })
  }

  it('all-layouts has one coil per sides x switched, and 24 stub pipes with an open end', () => {
    const d = readJson(`${cDir}/valid/all-layouts.json`) as SystemDescription
    expect(d.components).toHaveLength(12)
    const combos = d.components.map((c) => {
      const l = layoutOf(c)
      return `${l.sides}/${l.switched}`
    })
    const expected = CONNECTOR_SIDES.flatMap((s) => [false, true].map((w) => `${s}/${w}`))
    expect([...combos].sort()).toEqual([...expected].sort())
    expect(d.pipes).toHaveLength(24)
    expect(d.pipes.every((p) => p.a !== undefined && p.b === undefined)).toBe(true)
  })

  it('ac5-layouts keeps the ids, parameters and pipe ends of ac5-parallel-coils', () => {
    const a = readJson(`${cDir}/valid/ac5-layouts.json`) as SystemDescription
    const b = readJson(`${v2Dir}/valid/ac5-parallel-coils.json`) as SystemDescription
    const strip = (c: Component): unknown => ({ id: c.id, type: c.type, parameters: c.parameters })
    expect(a.components.map(strip)).toEqual(b.components.map(strip))
    expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id))
    expect(a.pipes.map((p) => [p.id, p.a, p.b])).toEqual(b.pipes.map((p) => [p.id, p.a, p.b]))
    expect(a.components.map((c) => [c.id, c.connectors])).toEqual([
      ['B1', { sides: 'top-bottom', switched: true }],
      ['C1', { sides: 'top' }],
      ['C2', { sides: 'right', switched: true }],
      ['C3', { sides: 'left-right', switched: true }],
    ])
  })

  it('refuses default-anchor-with-layout.json, naming the pipe and the expected point', () => {
    const raw = readJson(`${cDir}/geometry-invalid/default-anchor-with-layout.json`)
    const r = parseDrawing(raw)
    if (!('message' in r)) throw new Error('expected a refusal')
    expect(r.message).toMatch(/^Pipe P\d+'s route does not (start|end) at its connector/)
    expect(r.message).toMatch(/expected \(-?\d+, ?-?\d+\)/)
  })

  it('every Phase 2 valid fixture parses to a document with no connectors key', () => {
    for (const f of files(`${v2Dir}/valid`)) {
      const r = parseDrawing(readJson(`${v2Dir}/valid/${f}`))
      if ('message' in r) throw new Error(`${f}: ${r.message}`)
      expect(r.doc.components.every((c) => !('connectors' in c))).toBe(true)
      expect(JSON.stringify(r.doc)).not.toContain('connectors')
    }
  })
})

// ---------------------------------------------------------------- users follow the layout

const coil = (id: string, x: number, y: number, connectors?: Component['connectors']): Component =>
  makeComponent({
    id,
    type: 'coil',
    position: P(x, y),
    ...(connectors ? { connectors } : {}),
    parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' },
  })

describe('existing users follow the layout', () => {
  const doc = (): SystemDescription => ({
    version: 3,
    rooms: [],
    duct_nodes: [],
    ducts: [],
    components: [
      makeComponent({ id: 'B1', type: 'boiler', position: P(7, 11), parameters: { supply_temp_f: 180 } }),
      coil('C1', 22, 11, { sides: 'top' }),
      coil('C2', 22, 20, { sides: 'right' }),
    ],
    nodes: [],
    pipes: [],
  })

  it('classify finds a port at a non-default spot and refuses a non-port box point', () => {
    const d = doc()
    // C1 `top`: in (21,10), out (23,10).
    expect(classify(d, P(21, 10))).toEqual({ kind: 'port', point: P(21, 10), id: 'C1', port: 'in' })
    expect(classify(d, P(23, 10))).toMatchObject({ kind: 'port', id: 'C1', port: 'out' })
    // The Phase 2 anchors of C1 are no longer ports (they are on the box edge, so refused).
    expect(classify(d, P(20, 11))).toMatchObject({ kind: 'refused' })
    expect(classify(d, P(22, 11))).toMatchObject({ kind: 'refused' })
    // C2 `right`: in (24,19), out (24,21).
    expect(classify(d, P(24, 19))).toMatchObject({ kind: 'port', id: 'C2', port: 'in' })
    expect(classify(d, P(24, 21))).toMatchObject({ kind: 'port', id: 'C2', port: 'out' })
    expect(classify(d, P(24, 20))).toMatchObject({ kind: 'refused' })
  })

  it('a pipe tool click sequence ending on a top port commits a route ending at that spot', () => {
    let d = doc()
    let draft: PipeDraft | null = null
    // From B1 out (9,11) up to y=6, across to x=21, down to C1 in (21,10).
    for (const g of [P(9, 11), P(9, 6), P(21, 6), P(21, 10)]) {
      const r = click(d, draft, g)
      draft = r.draft
      if (r.doc) d = r.doc
    }
    expect(draft).toBeNull()
    expect(d.pipes).toHaveLength(1)
    const pipe = d.pipes[0]
    expect(pipe.a).toEqual({ id: 'B1', port: 'out' })
    expect(pipe.b).toEqual({ id: 'C1', port: 'in' })
    expect(pipe.route[pipe.route.length - 1]).toEqual(P(21, 10))
    expect(pipe.route[0]).toEqual(P(9, 11))
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true)
  })

  it('moveObjects leaves the pipe of a moved right-layout corner port in place, with its end open', () => {
    let d = doc()
    d = {
      ...d,
      pipes: [
        {
          id: 'P1',
          a: { id: 'B1', port: 'out' },
          b: { id: 'C2', port: 'in' },
          route: [P(9, 11), P(27, 11), P(27, 19), P(24, 19)],
        },
      ],
    }
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true)
    const moved = moveObjects(d, ['C2'], P(3, 2))
    expect(moved).not.toBe(d)
    const c2 = moved.components.find((c) => c.id === 'C2') as Component
    expect(c2.position).toEqual(P(25, 22))
    expect(moved.pipes[0].route).toEqual(d.pipes[0].route)
    expect(moved.pipes[0].b).toBeUndefined()
    expect(moved.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    // Moving it back so the right-layout in port lands on the end connects again.
    const back = moveObjects(moved, ['C2'], P(-3, -2))
    expect(back.pipes[0].b).toEqual({ id: 'C2', port: 'in' })
    expect(parseDrawing(JSON.parse(JSON.stringify(moved))).ok).toBe(true)
  })

  it('crossings is unaffected by layouts', () => {
    const base = doc()
    const pipes: SystemDescription['pipes'] = [
      { id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(9, 11), P(9, 4)] },
      { id: 'P2', route: [P(5, 7), P(14, 7)] },
    ]
    const withLayouts = crossings({ nodes: base.nodes, pipes })
    const plain = crossings({ nodes: [], pipes })
    expect(withLayouts).toEqual(plain)
    expect(withLayouts).toHaveLength(1)
  })
})

// ---------------------------------------------------------------- makeComponent and its callers

describe('makeComponent keeps connectors', () => {
  const layout = { sides: 'bottom', switched: true } as const
  const make = (): Component =>
    makeComponent({
      id: 'C1',
      type: 'coil',
      name: 'Coil',
      color: '#ff0000',
      connectors: layout,
      position: P(10, 10),
      parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' },
    })

  it('copies connectors deep, in the key order id, type, name, color, connectors, position, airside, parameters', () => {
    const c = make()
    expect(Object.keys(c)).toEqual(['id', 'type', 'name', 'color', 'connectors', 'position', 'airside', 'parameters'])
    expect(c.connectors).toEqual(layout)
    expect(c.connectors).not.toBe(layout)
    expect(Object.keys(c.connectors as object)).toEqual(['sides', 'switched'])
  })

  it('writes sides before switched whatever the input order', () => {
    const c = makeComponent({
      ...make(),
      connectors: { switched: true, sides: 'left' },
    })
    expect(JSON.stringify(c.connectors)).toBe('{"sides":"left","switched":true}')
  })

  it('omits connectors when none is given', () => {
    const c = coil('C9', 1, 1)
    expect('connectors' in c).toBe(false)
  })

  const docWith = (): SystemDescription => ({
    version: 3,
    rooms: [],
    duct_nodes: [],
    ducts: [],
    components: [make(), coil('C2', 30, 10)],
    nodes: [],
    pipes: [],
  })

  it('rename, updateParameters and setColor keep the layout', () => {
    const d = docWith()
    for (const next of [
      rename(d, 'C1', 'Other'),
      updateParameters(d, 'C1', { load_btu_hr: 2000 }),
      setColor(d, ['C1'], '#00ff00'),
    ]) {
      expect(next).not.toBe(d)
      const c = next.components[0]
      expect(c.connectors).toEqual(layout)
      expect(Object.keys(c)).toEqual(['id', 'type', 'name', 'color', 'connectors', 'position', 'airside', 'parameters'])
    }
    expect('connectors' in rename(d, 'C2', 'x').components[1]).toBe(false)
  })

  it('copy and paste keep the layout (deep equal) and the key order', () => {
    const d = docWith()
    const clip = copyComponents(d, ['C1'])
    expect(clip).not.toBeNull()
    expect((clip as Component[])[0].connectors).toEqual(layout)
    const pasted = pasteComponents(d, clip, P(50, 20))
    expect(pasted).not.toBeNull()
    const added = pasted!.doc.components.find((c) => c.id === pasted!.ids[0]) as Component
    expect(added.connectors).toEqual(layout)
    expect(added.connectors).not.toBe(layout)
    expect(Object.keys(added)).toEqual(['id', 'type', 'name', 'color', 'connectors', 'position', 'airside', 'parameters'])
  })

  it('canonicalConnectors output is accepted as is', () => {
    expect(makeComponent({ ...make(), connectors: canonicalConnectors({ sides: 'top', switched: true }) }).connectors).toEqual({
      sides: 'top',
      switched: true,
    })
  })
})
