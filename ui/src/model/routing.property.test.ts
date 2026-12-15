import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { migrateV2toV4 } from './migrate'
import { parseDrawing } from './checkDrawing'
import { anchorOf } from './geometry'
import { dragSegment, moveObjects } from './routing'
import type { GridPoint, SystemDescription } from './schema'

/** Independent tester property tests for P2-T7 (own seeds, all v2 valid fixtures). */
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

  it('200 random moves/nudges/drags keep invariants; a segment drag may only add a reference, never remove one; input not mutated', () => {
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
        const prev = d // L87: moves now open ends, so a segment drag is compared with the state before it
        d = dragSegment(d, { pipeId: pipe.id, index }, off)
        for (const p of d.pipes) {
          const old = prev.pipes.find((q) => q.id === p.id)!
          if (old.a) expect(p.a).toEqual(old.a) // a drag may land an open end on a connector (R30), never cut one
          if (old.b) expect(p.b).toEqual(old.b)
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
          // R27 (L87): the carried junctions follow from the input alone: an end segment (first or last)
          // whose end is on a junction, with a nonzero sideways part of the delta (here the whole offset)
          const lastSeg = pipe.route.length - 2
          const allowed = new Set<string>()
          for (const [on, end] of [
            [index === 0, pipe.a],
            [index === lastSeg, pipe.b],
          ] as const)
            if (on && end && doc.nodes.some((n) => n.id === end.id)) allowed.add(end.id)
          const horizontal = pipe.route[index].y === pipe.route[index + 1].y
          for (const n of doc.nodes) {
            const now = d.nodes.find((q) => q.id === n.id)!.position
            if (allowed.has(n.id) && d !== doc) {
              expect(now).toEqual(horizontal ? { x: n.position.x, y: n.position.y + off } : { x: n.position.x + off, y: n.position.y })
            } else expect(now).toEqual(n.position)
          }
          for (const o of doc.pipes)
            if (o.id !== pipe.id && !allowed.has(o.a?.id ?? '') && !allowed.has(o.b?.id ?? ''))
              expect(d.pipes.find((p) => p.id === o.id)).toEqual(o)
        }
      }
    }
  })
})

/** R-VALID: shift every fixture to the edge of the range; each step is refused unchanged or stays valid. */
describe.each(fixtures)('boundary property: $name', ({ name, doc }) => {
  const seed = [...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 11)
  const M = 1_000_000
  const shifted = (sx: number, sy: number): SystemDescription => {
    const d = clone(doc)
    const sh = (p: GridPoint): void => {
      p.x += sx
      p.y += sy
    }
    d.components.forEach((c) => sh(c.position))
    d.nodes.forEach((n) => sh(n.position))
    d.pipes.forEach((p) => p.route.forEach(sh))
    return d
  }
  const maxAbs = (d: SystemDescription): [number, number] => {
    const pts = [...d.components.map((c) => c.position), ...d.nodes.map((n) => n.position), ...d.pipes.flatMap((p) => p.route)]
    return [Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))]
  }

  const minAbs = (d: SystemDescription): [number, number] => {
    const pts = [...d.components.map((c) => c.position), ...d.nodes.map((n) => n.position), ...d.pipes.flatMap((p) => p.route)]
    return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y))]
  }

  it('300 random steps from near the +limit corner: always === prev or valid; refusals change nothing', () => {
    const [mx, my] = maxAbs(doc)
    const rand = rng(seed)
    let d = shifted(M - mx - 1, M - my - 1)
    expect(parseDrawing(clone(d)).ok).toBe(true)
    const ids = [...d.components.map((c) => c.id), ...d.nodes.map((n) => n.id)]
    let refused = 0
    for (let step = 0; step < 300; step++) {
      const prev = d
      const snapshot = clone(prev)
      if (rand() < 0.6) {
        const sel = ids.filter(() => rand() < 0.5)
        d = moveObjects(prev, sel, { x: Math.floor(rand() * 5) - 2, y: Math.floor(rand() * 5) - 2 })
      } else {
        const pipe = prev.pipes[Math.floor(rand() * prev.pipes.length)]
        d = dragSegment(prev, { pipeId: pipe.id, index: Math.floor(rand() * (pipe.route.length - 1)) }, Math.floor(rand() * 5) - 2)
      }
      expect(prev).toEqual(snapshot) // input never mutated
      if (d === prev) refused++
      else {
        const parsed = parseDrawing(clone(d))
        expect(parsed.ok).toBe(true)
        if (parsed.ok) expect(parsed.doc).toEqual(d)
      }
    }
    expect(refused).toBeGreaterThan(0)
  })

  it('every nudge from the +limit and -limit corners is valid or refused as the same reference', () => {
    const [mx, my] = maxAbs(doc)
    const [mnx, mny] = minAbs(doc)
    const ids = [...doc.components.map((c) => c.id), ...doc.nodes.map((n) => n.id)]
    for (const start of [shifted(M - mx, M - my), shifted(-M - mnx, -M - mny)]) {
      for (const id of ids) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const out = moveObjects(start, [id], { x: dx, y: dy })
          expect(parseDrawing(clone(start)).ok).toBe(true)
          if (out !== start) expect(parseDrawing(clone(out)).ok).toBe(true)
        }
      }
    }
  })
})
