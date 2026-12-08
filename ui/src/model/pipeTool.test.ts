import { describe, expect, it } from 'vitest'
import { parseDrawing } from './checkDrawing'
import { NOTICE_OUT_OF_RANGE, classify, click, escape, previewRoute } from './pipeTool'
import type { PipeDraft, PipeToolResult } from './pipeTool'
import type { GridPoint, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const coil = (id: string, x: number, y: number) =>
  ({ id, type: 'coil', position: P(x, y), airside: { position: P(x, y) }, parameters: { coil_type: 'direct_load', load_btu_hr: 1000, dt_f: 20, mode: 'heating' } }) as const

/** AC5 layout: boiler B1 (7,11), coils C1..C3 at x=22, y=11/15/19. Ports: B1 in (5,11) out (9,11); C in (20,y) out (24,y). */
function ac5Parts(): SystemDescription {
  return {
    version: 3,
    components: [
      { id: 'B1', type: 'boiler', position: P(7, 11), parameters: { supply_temp_f: 180 } },
      coil('C1', 22, 11),
      coil('C2', 22, 15),
      coil('C3', 22, 19),
    ],
    nodes: [],
    pipes: [],
    rooms: [],
    duct_nodes: [],
    ducts: [],
  }
}

/** Run a click sequence; each click is applied to the latest draft and document. */
function play(start: SystemDescription, clicks: [number, number][]) {
  let doc = start
  let draft: PipeDraft | null = null
  const notices: string[] = []
  for (const [x, y] of clicks) {
    const r: PipeToolResult = click(doc, draft, P(x, y))
    draft = r.draft
    if (r.doc) doc = r.doc
    if (r.notice) notices.push(r.notice)
  }
  return { doc, draft, notices }
}

/** The document must reload through parseDrawing unchanged (G1 to G3, normalized, schema-valid). */
function expectValid(doc: SystemDescription): void {
  const r = parseDrawing(structuredClone(doc))
  if ('message' in r) throw new Error(r.message)
  expect(r.doc).toEqual(doc)
}

/** Two coils and an existing pipe P1 from B1 out, bending at (12,11)->(12,6)->(16,6), open end at (16,6). */
function withOpenPipe(): SystemDescription {
  const d = ac5Parts()
  d.pipes.push({ id: 'P1', color: '#ff0000', name: 'main', a: { id: 'B1', port: 'out' }, route: [P(9, 11), P(12, 11), P(12, 6), P(16, 6)] })
  return d
}

/** A closed straight pipe P1 B1 out -> C1 in along y=11 is blocked by nothing; use a free-standing straight pipe via junctions instead. */
function withLine(): SystemDescription {
  const d = ac5Parts()
  d.nodes.push({ id: 'J1', position: P(12, 3) }, { id: 'J2', position: P(20, 3) })
  d.pipes.push({ id: 'P1', color: '#00ff00', name: 'top', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(12, 3), P(20, 3)] })
  return d
}

