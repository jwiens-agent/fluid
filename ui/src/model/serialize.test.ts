import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { deserialize, serialize, snap, type FluidNode } from './serialize'
import type { SystemDescription } from './schemaV1'

const schemaDir = `${process.cwd()}/../schema`
const validate = new Ajv2020({ strict: true, allErrors: true }).compile(
  JSON.parse(readFileSync(`${schemaDir}/system-description.v1.schema.json`, 'utf8')),
)

const validFixtures: [string, SystemDescription][] = readdirSync(
  `${schemaDir}/examples/valid`,
)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => [f, JSON.parse(readFileSync(`${schemaDir}/examples/valid/${f}`, 'utf8'))])

/** Sort every list by id so comparison ignores order. */
function canon(d: SystemDescription): SystemDescription {
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id))
  return { ...d, components: byId(d.components), nodes: byId(d.nodes), pipes: byId(d.pipes) }
}

describe('serialize/deserialize', () => {
  it('has fixtures to test', () => {
    expect(validFixtures.length).toBeGreaterThanOrEqual(6)
  })

  it.each(validFixtures)('round-trips %s (order-insensitive)', (_n, doc) => {
    const { nodes, edges } = deserialize(doc)
    expect(canon(serialize(nodes, edges))).toEqual(canon(doc))
  })

  it.each(validFixtures)('serialize output of %s passes the request schema', (_n, doc) => {
    const { nodes, edges } = deserialize(doc)
    const out = serialize(nodes, edges)
    expect(validate(out), JSON.stringify(validate.errors)).toBe(true)
  })

  it('snaps positions to multiples of 20 on deserialize and serialize', () => {
    const doc: SystemDescription = {
      version: 1,
      components: [
        { id: 'B1', type: 'boiler', position: { x: 109, y: -11 }, parameters: { supply_temp_f: 180 } },
      ],
      nodes: [{ id: 'J1', position: { x: 31, y: 29.9 } }],
      pipes: [],
    }
    const { nodes, edges } = deserialize(doc)
    expect(nodes.map((n) => n.position)).toEqual([
      { x: 100, y: -20 },
      { x: 40, y: 20 },
    ])
    const raw: FluidNode[] = nodes.map((n) => ({ ...n, position: { x: n.position.x + 7, y: n.position.y - 6 } }))
    const out = serialize(raw, edges)
    for (const o of [...out.components, ...out.nodes]) {
      expect(Math.abs(o.position.x % 20)).toBe(0)
      expect(Math.abs(o.position.y % 20)).toBe(0)
    }
  })

  it('snap never yields -0', () => {
    expect(Object.is(snap(-3), 0)).toBe(true)
  })

  it('omits name when unset or empty and keeps it when set', () => {
    const { nodes, edges } = deserialize(validFixtures[0][1])
    const named = nodes.map((n, i) => (i === 0 ? { ...n, data: { ...n.data, name: 'X' } } : { ...n, data: { ...n.data, name: '' } })) as FluidNode[]
    const out = serialize(named, edges)
    const all = [...out.components, ...out.nodes]
    expect(all.filter((o) => 'name' in o).map((o) => o.name)).toEqual(['X'])
  })

  it('does not alias parameters between document and nodes', () => {
    const doc = structuredClone(validFixtures[0][1])
    const { nodes, edges } = deserialize(doc)
    const before = structuredClone(serialize(nodes, edges))
    ;(doc.components[0].parameters as { supply_temp_f?: number }).supply_temp_f = -1
    expect(serialize(nodes, edges)).toEqual(before)
  })

  it('junction pipe endpoints carry no port, component endpoints do', () => {
    const doc = validFixtures.map(([, d]) => d).find((d) => d.nodes.length > 0)!
    const { nodes, edges } = deserialize(doc)
    const out = serialize(nodes, edges)
    const junctionIds = new Set(out.nodes.map((n) => n.id))
    for (const p of out.pipes) {
      expect('port' in p.from).toBe(!junctionIds.has(p.from.id))
      expect('port' in p.to).toBe(!junctionIds.has(p.to.id))
    }
  })
})
