import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { anchorOf } from './geometry'
import { dragSegment, moveObjects } from './routing'
import type { GridPoint, SystemDescription } from './schema'

/** Independent tester property tests for P2-T7 (own seeds, all v2 valid fixtures). */
const DIR = `${process.cwd()}/../schema/examples/v2/valid`
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ name: f, doc: JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')) as SystemDescription }))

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

function check(d: SystemDescription): void {
  for (const pipe of d.pipes) {
    const r = pipe.route
    expect(r.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < r.length; i++) {
      expect(r[i].x === r[i - 1].x || r[i].y === r[i - 1].y).toBe(true)
      expect(r[i].x === r[i - 1].x && r[i].y === r[i - 1].y).toBe(false)
      if (i >= 2) expect(r[i - 1].y === r[i - 2].y).not.toBe(r[i].y === r[i - 1].y)
    }
    if (pipe.a) expect(r[0]).toEqual(anchorOf(d, pipe.a))
    if (pipe.b) expect(r[r.length - 1]).toEqual(anchorOf(d, pipe.b))
    for (const p of r) expect(Object.is(p.x, -0) || Object.is(p.y, -0)).toBe(false)
  }
  const parsed = parseDrawing(clone(d))
  expect(parsed.ok).toBe(true)
  if (parsed.ok) expect(parsed.doc).toEqual(d)
}

const pos = (d: SystemDescription, id: string): GridPoint =>
  (d.components.find((c) => c.id === id)?.position ?? d.nodes.find((n) => n.id === id)!.position)

describe.each(fixtures)('property: $name', ({ name, doc }) => {
  const seed = [...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)

  it('fixture itself satisfies the invariant', () => check(doc))

  it('200 random moves/nudges/drags keep invariants; a/b never change; input not mutated', () => {
    const rand = rng(seed)
    let d = clone(doc)
    const ids = [...d.components.map((c) => c.id), ...d.nodes.map((n) => n.id)]
    for (let step = 0; step < 200; step++) {
      const before = clone(d)
      const kind = rand()
      if (kind < 0.5) {
        const n = 1 + Math.floor(rand() * Math.min(3, ids.length))
        const sel = [...ids].sort(() => rand() - 0.5).slice(0, n)
        const big = rand() < 0.3
        const delta = big
          ? { x: Math.floor(rand() * 21) - 12, y: Math.floor(rand() * 21) - 12 }
          : { x: Math.floor(rand() * 3) - 1, y: Math.floor(rand() * 3) - 1 }
        const expected = sel.map((id) => [id, { x: pos(d, id).x + delta.x, y: pos(d, id).y + delta.y }] as const)
        d = moveObjects(d, sel, delta)
        for (const [id, p] of expected) expect(pos(d, id)).toEqual(p)
        for (const id of ids) if (!sel.includes(id)) expect(pos(d, id)).toEqual(pos(before, id))
      } else {
        const pipe = d.pipes[Math.floor(rand() * d.pipes.length)]
        const index = Math.floor(rand() * (pipe.route.length - 1))
        const off = Math.floor(rand() * 9) - 4
        d = dragSegment(d, { pipeId: pipe.id, index }, off)
        for (const p of d.pipes) {
          const old = before.pipes.find((q) => q.id === p.id)!
          expect(p.a).toEqual(old.a)
          expect(p.b).toEqual(old.b)
        }
      }
      expect(d.pipes.map((p) => p.id)).toEqual(before.pipes.map((p) => p.id))
      check(d)
    }
  })

  it('negative-going nudges: 120 mixed ±1 moves of all junctions and components', () => {
    const rand = rng(seed + 1)
    let d = clone(doc)
    const ids = [...d.components.map((c) => c.id), ...d.nodes.map((n) => n.id)]
    const total = new Map(ids.map((id) => [id, { ...pos(d, id) }]))
    for (let i = 0; i < 120; i++) {
      const delta = rand() < 0.5 ? { x: rand() < 0.7 ? -1 : 1, y: 0 } : { x: 0, y: rand() < 0.7 ? -1 : 1 }
      d = moveObjects(d, ids, delta)
      for (const id of ids) {
        const t = total.get(id)!
        t.x += delta.x
        t.y += delta.y
      }
      check(d)
    }
    for (const id of ids) expect(pos(d, id)).toEqual(total.get(id))
  })

  it('junction-only nudges (each junction alone, every direction, repeated)', () => {
    for (const n of doc.nodes) {
      let d = clone(doc)
      let x = n.position.x
      let y = n.position.y
      for (const [dx, dy] of [[-1, 0], [-1, 0], [0, -1], [1, 0], [0, 1], [-1, 0], [0, -1], [0, -1]] as const) {
        d = moveObjects(d, [n.id], { x: dx, y: dy })
        x += dx
        y += dy
        expect(pos(d, n.id)).toEqual({ x, y })
        check(d)
      }
    }
  })

  it('junctions mixed with components nudged together', () => {
    const rand = rng(seed + 2)
    let d = clone(doc)
    const comps = d.components.map((c) => c.id)
    const nodes = d.nodes.map((n) => n.id)
    for (let i = 0; i < 60; i++) {
      const sel = [
        ...nodes.filter(() => rand() < 0.6),
        ...comps.filter(() => rand() < 0.4),
      ]
      const delta = { x: Math.floor(rand() * 3) - 1, y: Math.floor(rand() * 3) - 1 }
      const before = clone(d)
      d = moveObjects(d, sel, delta)
      for (const id of sel) {
        expect(pos(d, id)).toEqual({ x: pos(before, id).x + delta.x, y: pos(before, id).y + delta.y })
      }
      check(d)
    }
  })

  it('moving then moving back by the opposite delta keeps invariants and positions', () => {
    const ids = [...doc.components.map((c) => c.id), ...doc.nodes.map((n) => n.id)]
    for (const id of ids) {
      const d1 = moveObjects(doc, [id], { x: 3, y: -4 })
      check(d1)
      const d2 = moveObjects(d1, [id], { x: -3, y: 4 })
      check(d2)
      expect(pos(d2, id)).toEqual(pos(doc, id))
    }
  })

  it('every segment of every pipe can be dragged by -3..3 and stays valid', () => {
    for (const pipe of doc.pipes) {
      for (let index = 0; index < pipe.route.length - 1; index++) {
        for (const off of [-3, -1, 1, 3]) {
          const d = dragSegment(doc, { pipeId: pipe.id, index }, off)
          check(d)
          const np = d.pipes.find((p) => p.id === pipe.id)!
          expect(np.a).toEqual(pipe.a)
          expect(np.b).toEqual(pipe.b)
          for (const o of doc.pipes) if (o.id !== pipe.id) expect(d.pipes.find((p) => p.id === o.id)).toEqual(o)
        }
      }
    }
  })
})