describe('classify', () => {
  it('finds a free port, a junction, a pipe point and empty grid', () => {
    const d = withLine()
    expect(classify(d, P(9, 11))).toMatchObject({ kind: 'port', id: 'B1', port: 'out' })
    expect(classify(d, P(5, 11))).toMatchObject({ kind: 'port', id: 'B1', port: 'in' })
    expect(classify(d, P(12, 3))).toMatchObject({ kind: 'junction', id: 'J1' })
    expect(classify(d, P(15, 3))).toMatchObject({ kind: 'pipe', pipeId: 'P1', location: { kind: 'interior', index: 0 } })
    expect(classify(d, P(0, 0))).toEqual({ kind: 'empty', point: P(0, 0) })
  })

  it('classifies bends and open ends of a pipe as pipe', () => {
    const d = withOpenPipe()
    expect(classify(d, P(12, 11))).toMatchObject({ kind: 'pipe', location: { kind: 'bend', index: 1 } })
    expect(classify(d, P(16, 6))).toMatchObject({ kind: 'pipe', location: { kind: 'end', index: 3 } })
  })

  it('refuses an occupied connector and a component body', () => {
    const d = withOpenPipe()
    expect(classify(d, P(9, 11))).toEqual({ kind: 'refused', notice: 'Connector B1 out already has a pipe' })
    expect(classify(d, P(22, 11))).toMatchObject({ kind: 'refused', notice: 'Click a connector, a junction, a pipe or empty grid' })
    expect(classify(d, P(24, 12))).toMatchObject({ kind: 'refused' }) // edge of the box
    expect(classify(d, P(7, 10))).toMatchObject({ kind: 'refused' }) // top edge
    expect(classify(d, P(25, 11))).toMatchObject({ kind: 'empty' })
  })

  it('a port wins over a pipe that passes through it', () => {
    const d = ac5Parts()
    d.pipes.push({ id: 'P1', route: [P(8, 11), P(10, 11)] })
    expect(classify(d, P(9, 11))).toMatchObject({ kind: 'port', id: 'B1', port: 'out' })
  })
})

describe('previewRoute (L corner)', () => {
  const at = (...pts: [number, number][]): PipeDraft => ({
    start: { kind: 'empty', point: P(...pts[0]) },
    points: pts.map(([x, y]) => P(x, y)),
  })
  it('is one segment when in line, and empty at the last point', () => {
    expect(previewRoute(at([0, 0]), P(5, 0))).toEqual([P(5, 0)])
    expect(previewRoute(at([0, 0]), P(0, -4))).toEqual([P(0, -4)])
    expect(previewRoute(at([0, 0]), P(0, 0))).toEqual([])
  })
  it('goes horizontal first with no segment yet, or after a vertical segment', () => {
    expect(previewRoute(at([0, 0]), P(3, 2))).toEqual([P(3, 0), P(3, 2)])
    expect(previewRoute(at([0, 0], [0, 4]), P(3, 7))).toEqual([P(3, 4), P(3, 7)])
  })
  it('goes vertical first after a horizontal segment, so the corner is a real bend', () => {
    expect(previewRoute(at([0, 0], [4, 0]), P(7, 3))).toEqual([P(4, 3), P(7, 3)])
    expect(previewRoute(at([0, 0], [4, 0]), P(7, -3))).toEqual([P(4, -3), P(7, -3)])
  })
})

