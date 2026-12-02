import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { beforeEach, describe, expect, it } from 'vitest'
import type { CalculationResult } from './model/schema'
import type { SystemDescription } from './model/schemaV1'
import { serialize } from './model/serialize'
import { useFluidStore } from './store'

const validate = new Ajv2020({ strict: true, allErrors: true }).compile(
  JSON.parse(readFileSync(`${process.cwd()}/../schema/system-description.v1.schema.json`, 'utf8')),
)
const fixtureDir = `${process.cwd()}/../schema/examples/valid`
const validFixtures: [string, SystemDescription][] = readdirSync(fixtureDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => [f, JSON.parse(readFileSync(`${fixtureDir}/${f}`, 'utf8'))])
const result: CalculationResult = { version: 2, status: 'ok', results: {}, errors: [], warnings: [] }
const st = () => useFluidStore.getState()

beforeEach(() => {
  st().clearDrawing()
  st().setCalcState({ state: 'idle' })
  st().setResult(null)
})

function build() {
  const b = st().addComponent('boiler', { x: 101, y: 203 })
  const j = st().addJunction({ x: 310, y: 190 })
  const c = st().addComponent('coil', { x: 400, y: 200 })
  st().onConnect({ source: b, sourceHandle: 'out', target: j, targetHandle: null })
  st().onConnect({ source: j, sourceHandle: null, target: c, targetHandle: 'in' })
  return { b, j, c }
}

describe('store: ids and defaults', () => {
  it('generates prefixed ids and never reuses a live id', () => {
    const ids = [
      st().addComponent('boiler', { x: 0, y: 0 }),
      st().addComponent('boiler', { x: 0, y: 0 }),
      st().addComponent('chiller', { x: 0, y: 0 }),
      st().addComponent('coil', { x: 0, y: 0 }),
      st().addJunction({ x: 0, y: 0 }),
    ]
    expect(ids).toEqual(['B1', 'B2', 'CH1', 'C1', 'J1'])
    st().deleteObject('B1')
    expect(st().addComponent('boiler', { x: 0, y: 0 })).toBe('B3')
  })

  it('pipe ids follow P<n>', () => {
    build()
    expect(st().edges.map((e) => e.id)).toEqual(['P1', 'P2'])
  })

  it('applies default parameters', () => {
    st().addComponent('boiler', { x: 0, y: 0 })
    st().addComponent('chiller', { x: 0, y: 0 })
    st().addComponent('coil', { x: 0, y: 0 })
    const doc = serialize(st().nodes, st().edges)
    expect(doc.components.map((c) => c.parameters)).toEqual([
      { supply_temp_f: 180 },
      { supply_temp_f: 44 },
      { load_btu_hr: 10000, dt_f: 20, mode: 'heating' },
    ])
  })

  it('snaps added positions to the grid', () => {
    st().addComponent('boiler', { x: 109, y: 211 })
    expect(st().nodes[0].position).toEqual({ x: 100, y: 220 })
  })
})

describe('store: serialization of store-built drawings', () => {
  it('passes the request schema', () => {
    build()
    st().updateParameters('C1', { load_btu_hr: 60000, mode: 'cooling' })
    st().rename('B1', 'Main boiler')
    const doc = serialize(st().nodes, st().edges)
    expect(validate(doc), JSON.stringify(validate.errors)).toBe(true)
    expect(doc.pipes).toHaveLength(2)
    expect(doc.components.find((c) => c.id === 'B1')?.name).toBe('Main boiler')
  })

  it('an empty drawing serializes to empty arrays', () => {
    expect(serialize(st().nodes, st().edges)).toEqual({ version: 1, components: [], nodes: [], pipes: [] })
  })

  it.each(validFixtures)('loadDocument(%s) then serialize passes the schema', (_n, doc) => {
    st().loadDocument(doc)
    expect(validate(serialize(st().nodes, st().edges))).toBe(true)
  })
})

