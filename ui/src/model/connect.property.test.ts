// V2.1.1-T9: connectByGeometry is idempotent, pure, and settled after every move (criterion 6);
// every derived end is the only match on its grid point, every open end has none or several.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { connectByGeometry } from './connect'
import { portAnchor } from './geometry'
import { migrateV2toV4 } from './migrate'
import { moveObjects } from './routing'
import type { GridPoint, PipeEnd, SystemDescription } from './schema'

const DIR = `${process.cwd()}/../schema/examples/v2/valid`
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ name: f, doc: migrateV2toV4(JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as never) as SystemDescription }))

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

/** Every connector and junction of one network at `p`, found by an independent scan of the document. */
function matchesAt(doc: SystemDescription, net: 'water' | 'air', p: GridPoint): PipeEnd[] {
  const out: PipeEnd[] = []
  const hit = (q: GridPoint): boolean => q.x === p.x && q.y === p.y
  for (const c of doc.components) {
    for (const port of ['in', 'out'] as const) {
      if (net === 'water' && hit(portAnchor(c, port))) out.push({ id: c.id, port })
      if (net === 'air' && c.type === 'coil' && c.parameters.coil_type === 'air_side') {
        if (hit(portAnchor({ position: c.airside.position, connectors: c.airside.connectors }, port))) out.push({ id: c.id, port })
      }
    }
  }
  if (net === 'water') for (const n of doc.nodes) if (hit(n.position)) out.push({ id: n.id })
  if (net === 'air') {
    for (const r of doc.rooms ?? []) for (const port of ['in', 'out'] as const) if (hit(portAnchor(r, port))) out.push({ id: r.id, port })
    for (const n of doc.duct_nodes ?? []) if (hit(n.position)) out.push({ id: n.id })
  }
  return out
}

/** Every end of every pipe and duct: a derived end holds exactly one matching target, or keeps a stored reference to one of several (rule B); an open end has none, or several it does not name. */
function checkEnds(doc: SystemDescription): number {
  let ends = 0
  for (const [net, list] of [['water', doc.pipes], ['air', doc.ducts ?? []]] as const) {
    for (const pipe of list) {
      const sides = [
        ['a', pipe.route[0]],
        ['b', pipe.route[pipe.route.length - 1]],
      ] as const
      for (const [side, point] of sides) {
        const found = matchesAt(doc, net, point)
        const end = pipe[side]
        ends++
        if (end !== undefined) {
          // one match: it; several (stacked): the stored reference names one of them (rule B)
          if (found.length === 1) expect([pipe.id, side, found]).toEqual([pipe.id, side, [end]])
          else expect([pipe.id, side, found.some((f) => f.id === end.id && f.port === end.port)]).toEqual([pipe.id, side, true])
        } else expect([pipe.id, side, found.length === 1]).toEqual([pipe.id, side, false])
      }
    }
  }
  return ends
}

describe('connectByGeometry properties', () => {
  it.each(fixtures)('$name: idempotent; random moves stay idempotent and never mutate the input', ({ name, doc }) => {
    const r = rng(name.length * 7919 + 13)
    let d = doc
    for (let i = 0; i < 60; i++) {
      const ids = [...d.components.map((c) => c.id), ...d.nodes.map((n) => n.id)]
      if (ids.length === 0) break
      const sel = ids.filter(() => r() < 0.4)
      if (sel.length === 0) sel.push(ids[Math.floor(r() * ids.length)])
      const before = JSON.stringify(d)
      const next = moveObjects(d, sel, { x: Math.floor(r() * 7) - 3, y: Math.floor(r() * 7) - 3 })
      expect(JSON.stringify(d)).toBe(before)
      const once = connectByGeometry(clone(next))
      expect(connectByGeometry(once)).toBe(once)
      expect(once).toEqual(next) // a move already returns the settled drawing
      d = next
    }
  })

  it('a derived end is always the unique object on its grid point; an open end has none or several', () => {
    let ends = 0
    for (const { doc } of fixtures) {
      const d = connectByGeometry(clone(doc))
      expect(connectByGeometry(d)).toBe(d)
      ends += checkEnds(d)
    }
    expect(ends).toBeGreaterThan(40)
  })

  it('the same holds after random moves, which open and close ends', () => {
    for (const { name, doc } of fixtures) {
      const r = rng(name.length * 31 + 5)
      let d = doc
      for (let i = 0; i < 25; i++) {
        const ids = [...d.components.map((c) => c.id), ...d.nodes.map((n) => n.id)]
        if (ids.length === 0) break
        d = moveObjects(d, [ids[Math.floor(r() * ids.length)]], { x: Math.floor(r() * 5) - 2, y: Math.floor(r() * 5) - 2 })
        checkEnds(d)
      }
    }
  })
})