describe('click: drawing', () => {
  it('the first click starts a draft and commits nothing', () => {
    const d = ac5Parts()
    const r = click(d, null, P(9, 11))
    expect(r.doc).toBeUndefined()
    expect(r.notice).toBeUndefined()
    expect(r.draft).toMatchObject({ start: { kind: 'port', id: 'B1', port: 'out' }, points: [P(9, 11)] })
  })

  it('an empty click adds the L to the draft and still commits nothing', () => {
    const d = ac5Parts()
    const s = click(d, null, P(9, 11)).draft
    const r = click(d, s, P(12, 8))
    expect(r.doc).toBeUndefined()
    expect(r.draft!.points).toEqual([P(9, 11), P(12, 11), P(12, 8)])
  })

  it('finishing on a connector writes a normalized, valid pipe and keeps the tool on', () => {
    const d = ac5Parts()
    const { doc, draft } = play(d, [[9, 11], [12, 11], [12, 8], [20, 8], [20, 11]])
    expect(draft).toBeNull()
    expect(doc.pipes).toEqual([
      {
        id: 'P1',
        a: { id: 'B1', port: 'out' },
        b: { id: 'C1', port: 'in' },
        route: [P(9, 11), P(12, 11), P(12, 8), P(20, 8), P(20, 11)],
      },
    ])
    expect(Object.keys(doc.pipes[0])).toEqual(['id', 'a', 'b', 'route'])
    expect(doc.nodes).toEqual([])
    expect(d.pipes).toEqual([]) // input not mutated
    expectValid(doc)
  })

  it('an L on the finishing click is expanded (horizontal first, then vertical)', () => {
    const { doc } = play(ac5Parts(), [[9, 11], [20, 15]])
    expect(doc.pipes[0].route).toEqual([P(9, 11), P(20, 11), P(20, 15)])
    // (9,11) -> (20,15) ends on C2 in: horizontal first
    expect(doc.pipes[0].b).toEqual({ id: 'C2', port: 'in' })
    expectValid(doc)
  })

  it('collinear bends are normalized away', () => {
    const { doc } = play(ac5Parts(), [[9, 11], [12, 11], [15, 11], [20, 11]])
    expect(doc.pipes[0].route).toEqual([P(9, 11), P(20, 11)])
    expectValid(doc)
  })

  it('a pipe may start on empty grid and end on a port (a is open)', () => {
    const { doc } = play(ac5Parts(), [[15, 5], [20, 5], [20, 11]])
    expect(doc.pipes[0]).toEqual({ id: 'P1', b: { id: 'C1', port: 'in' }, route: [P(15, 5), P(20, 5), P(20, 11)] })
    expectValid(doc)
  })

  it('ends on a junction without creating anything', () => {
    const d = withLine()
    const { doc } = play(d, [[9, 11], [12, 11], [12, 3]])
    expect(doc.nodes).toHaveLength(2)
    expect(doc.pipes).toHaveLength(2)
    expect(doc.pipes[1]).toEqual({ id: 'P2', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [P(9, 11), P(12, 11), P(12, 3)] })
    expectValid(doc)
  })

  it('starts on a junction', () => {
    const { doc } = play(withLine(), [[20, 3], [20, 11]])
    expect(doc.pipes[1]).toMatchObject({ a: { id: 'J2' }, b: { id: 'C1', port: 'in' } })
    expectValid(doc)
  })
})

