import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { click, escape, previewRoute } from './pipeTool'
import type { PipeDraft } from './pipeTool'
import type { GridPoint, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const coil = (id: string, x: number, y: number) =>
  ({ id, type: 'coil', position: P(x, y), airside: { position: P(x, y) }, parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' } }) as const

function base(): SystemDescription {
  return {
    version: 3,
    components: [{ id: 'B1', type: 'boiler', position: P(7, 11), parameters: { supply_temp_f: 180 } }, coil('C1', 22, 11)],
    nodes: [],
    pipes: [],
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }
}

function play(start: SystemDescription, clicks: [number, number][]) {
  let doc = start
  let draft: PipeDraft | null = null
  const notices: string[] = []
  for (const [x, y] of clicks) {
    const r = click(doc, draft, P(x, y))
    draft = r.draft
    if (r.doc) doc = r.doc
    if (r.notice) notices.push(r.notice)
  }
  return { doc, draft, notices }
}

function valid(doc: SystemDescription): void {
  const r = parseDrawing(structuredClone(doc))
  if ('message' in r) throw new Error(r.message)
  expect(r.doc).toEqual(doc)
}

/** Pipe P1 from junction J1 (12,3) to J2 (20,3). */
function withPipe(): SystemDescription {
  const d = base()
  d.nodes.push({ id: 'J1', position: P(12, 3) }, { id: 'J2', position: P(20, 3) })
  d.pipes.push({ id: 'P1', color: '#00ff00', name: 'top', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(12, 3), P(20, 3)] })
  return d
}

describe('tester: pipe tool (independent)', () => {
  it('L-corner preview goes horizontal first, then in line, then nothing at last point', () => {
    const d: PipeDraft = { start: { kind: 'empty', point: P(2, 2) }, points: [P(2, 2)] }
    expect(previewRoute(d, P(6, 5))).toEqual([P(6, 2), P(6, 5)])
    expect(previewRoute(d, P(6, 2))).toEqual([P(6, 2)])
    expect(previewRoute(d, P(2, 2))).toEqual([])
  })

  it('ends on a connector: one pipe, a/b set, no junction', () => {
    const { doc, draft } = play(base(), [[9, 11], [12, 11], [12, 8], [20, 8], [20, 11]])
    expect(draft).toBeNull()
    expect(doc.nodes).toHaveLength(0)
    expect(doc.pipes).toHaveLength(1)
    expect(doc.pipes[0]).toMatchObject({ id: 'P1', a: { id: 'B1', port: 'out' }, b: { id: 'C1', port: 'in' } })
    valid(doc)
  })

  it('ends on a junction: no new junction, b is that junction', () => {
    const { doc } = play(withPipe(), [[9, 11], [12, 11], [12, 3]])
    expect(doc.nodes).toHaveLength(2)
    expect(doc.pipes).toHaveLength(2)
    expect(doc.pipes[1]).toMatchObject({ a: { id: 'B1', port: 'out' }, b: { id: 'J1' } })
    valid(doc)
  })

  it('ends on a pipe: exactly one junction, pipe split in two', () => {
    const { doc } = play(withPipe(), [[9, 11], [16, 11], [16, 3]])
    expect(doc.nodes).toHaveLength(3)
    expect(doc.nodes[2]).toEqual({ id: 'J3', position: P(16, 3) })
    expect(doc.pipes).toHaveLength(3)
    const p1 = doc.pipes.find((p) => p.id === 'P1')!
    expect(p1.a).toEqual({ id: 'J1' })
    expect(p1.b).toEqual({ id: 'J3' })
    expect(p1.route).toEqual([P(12, 3), P(16, 3)])
    const p2 = doc.pipes.find((p) => p.id === 'P2')!
    expect(p2.a).toEqual({ id: 'J3' })
    expect(p2.b).toEqual({ id: 'J2' })
    expect(p2.route).toEqual([P(16, 3), P(20, 3)])
    const drawn = doc.pipes.find((p) => p.id === 'P3')!
    expect(drawn.b).toEqual({ id: 'J3' })
    valid(doc)
  })

  it('a crossing without a click does not connect', () => {
    const r = play(withPipe(), [[16, 6], [16, 0]])
    // the drawn segment (16,6)->(16,0) passes over P1 at (16,3) without a click
    expect(r.doc.nodes).toHaveLength(2)
    const e = escape(r.doc, r.draft)
    expect(e.doc!.nodes).toHaveLength(2)
    expect(e.doc!.pipes).toHaveLength(2)
    expect(e.doc!.pipes.find((p) => p.id === 'P1')).toEqual(withPipe().pipes[0])
    valid(e.doc!)
  })

  it('Esc with a segment leaves an open end', () => {
    const r = play(base(), [[9, 11], [14, 11]])
    const e = escape(r.doc, r.draft)
    expect(e.draft).toBeNull()
    expect(e.doc!.pipes).toHaveLength(1)
    expect(e.doc!.pipes[0].a).toEqual({ id: 'B1', port: 'out' })
    expect(e.doc!.pipes[0].b).toBeUndefined()
    expect(e.doc!.pipes[0].route).toEqual([P(9, 11), P(14, 11)])
    valid(e.doc!)
  })

  it('Esc with no segment draws nothing', () => {
    const d = base()
    const r = play(d, [[9, 11]])
    const e = escape(r.doc, r.draft)
    expect(e.draft).toBeNull()
    expect(e.doc).toBeUndefined()
    const e2 = escape(d, null)
    expect(e2).toEqual({ draft: null, tool: 'select' })
  })

  it('refuses an occupied connector, start and finish', () => {
    const { doc } = play(base(), [[9, 11], [14, 11]])
    const d1 = escape(doc, play(base(), [[9, 11], [14, 11]]).draft).doc!
    const s = click(d1, null, P(9, 11))
    expect(s.notice).toBe('Connector B1 out already has a pipe')
    expect(s.draft).toBeNull()
    expect(s.doc).toBeUndefined()
    const mid = click(d1, null, P(14, 14)).draft!
    const f = click(d1, click(d1, mid, P(9, 14)).draft, P(9, 11))
    expect(f.notice).toBe('Connector B1 out already has a pipe')
    expect(f.doc).toBeUndefined()
  })

  it('refuses a segment that doubles back', () => {
    const r = play(base(), [[0, 0], [6, 0]])
    const d = r.draft!
    const back = click(base(), d, P(3, 0))
    expect(back.notice).toBe('A pipe cannot double back along itself')
    expect(back.draft).toBe(d)
    expect(back.doc).toBeUndefined()
  })

  it('sequences ids: junctions and pipes take the next free number', () => {
    const start = withPipe()
    // start on pipe interior, end on same pipe's other half
    const { doc } = play(start, [[14, 3], [14, 6], [18, 6], [18, 3]])
    expect(doc.nodes.map((n) => n.id)).toEqual(['J1', 'J2', 'J3', 'J4'])
    expect(doc.pipes.map((p) => p.id).sort()).toEqual(['P1', 'P2', 'P3', 'P4'])
    valid(doc)
  })
})

describe('tester: R-VALID refusals (independent)', () => {
  const same = (a: unknown, b: unknown) => expect(JSON.stringify(a)).toBe(JSON.stringify(b))

  it('Esc on positive boundary: end at 1000001 refused at click, draft unchanged; 1000000 commits and reloads', () => {
    const empty = (): SystemDescription => ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] })
    const a = click(empty(), null, P(999999, 0))
    const bad = click(empty(), a.draft, P(1000001, 0))
    expect(bad.doc).toBeUndefined()
    expect(bad.notice).toBeTruthy()
    same(bad.draft, a.draft)
    const esc = escape(empty(), bad.draft)
    expect(esc.doc).toBeUndefined()
    const ok = play(empty(), [[999999, 0], [1000000, 0]])
    const fin = escape(empty(), ok.draft)
    expect(fin.doc).toBeDefined()
    valid(fin.doc as SystemDescription)
  })

  it('negative boundary pair', () => {
    const empty = (): SystemDescription => ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] })
    const a = click(empty(), null, P(-999999, 0))
    const bad = click(empty(), a.draft, P(-1000001, 0))
    expect(bad.doc).toBeUndefined()
    expect(bad.notice).toBeTruthy()
    same(bad.draft, a.draft)
    const ok = play(empty(), [[-999999, 0], [-1000000, 0]])
    const fin = escape(empty(), ok.draft)
    valid(fin.doc as SystemDescription)
  })

  it('fractional, NaN and Infinity clicks refused with unchanged draft', () => {
    const d = base()
    const a = click(d, null, P(9, 11))
    for (const g of [P(0.5, 3), P(NaN, 3), P(3, Infinity)]) {
      const r = click(d, a.draft, g)
      expect(r.doc).toBeUndefined()
      expect(r.notice).toBeTruthy()
      same(r.draft, a.draft)
    }
    expect(click(d, null, P(0.5, 0)).draft).toBeNull()
  })

  it('split at boundary: bend at 1000001 refused, doc unchanged; control at 999999 commits', () => {
    const mk = (): SystemDescription => ({
      version: 3, components: [],
      nodes: [{ id: 'J1', position: P(1000000, 0) }, { id: 'J2', position: P(1000000, 10) }],
      pipes: [{ id: 'P1', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(1000000, 0), P(1000000, 10)] }],
      rooms: [], duct_nodes: [], ducts: [],
    } as unknown as SystemDescription)
    const s = play(mk(), [[1000000, 4], [1000001, 4]])
    expect(s.doc).toEqual(mk())
    expect(s.notices.length).toBeGreaterThan(0)
    const c = play(mk(), [[1000000, 4], [999999, 4], [1000000, 8]])
    expect(c.doc.nodes.length).toBe(4)
    valid(c.doc)
  })

  it('port anchor outside range refused; one cell inward commits', () => {
    const mk = (x: number): SystemDescription => ({
      version: 3, components: [{ id: 'B1', type: 'boiler', position: P(x, 0), parameters: { supply_temp_f: 180 } }], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [],
    })
    const bad = play(mk(999999), [[999999, 5], [1000001, 5], [1000001, 0]])
    expect(bad.doc).toEqual(mk(999999))
    expect(bad.notices.length).toBeGreaterThan(0)
    const ctl = play(mk(998000), [[998002, 0], [998002, 3], [998010, 3]])
    const fin = escape(ctl.doc, ctl.draft)
    valid((fin.doc ?? ctl.doc) as SystemDescription)
  })
})
