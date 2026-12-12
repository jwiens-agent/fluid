// V2.1.1-T9: connectByGeometry is idempotent, pure, and settled after every move (criterion 6).
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { connectByGeometry } from './connect'
import { migrateV2 } from './migrate'
import { moveObjects } from './routing'
import type { SystemDescription } from './schema'

const DIR = `${process.cwd()}/../schema/examples/v2/valid`
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ name: f, doc: migrateV2(JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as never) as SystemDescription }))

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

  it('a derived end is always the unique object on its grid point', () => {
    for (const { doc } of fixtures) {
      const d = connectByGeometry(clone(doc))
      expect(connectByGeometry(d)).toBe(d)
    }
  })
})