describe('click: junction auto-split (16.7)', () => {
  it('ending on a pipe interior makes exactly one junction and splits the pipe in two', () => {
    const d = withLine() // P1: J1 (12,3) -> J2 (20,3), green, named
    const { doc } = play(d, [[20, 11], [18, 11], [18, 3]])
    // C1 in is (20,11): straight left to (18,11), then up to (18,3).
    expect(doc.nodes).toEqual([...d.nodes, { id: 'J3', position: P(18, 3) }])
    expect(doc.pipes.map((p) => p.id)).toEqual(['P1', 'P2', 'P3'])
    expect(doc.pipes[0]).toEqual({ id: 'P1', name: 'top', color: '#00ff00', a: { id: 'J1' }, b: { id: 'J3' }, route: [P(12, 3), P(18, 3)] })
    // The split-off pipe copies colour but not name.
    expect(doc.pipes[1]).toEqual({ id: 'P2', color: '#00ff00', a: { id: 'J3' }, b: { id: 'J2' }, route: [P(18, 3), P(20, 3)] })
    expect(doc.pipes[2]).toEqual({ id: 'P3', a: { id: 'C1', port: 'in' }, b: { id: 'J3' }, route: [P(20, 11), P(18, 11), P(18, 3)] })
    expectValid(doc)
  })

  it('splitting keeps the route up to the point and the rest on the new pipe (multi-bend)', () => {
    const d = ac5Parts()
    d.nodes.push({ id: 'J1', position: P(14, 3) })
    d.pipes.push({ id: 'P1', a: { id: 'J1' }, b: { id: 'C1', port: 'in' }, route: [P(14, 3), P(14, 8), P(20, 8), P(20, 11)] })
    const { doc } = play(d, [[17, 12], [17, 8]])
    expect(doc.pipes[0].route).toEqual([P(14, 3), P(14, 8), P(17, 8)])
    expect(doc.pipes[1]).toMatchObject({ id: 'P2', a: { id: 'J2' }, b: { id: 'C1', port: 'in' } })
    expect(doc.pipes[1].route).toEqual([P(17, 8), P(20, 8), P(20, 11)])
    expectValid(doc)
  })

  it('landing on a bend splits there without duplicating the bend point', () => {
    const d = withOpenPipe() // P1 bends at (12,11) and (12,6), open end (16,6)
    const { doc } = play(d, [[12, 15], [12, 11]])
    expect(doc.nodes).toEqual([{ id: 'J1', position: P(12, 11) }])
    expect(doc.pipes.map((p) => p.id)).toEqual(['P1', 'P2', 'P3'])
    expect(doc.pipes[0]).toEqual({ id: 'P1', name: 'main', color: '#ff0000', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [P(9, 11), P(12, 11)] })
    expect(doc.pipes[1]).toEqual({ id: 'P2', color: '#ff0000', a: { id: 'J1' }, route: [P(12, 11), P(12, 6), P(16, 6)] }) // open end stays open
    expect(doc.pipes[2].b).toEqual({ id: 'J1' })
    expectValid(doc)
  })

  it('landing on an open end attaches it to a new junction, with no split', () => {
    const d = withOpenPipe()
    const { doc } = play(d, [[20, 11], [16, 11], [16, 6]])
    expect(doc.nodes).toEqual([{ id: 'J1', position: P(16, 6) }])
    expect(doc.pipes).toHaveLength(2)
    expect(doc.pipes[0]).toEqual({ id: 'P1', name: 'main', color: '#ff0000', a: { id: 'B1', port: 'out' }, b: { id: 'J1' }, route: [P(9, 11), P(12, 11), P(12, 6), P(16, 6)] })
    expect(doc.pipes[1]).toMatchObject({ id: 'P2', a: { id: 'C1', port: 'in' }, b: { id: 'J1' } })
    expectValid(doc)
  })

  it('starting on a pipe splits it too, and starting on an open end attaches a junction', () => {
    const d = withLine()
    const r = play(d, [[16, 3], [16, 8]])
    expect(r.doc).toBe(d) // nothing is committed while drawing
    expect(r.draft).not.toBeNull()
    const e = escape(d, r.draft)
    expect(e.doc!.nodes[e.doc!.nodes.length - 1]).toEqual({ id: 'J3', position: P(16, 3) })
    expect(e.doc!.pipes.map((p) => p.id)).toEqual(['P1', 'P2', 'P3'])
    expect(e.doc!.pipes[2]).toEqual({ id: 'P3', a: { id: 'J3' }, route: [P(16, 3), P(16, 8)] })
    expectValid(e.doc!)

    const o = withOpenPipe()
    const s = play(o, [[16, 6], [16, 10]]).draft
    const f = escape(o, s)
    expect(f.doc!.nodes).toEqual([{ id: 'J1', position: P(16, 6) }])
    expect(f.doc!.pipes[0].b).toEqual({ id: 'J1' })
    expect(f.doc!.pipes).toHaveLength(2)
  })

  it('ids follow the 16.6 order: start junction, start split, end junction, end split, drawn pipe', () => {
    const d = ac5Parts()
    d.nodes.push({ id: 'J1', position: P(1, 1) }, { id: 'J2', position: P(30, 30) })
    d.pipes.push(
      { id: 'P1', a: { id: 'J1' }, b: { id: 'J2' }, color: '#111111', route: [P(1, 1), P(1, 4), P(30, 4), P(30, 30)] }, // start lands here
      { id: 'P5', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(1, 1), P(40, 1), P(40, 30), P(30, 30)] },
    )
    // start (10,4) interior of P1; end (40,10) interior of P5
    const { doc } = play(d, [[10, 4], [10, 10], [40, 10]])
    expect(doc.nodes.map((n) => n.id)).toEqual(['J1', 'J2', 'J3', 'J4'])
    expect(doc.nodes[2].position).toEqual(P(10, 4))
    expect(doc.nodes[3].position).toEqual(P(40, 10))
    // P1 split -> P6; P5 split -> P7; drawn pipe -> P8
    expect(doc.pipes.map((p) => p.id)).toEqual(['P1', 'P6', 'P5', 'P7', 'P8'])
    expect(doc.pipes[4]).toMatchObject({ id: 'P8', a: { id: 'J3' }, b: { id: 'J4' } })
    expect(doc.pipes[1].color).toBe('#111111')
    expectValid(doc)
  })

  it('start and end on the same original pipe: the second landing finds the half that holds it', () => {
    const d = withLine() // P1 J1 (12,3) .. J2 (20,3)
    const { doc } = play(d, [[14, 3], [14, 6], [18, 6], [18, 3]])
    expect(doc.nodes.map((n) => n.id)).toEqual(['J1', 'J2', 'J3', 'J4'])
    // P1: J1..J3 (12..14), P2: J3..J4 (14..18), P3: J4..J2 (18..20), P4 drawn J3..J4
    const byId = Object.fromEntries(doc.pipes.map((p) => [p.id, p]))
    expect(byId.P1).toMatchObject({ a: { id: 'J1' }, b: { id: 'J3' }, route: [P(12, 3), P(14, 3)] })
    expect(byId.P2).toMatchObject({ a: { id: 'J3' }, b: { id: 'J4' }, route: [P(14, 3), P(18, 3)] })
    expect(byId.P3).toMatchObject({ a: { id: 'J4' }, b: { id: 'J2' }, route: [P(18, 3), P(20, 3)] })
    expect(byId.P4).toMatchObject({ a: { id: 'J3' }, b: { id: 'J4' }, route: [P(14, 3), P(14, 6), P(18, 6), P(18, 3)] })
    expectValid(doc)
  })

  it('a pipe drawn across another without a click there creates no junction and changes neither', () => {
    const d = withLine() // P1 along y=3 from x=12 to 20
    const { doc } = play(d, [[16, 0], [16, 6], [25, 6], [25, 11]])
    expect(doc.nodes).toEqual(d.nodes)
    expect(doc.pipes).toEqual(d.pipes) // draft still open, nothing committed
    const s = play(d, [[16, 0], [16, 6]]).draft
    const e = escape(d, s)
    expect(e.doc!.nodes).toEqual(d.nodes)
    expect(e.doc!.pipes[0]).toEqual(d.pipes[0])
    expect(e.doc!.pipes[1]).toEqual({ id: 'P2', route: [P(16, 0), P(16, 6)] })
    expectValid(e.doc!)
  })
})