describe('store: connections', () => {
  it('onConnect ignores invalid connections', () => {
    const { b, c } = build()
    st().onConnect({ source: b, sourceHandle: 'out', target: c, targetHandle: 'in' }) // both ports taken
    st().onConnect({ source: c, sourceHandle: 'in', target: b, targetHandle: 'out' })
    expect(st().edges).toHaveLength(2)
  })

  it('an ignored connection does not clear the result', () => {
    const { b } = build()
    st().setResult(result)
    st().onConnect({ source: b, sourceHandle: 'out', target: b, targetHandle: 'in' })
    expect(st().result).toBe(result)
  })
})

describe('store: delete and result invalidation', () => {
  it('clears selection when a cascade-removed pipe was selected (deleteObject)', () => {
    const { b } = build()
    st().select('P1')
    st().deleteObject(b)
    expect(st().edges.map((e) => e.id)).toEqual(['P2'])
    expect(st().selectedId).toBeNull()
  })

  it('clears selection when a cascade-removed pipe was selected (remove change)', () => {
    const { b } = build()
    st().select('P1')
    st().onNodesChange([{ type: 'remove', id: b }])
    expect(st().selectedId).toBeNull()
  })

  it('keeps selection of an unrelated pipe when a node is deleted', () => {
    const { b } = build()
    st().select('P2')
    st().deleteObject(b)
    expect(st().selectedId).toBe('P2')
  })

  it('deleting a component removes its pipes', () => {
    const { c } = build()
    st().deleteObject(c)
    expect(st().nodes.map((n) => n.id)).toEqual(['B1', 'J1'])
    expect(st().edges.map((e) => e.id)).toEqual(['P1'])
  })

  it('deleting a junction removes its pipes; deleting a pipe keeps nodes', () => {
    const { j } = build()
    st().deleteObject('P1')
    expect(st().edges.map((e) => e.id)).toEqual(['P2'])
    expect(st().nodes).toHaveLength(3)
    st().deleteObject(j)
    expect(st().edges).toEqual([])
  })

  it('React Flow remove changes also drop attached pipes', () => {
    const { b } = build()
    st().onNodesChange([{ type: 'remove', id: b }])
    expect(st().edges.map((e) => e.id)).toEqual(['P2'])
  })

  it('deleting the selected object clears the selection', () => {
    const { c } = build()
    st().select(c)
    st().deleteObject(c)
    expect(st().selectedId).toBeNull()
  })

  const actions: [string, () => void][] = [
    ['addComponent', () => st().addComponent('coil', { x: 0, y: 0 })],
    ['addJunction', () => st().addJunction({ x: 0, y: 0 })],
    ['onConnect', () => st().onConnect({ source: 'J1', sourceHandle: null, target: 'J2', targetHandle: null })],
    ['updateParameters', () => st().updateParameters('B1', { supply_temp_f: 150 })],
    ['rename', () => st().rename('B1', 'x')],
    ['deleteObject', () => st().deleteObject('C1')],
    ['move end', () => st().onNodesChange([{ type: 'position', id: 'B1', position: { x: 40, y: 40 }, dragging: false }])],
    ['node remove', () => st().onNodesChange([{ type: 'remove', id: 'C1' }])],
    ['edge remove', () => st().onEdgesChange([{ type: 'remove', id: 'P1' }])],
    ['loadDocument', () => st().loadDocument(validFixtures[0][1])],
    ['clearDrawing', () => st().clearDrawing()],
  ]
  it.each(actions)('%s clears result', (_n, act) => {
    build()
    st().addJunction({ x: 0, y: 0 }) // J2
    st().setResult(result)
    act()
    expect(st().result).toBeNull()
  })

  const keep: [string, () => void][] = [
    ['select', () => st().select('B1')],
    ['select(null)', () => st().select(null)],
    ['React Flow select change', () => st().onNodesChange([{ type: 'select', id: 'B1', selected: true }])],
    ['edge select change', () => st().onEdgesChange([{ type: 'select', id: 'P1', selected: true }])],
    ['drag in progress', () => st().onNodesChange([{ type: 'position', id: 'B1', position: { x: 40, y: 40 }, dragging: true }])],
    ['dimensions', () => st().onNodesChange([{ type: 'dimensions', id: 'B1', dimensions: { width: 80, height: 40 } }])],
    ['setFieldValidity', () => st().setFieldValidity('B1.supply_temp_f', 'bad')],
    ['setCalcState', () => st().setCalcState({ state: 'running' })],
  ]
  it.each(keep)('%s keeps result', (_n, act) => {
    build()
    st().setResult(result)
    act()
    expect(st().result).toBe(result)
  })
})

