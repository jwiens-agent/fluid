/* eslint-disable @typescript-eslint/no-explicit-any */
// Independent tester checks for P2-T5 (card t_90df76e9). Own G1-G3 checker,
// directory-driven v1 fixtures, G2 edge cases through normalize and parseDrawing.
import { readdirSync, readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { defaultRoute, normalize, normalizeRoute } from './geometry'
import { migrateV1, migrateV2toV4 } from './migrate'

const root = `${process.cwd()}/..`
const load = (p: string) => JSON.parse(readFileSync(`${root}/${p}`, 'utf8'))
const v2validate = new Ajv2020({ strict: true, allErrors: true }).compile(
  load('schema/system-description.v2.schema.json'),
)
const names = (dir: string) =>
  readdirSync(`${root}/schema/examples/${dir}`).filter((f) => f.endsWith('.json'))

type P = { x: number; y: number }
const P = (x: number, y: number): P => ({ x, y })
const R = (...c: [number, number][]) => c.map(([x, y]) => P(x, y))

/** Independent G1 (orthogonal, integer), G2 (no repeats, no collinear/backtrack), G3 (ends on anchors). */
function problems(doc: any): string[] {
  const out: string[] = []
  const anchor = (e: any): P | null => {
    const c = doc.components.find((k: any) => k.id === e.id)
    if (c) return P(c.position.x + (e.port === 'in' ? -2 : 2), c.position.y)
    const n = doc.nodes.find((k: any) => k.id === e.id)
    return n ? P(n.position.x, n.position.y) : null
  }
  for (const p of doc.pipes) {
    const r: P[] = p.route
    if (r.length < 2) out.push(`${p.id}: <2 points`)
    r.forEach((q) => {
      if (!Number.isInteger(q.x) || !Number.isInteger(q.y)) out.push(`${p.id}: non-integer`)
    })
    for (let i = 0; i + 1 < r.length; i++) {
      const dx = r[i + 1].x - r[i].x
      const dy = r[i + 1].y - r[i].y
      if (dx !== 0 && dy !== 0) out.push(`${p.id}: diagonal`)
      if (dx === 0 && dy === 0) out.push(`${p.id}: repeated`)
      if (i + 2 < r.length) {
        const ex = r[i + 2].x - r[i + 1].x
        const ey = r[i + 2].y - r[i + 1].y
        if ((dy === 0 && ey === 0) || (dx === 0 && ex === 0)) out.push(`${p.id}: collinear`)
      }
    }
    for (const [end, q] of [[p.a, r[0]], [p.b, r[r.length - 1]]] as const) {
      if (!end) continue
      const a = anchor(end)
      if (!a || a.x !== q.x || a.y !== q.y) out.push(`${p.id}: end off anchor`)
    }
  }
  return out
}

describe('tester: every v1 fixture migrates to valid v2', () => {
  const v1 = names('valid')
  it('finds the six v1 fixtures', () => expect(v1.length).toBe(6))
  it.each(v1)('%s: migrate -> schema v2, G1-G3, parseDrawing, equals v2 fixture', (f) => {
    const m = migrateV1(load(`schema/examples/valid/${f}`))
    expect(v2validate(m), JSON.stringify(v2validate.errors)).toBe(true)
    expect(problems(m)).toEqual([])
    const r: any = parseDrawing(load(`schema/examples/valid/${f}`))
    expect(r.ok, r.message).toBe(true)
    expect(r.migrated).toBe(true)
    expect(r.doc).toEqual(migrateV2toV4(m))
    expect(m).toEqual(load(`schema/examples/v2/valid/${f}`))
  })
  it('does not mutate its input', () => {
    const d = load('schema/examples/valid/two-loops.json')
    const copy = structuredClone(d)
    migrateV1(d)
    expect(d).toEqual(copy)
  })
})

describe('tester: v2 fixtures through parseDrawing', () => {
  it.each(names('v2/valid'))('valid %s loads, migrated to v3', (f) => {
    const d = load(`schema/examples/v2/valid/${f}`)
    const r: any = parseDrawing(d)
    expect(r.ok, r.message).toBe(true)
    expect(r.migrated).toBe(true)
    expect(r.doc).toEqual(migrateV2toV4(d))
    expect(problems(r.doc)).toEqual([])
  })
  it.each(names('v2/invalid'))('invalid %s is refused', (f) => {
    const r: any = parseDrawing(load(`schema/examples/v2/invalid/${f}`))
    expect(r.ok).toBe(false)
    expect(typeof r.message).toBe('string')
  })
  it.each(['{}', 'null', '[]', '"x"', '42'])('junk %s is refused, not thrown', (s) => {
    expect((parseDrawing(JSON.parse(s)) as any).ok).toBe(false)
  })
})

describe('tester: G2 normalization edge cases', () => {
  it('straight run collapses', () => {
    expect(normalize(R([0, 0], [1, 0], [3, 0]))).toEqual(R([0, 0], [3, 0]))
    expect(normalize(R([0, 0], [0, 1], [0, 3], [0, 7]))).toEqual(R([0, 0], [0, 7]))
  })
  it('doubled back keeps both ends (architect ruling)', () => {
    expect(normalize(R([0, 0], [3, 0], [1, 0]))).toEqual(R([0, 0], [1, 0]))
    expect(normalize(R([0, 0], [0, -4], [0, -1]))).toEqual(R([0, 0], [0, -1]))
  })
  it('repeated points are removed', () => {
    expect(normalize(R([0, 0], [0, 0], [2, 0], [2, 0], [2, 3]))).toEqual(R([0, 0], [2, 0], [2, 3]))
  })
  it('repeats cascade (removal exposes a new straight run)', () => {
    expect(normalize(R([0, 0], [2, 0], [2, 0], [5, 0], [5, 4]))).toEqual(R([0, 0], [5, 0], [5, 4]))
  })
  it('a genuine bend is kept', () => {
    expect(normalize(R([0, 0], [2, 0], [2, 2]))).toEqual(R([0, 0], [2, 0], [2, 2]))
  })
  it('is idempotent and has no -0', () => {
    const once = normalize(R([0, 0], [3, 0], [1, 0], [1, 2], [1, 5]))
    expect(normalize(once)).toEqual(once)
    for (const q of once) {
      expect(Object.is(q.x, -0)).toBe(false)
      expect(Object.is(q.y, -0)).toBe(false)
    }
  })
  it('does not mutate input', () => {
    const r = R([0, 0], [3, 0], [1, 0])
    const c = structuredClone(r)
    normalize(r)
    expect(r).toEqual(c)
  })
  it('collapse to one point gives the defaultRoute detour', () => {
    expect(normalizeRoute(R([0, 0], [3, 0], [0, 0]))).toEqual(
      R([0, 0], [1, 0], [1, 1], [0, 1], [0, 0]),
    )
    expect(normalizeRoute(R([2, 2]))).toEqual(defaultRoute(P(2, 2), P(2, 2)))
  })
  it('defaultRoute: both ends kept, orthogonal, G2-clean, for a grid of pairs incl. negatives', () => {
    for (let ax = -3; ax <= 3; ax++)
      for (let ay = -2; ay <= 2; ay++)
        for (let bx = -3; bx <= 3; bx++)
          for (let by = -2; by <= 2; by++) {
            const r = defaultRoute(P(ax, ay), P(bx, by))
            expect(r[0]).toEqual(P(ax, ay))
            expect(r[r.length - 1]).toEqual(P(bx, by))
            const doc = { components: [], nodes: [], pipes: [{ id: 'p', route: r }] }
            expect(problems(doc), JSON.stringify([ax, ay, bx, by])).toEqual([])
          }
  })
})

describe('tester: G1-G3 through parseDrawing', () => {
  const base = () => structuredClone(load('schema/examples/v2/valid/single-loop.json'))
  it('diagonal is refused (G1)', () => {
    const d = base()
    const r = d.pipes[0].route
    d.pipes[0].route = [r[0], P(r[0].x + 1, r[0].y + 1), ...r.slice(1)]
    expect((parseDrawing(d) as any).ok).toBe(false)
  })
  it('fractional coordinate is refused (G1)', () => {
    const d = base()
    d.pipes[0].route[0].x += 0.5
    expect((parseDrawing(d) as any).ok).toBe(false)
  })
  it('end off its anchor is refused (G3)', () => {
    const d = base()
    const r = d.pipes[0].route
    r[r.length - 1].x += 1
    expect((parseDrawing(d) as any).ok).toBe(false)
  })
  it('an extra straight-run point is normalized away (G2)', () => {
    const d = base()
    const r = d.pipes[0].route
    const mid = P(r[0].x + 1, r[0].y)
    expect(r[0].y).toBe(r[1].y)
    {
      d.pipes[0].route = [r[0], mid, ...r.slice(1)]
      const out: any = parseDrawing(d)
      expect(out.ok, out.message).toBe(true)
      expect(out.doc.pipes[0].route).toEqual(r)
    }
  })
  it('doubled-back route through parseDrawing keeps ends and drops the overshoot', () => {
    const d = base()
    const r = d.pipes[0].route
    const a = r[0]
    const b = r[r.length - 1]
    // a -> far overshoot along x -> b, only when a and b share a row
    expect(a.y).toBe(b.y)
    {
      d.pipes[0].route = [a, P(b.x + 5, b.y), b]
      const out: any = parseDrawing(d)
      expect(out.ok, out.message).toBe(true)
      expect(out.doc.pipes[0].route).toEqual([a, b])
    }
  })
  it('a fully open pipe with a one-point route is refused by the schema', () => {
    const out: any = parseDrawing({ version: 2, components: [], nodes: [], pipes: [{ id: 'P1', route: [P(0, 0)] }] })
    expect(out.ok).toBe(false)
    expect(out.message).toMatch(/route/)
  })
})