describe('click: refusals', () => {
  it('an occupied connector, on the first click and on a finishing click', () => {
    const d = withOpenPipe()
    const first = click(d, null, P(9, 11))
    expect(first.draft).toBeNull()
    expect(first.notice).toBe('Connector B1 out already has a pipe')
    expect(first.doc).toBeUndefined()

    const s = click(d, null, P(20, 15)).draft!
    const r = click(d, s, P(9, 11))
    expect(r.draft).toBe(s)
    expect(r.notice).toBe('Connector B1 out already has a pipe')
    expect(r.doc).toBeUndefined()
  })

  it('a component body', () => {
    const d = ac5Parts()
    const s = click(d, null, P(30, 11)).draft!
    const r = click(d, s, P(22, 11))
    expect(r).toEqual({ draft: s, notice: 'Click a connector, a junction, a pipe or empty grid' })
    expect(click(d, null, P(22, 12)).notice).toBe('Click a connector, a junction, a pipe or empty grid')
  })

  it('the last point', () => {
    const d = ac5Parts()
    const s = click(d, null, P(30, 11)).draft!
    expect(click(d, s, P(30, 11))).toMatchObject({ draft: s, notice: expect.any(String) })
    const s2 = click(d, s, P(34, 11)).draft!
    const r = click(d, s2, P(34, 11))
    expect(r.draft).toBe(s2)
    expect(r.notice).toBeDefined()
    expect(r.doc).toBeUndefined()
  })

  it('a segment that doubles back, in line and as the first leg of an L', () => {
    const d = ac5Parts()
    const s = play(d, [[30, 11], [34, 11]]).draft! // last segment goes right
    const back = click(d, s, P(32, 11)) // straight back over it
    expect(back.draft).toBe(s)
    expect(back.notice).toBe('A pipe cannot double back along itself')
    const down = play(d, [[30, 11], [30, 15]]).draft! // last segment goes down
    const up = click(d, down, P(30, 13))
    expect(up.notice).toBe('A pipe cannot double back along itself')
    expect(up.draft).toBe(down)
  })

  it('does not refuse continuing straight, or turning', () => {
    const d = ac5Parts()
    const s = play(d, [[30, 11], [34, 11]]).draft!
    expect(click(d, s, P(40, 11)).notice).toBeUndefined()
    expect(click(d, s, P(34, 15)).notice).toBeUndefined()
    expect(click(d, s, P(30, 15)).notice).toBeUndefined() // L goes vertical first, no doubling back
  })

  it('finishing on the start object itself, a port or a junction', () => {
    const d = ac5Parts()
    const r = play(d, [[20, 11], [20, 8], [24, 8], [24, 11]]) // C1 in ... C1 out
    expect(r.notices).toEqual(['A pipe cannot connect an object to itself'])
    expect(r.doc.pipes).toEqual([])
    expect(r.draft).not.toBeNull()

    const j = withLine() // J1 (12,3): loop back to the same junction
    const r2 = play(j, [[12, 3], [12, 6], [8, 6], [8, 3], [12, 3]])
    expect(r2.notices).toEqual(['A pipe cannot connect an object to itself'])
    expect(r2.doc.pipes).toHaveLength(1)
  })

  it('every refusal leaves the document untouched', () => {
    const d = withOpenPipe()
    const before = structuredClone(d)
    click(d, null, P(9, 11))
    click(d, null, P(22, 11))
    expect(d).toEqual(before)
  })
})