describe('store: selection, validity, load, clear', () => {
  it('select sets selectedId and node flags; React Flow select updates selectedId', () => {
    const { b, c } = build()
    st().select(b)
    expect(st().selectedId).toBe(b)
    expect(st().nodes.find((n) => n.id === b)?.selected).toBe(true)
    st().onNodesChange([{ type: 'select', id: c, selected: true }])
    expect(st().selectedId).toBe(c)
    st().select(null)
    expect(st().selectedId).toBeNull()
  })

  it('setFieldValidity registers and clears messages', () => {
    st().setFieldValidity('C1.dt_f', 'must be > 0')
    expect(st().invalidFields).toEqual({ 'C1.dt_f': 'must be > 0' })
    st().setFieldValidity('C1.dt_f', null)
    expect(st().invalidFields).toEqual({})
  })

  it('rename with empty string removes the name; pipes can be renamed', () => {
    build()
    st().rename('B1', 'x')
    st().rename('B1', '')
    st().rename('P1', 'Supply')
    const doc = serialize(st().nodes, st().edges)
    expect(doc.components[0]).not.toHaveProperty('name')
    expect(doc.pipes[0].name).toBe('Supply')
  })

  it('updateParameters merges into the right node only', () => {
    build()
    st().updateParameters('C1', { dt_f: 12 })
    const doc = serialize(st().nodes, st().edges)
    expect(doc.components.find((c) => c.id === 'C1')?.parameters).toEqual({
      load_btu_hr: 10000,
      dt_f: 12,
      mode: 'heating',
    })
    expect(doc.components.find((c) => c.id === 'B1')?.parameters).toEqual({ supply_temp_f: 180 })
  })

  it('loadDocument replaces the drawing and resets selection and invalid fields', () => {
    build()
    st().select('B1')
    st().setFieldValidity('x', 'bad')
    st().loadDocument(validFixtures[0][1])
    expect(st().selectedId).toBeNull()
    expect(st().invalidFields).toEqual({})
    expect(st().nodes).toHaveLength(
      validFixtures[0][1].components.length + validFixtures[0][1].nodes.length,
    )
  })

  it('clearDrawing empties everything but ids restart at 1', () => {
    build()
    st().clearDrawing()
    expect(st().nodes).toEqual([])
    expect(st().edges).toEqual([])
    expect(st().addComponent('boiler', { x: 0, y: 0 })).toBe('B1')
  })

  it('loaded ids are respected by later id generation', () => {
    st().loadDocument({
      version: 1,
      components: [{ id: 'B7', type: 'boiler', position: { x: 0, y: 0 }, parameters: { supply_temp_f: 180 } }],
      nodes: [],
      pipes: [{ id: 'P4', from: { id: 'B7', port: 'out' }, to: { id: 'B7', port: 'in' } }],
    })
    expect(st().addComponent('boiler', { x: 0, y: 0 })).toBe('B8')
    st().addJunction({ x: 0, y: 0 })
    st().onConnect({ source: 'B8', sourceHandle: 'out', target: 'J1', targetHandle: null })
    expect(st().edges.at(-1)?.id).toBe('P5')
  })
})