describe('escape', () => {
  it('with a segment finishes with b open (a open too when started on empty grid)', () => {
    const d = ac5Parts()
    const s = play(d, [[9, 11], [12, 11], [12, 8]]).draft
    const r = escape(d, s)
    expect(r.draft).toBeNull()
    expect(r.tool).toBeUndefined()
    expect(r.doc!.pipes).toEqual([{ id: 'P1', a: { id: 'B1', port: 'out' }, route: [P(9, 11), P(12, 11), P(12, 8)] }])
    expectValid(r.doc!)

    const e = escape(d, play(d, [[30, 30], [33, 30]]).draft)
    expect(e.doc!.pipes).toEqual([{ id: 'P1', route: [P(30, 30), P(33, 30)] }])
    expectValid(e.doc!)
  })

  it('with no segment commits nothing and discards the draft', () => {
    const d = ac5Parts()
    const s = click(d, null, P(9, 11)).draft
    expect(escape(d, s)).toEqual({ draft: null })
    // Starting on a pipe must not have split it either.
    const l = withLine()
    const s2 = click(l, null, P(16, 3)).draft
    const r = escape(l, s2)
    expect(r.doc).toBeUndefined()
    expect(l.nodes).toHaveLength(2)
  })

  it('with no draft asks the store to switch to select', () => {
    expect(escape(ac5Parts(), null)).toEqual({ draft: null, tool: 'select' })
  })
})

describe('P2-6 logic: scripted clicks build the AC5 system', () => {
  it('has 4 junctions with 3 pipes each, every port wired once, no open ends', () => {
    const clicks: [number, number][] = [
      // supply main: B1 out -> C1 in, with bends
      [9, 11], [12, 11], [12, 8], [20, 8], [20, 11],
      // C2 in and C3 in up to the supply main
      [20, 15], [18, 15], [18, 8],
      [20, 19], [16, 19], [16, 8],
      // return main: C1 out -> B1 in
      [24, 11], [26, 11], [26, 23], [5, 23], [5, 11],
      // C2 out and C3 out across to the return main
      [24, 15], [26, 15],
      [24, 19], [26, 19],
    ]
    const { doc, draft, notices } = play(ac5Parts(), clicks)
    expect(notices).toEqual([])
    expect(draft).toBeNull()
    expectValid(doc)

    expect(doc.nodes).toHaveLength(4)
    for (const n of doc.nodes) {
      const count = doc.pipes.filter((p) => p.a?.id === n.id || p.b?.id === n.id).length
      expect(count, n.id).toBe(3)
    }
    for (const c of doc.components) {
      for (const port of ['in', 'out'] as const) {
        const n = doc.pipes.filter((p) => (p.a?.id === c.id && p.a.port === port) || (p.b?.id === c.id && p.b.port === port)).length
        expect(n, `${c.id} ${port}`).toBe(1)
      }
    }
    for (const p of doc.pipes) {
      expect(p.a, p.id).toBeDefined()
      expect(p.b, p.id).toBeDefined()
    }
    // 2 splits of the supply main (3 pipes), 2 of the return main (3 pipes), 4 branches
    expect(doc.pipes).toHaveLength(10)
  })
})

describe('G1 to G3 on randomized click sequences', () => {
  it('every committed document reloads unchanged through parseDrawing', () => {
    let seed = 12345
    const rnd = (n: number): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed % n
    }
    let doc = ac5Parts()
    let draft: PipeDraft | null = null
    let commits = 0
    for (let i = 0; i < 600; i++) {
      const g = P(rnd(34) - 2, rnd(30) - 2)
      const r: PipeToolResult = rnd(25) === 0 ? escape(doc, draft) : click(doc, draft, g)
      draft = r.draft
      if (r.doc) {
        doc = r.doc
        commits += 1
        expectValid(doc)
      }
    }
    expect(commits).toBeGreaterThan(5)
  }, 30_000)
})

describe('R-VALID: range gate (refuse, never repair)', () => {
  const empty = (): SystemDescription => ({ version: 3, components: [], nodes: [], pipes: [], rooms: [], duct_nodes: [], ducts: [] })
  const roundTrips = (doc: SystemDescription) => {
    expect(parseDrawing(JSON.parse(JSON.stringify(doc))).ok).toBe(true)
  }

  for (const [name, a, ok, bad] of [
    ['positive', [999999, 0], [1000000, 0], [1000001, 0]],
    ['negative', [-999999, 0], [-1000000, 0], [-1000001, 0]],
  ] as const) {
    it(`Esc at the ${name} boundary: control commits and reloads`, () => {
      const d = empty()
      const s = click(d, null, P(a[0], a[1]))
      const m = click(d, s.draft, P(ok[0], ok[1]))
      const r = escape(d, m.draft)
      expect(r.doc).toBeDefined()
      expect(r.draft).toBeNull()
      roundTrips(r.doc!)
    })
    it(`Esc at the ${name} boundary: one cell out is refused at the click, draft kept, nothing committed`, () => {
      const d = empty()
      const s = click(d, null, P(a[0], a[1]))
      const m = click(d, s.draft, P(bad[0], bad[1]))
      expect(m.notice).toBe(NOTICE_OUT_OF_RANGE)
      expect(m.draft).toEqual(s.draft)
      expect(m.doc).toBeUndefined()
      expect(escape(d, m.draft).doc).toBeUndefined()
      expect(d.pipes).toEqual([])
    })
  }

  it('Esc gate: a draft that would not reopen returns no doc, keeps the draft, sets the notice', () => {
    const d = empty()
    const bad: PipeDraft = { start: { kind: 'empty', point: P(0, 0) }, points: [P(0, 0), P(1000001, 0)] }
    const before = structuredClone(bad)
    const r = escape(d, bad)
    expect(r.doc).toBeUndefined()
    expect(r.draft).toEqual(before)
    expect(r.notice).toBe(NOTICE_OUT_OF_RANGE)
    expect(d.pipes).toEqual([])
  })

  it('click gate: a finishing click on a draft that would not reopen is refused unchanged', () => {
    const d = empty()
    d.nodes.push({ id: 'J1', position: P(0, 5) })
    const bad: PipeDraft = { start: { kind: 'empty', point: P(0, 1000001) }, points: [P(0, 1000001)] }
    const before = structuredClone(bad)
    const r = click(d, bad, P(0, 5))
    expect(r.doc).toBeUndefined()
    expect(r.draft).toEqual(before)
    expect(r.notice).toBe(NOTICE_OUT_OF_RANGE)
    expect(d.pipes).toEqual([])
  })

  it('a fractional click is refused, with or without a draft; a whole-number click is the control', () => {
    const d = empty()
    expect(click(d, null, P(0.5, 0))).toEqual({ draft: null, notice: NOTICE_OUT_OF_RANGE })
    const s = click(d, null, P(0, 0))
    expect(s.notice).toBeUndefined()
    const r1 = click(d, s.draft, P(0, 0.5))
    expect(r1.draft).toEqual(s.draft)
    expect(r1.doc).toBeUndefined()
    expect(r1.notice).toBe(NOTICE_OUT_OF_RANGE)
    expect(click(d, s.draft, P(Number.NaN, 0)).notice).toBe(NOTICE_OUT_OF_RANGE)
    expect(click(d, s.draft, P(0, 3)).notice).toBeUndefined()
  })

  const boundaryPipe = (): SystemDescription => {
    const d = empty()
    d.nodes.push({ id: 'J1', position: P(1000000, 0) }, { id: 'J2', position: P(1000000, 10) })
    d.pipes.push({ id: 'P1', a: { id: 'J1' }, b: { id: 'J2' }, route: [P(1000000, 0), P(1000000, 10)] })
    return d
  }
  it('split control: a bend at x=999999 commits two splits that reload', () => {
    const d = boundaryPipe()
    roundTrips(d)
    const { doc, notices } = play(d, [[1000000, 4], [999999, 4], [1000000, 8]])
    expect(notices).toEqual([])
    expect(doc.nodes).toHaveLength(4)
    expect(doc.pipes).toHaveLength(4)
    roundTrips(doc)
  })
  it('split refusal: a bend at x=1000001 is refused at the click; no junction or split appears', () => {
    const d = boundaryPipe()
    const before = structuredClone(d)
    const s = click(d, null, P(1000000, 4))
    const bad = click(d, s.draft, P(1000001, 4))
    expect(bad.notice).toBe(NOTICE_OUT_OF_RANGE)
    expect(bad.doc).toBeUndefined()
    expect(bad.draft).toEqual(s.draft)
    expect(d).toEqual(before)
  })

  const boiler = (x: number): SystemDescription => {
    const d = empty()
    d.components.push({ id: 'B1', type: 'boiler', position: P(x, 0), parameters: { supply_temp_f: 180 } })
    return d
  }
  it('port anchor control: boiler one cell inward, landing on its out port commits and reloads', () => {
    const d = boiler(999998) // out anchor (1000000,0)
    roundTrips(d)
    const { doc, notices } = play(d, [[1000000, 2], [1000000, 0]])
    expect(notices).toEqual([])
    expect(doc.pipes).toHaveLength(1)
    expect(doc.pipes[0].b).toEqual({ id: 'B1', port: 'out' })
    roundTrips(doc)
  })
  it('port anchor refusal: out anchor at (1000001,0) is refused, no doc', () => {
    const d = boiler(999999) // out anchor (1000001,0)
    roundTrips(d)
    const s = click(d, null, P(1000000, 2))
    const r = click(d, s.draft, P(1000001, 0))
    expect(r.doc).toBeUndefined()
    expect(r.draft).toEqual(s.draft)
    expect(r.notice).toBe(NOTICE_OUT_OF_RANGE)
  })
})
