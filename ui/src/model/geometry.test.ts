import { describe, expect, it } from 'vitest'
import {
  anchorOf,
  componentBox,
  crossings,
  defaultRoute,
  locateOnRoute,
  normalize,
  normalizeRoute,
  pointInRect,
  portAnchor,
  segments,
} from './geometry'
import type { Component, GridPoint, Pipe, SystemDescription } from './schema'

const P = (x: number, y: number): GridPoint => ({ x, y })
const R = (...xy: [number, number][]): GridPoint[] => xy.map(([x, y]) => P(x, y))

const boiler: Component = {
  id: 'B1',
  type: 'boiler',
  position: P(10, 5),
  parameters: { supply_temp_f: 180 },
}

function doc(pipes: Pipe[], nodes: { id: string; x: number; y: number }[] = []): SystemDescription {
  return {
    version: 3,
    rooms: [],
    duct_nodes: [],
    ducts: [],
    components: [boiler],
    nodes: nodes.map((n) => ({ id: n.id, position: P(n.x, n.y) })),
    pipes,
  }
}

function pipe(id: string, route: GridPoint[]): Pipe {
  return { id, route }
}

/** G1 + G2 on a whole route. */
function expectG1G2(route: GridPoint[]): void {
  for (let i = 1; i < route.length; i++) {
    const dx = route[i].x !== route[i - 1].x
    const dy = route[i].y !== route[i - 1].y
    expect(dx !== dy).toBe(true)
  }
  for (let i = 1; i < route.length - 1; i++) {
    const a = route[i - 1]
    const b = route[i]
    const c = route[i + 1]
    expect(a.x === b.x && b.x === c.x).toBe(false)
    expect(a.y === b.y && b.y === c.y).toBe(false)
  }
}

describe('component geometry', () => {
  it('componentBox is 4x2 cells around the centre', () => {
    expect(componentBox(boiler)).toEqual({ x: 8, y: 4, w: 4, h: 2 })
  })

  it('portAnchor: in = x-2, out = x+2, same y', () => {
    expect(portAnchor(boiler, 'in')).toEqual(P(8, 5))
    expect(portAnchor(boiler, 'out')).toEqual(P(12, 5))
  })

  it('anchorOf resolves component ports and junction positions, null otherwise', () => {
    const d = doc([], [{ id: 'J1', x: 3, y: 4 }])
    expect(anchorOf(d, { id: 'B1', port: 'out' })).toEqual(P(12, 5))
    expect(anchorOf(d, { id: 'B1', port: 'in' })).toEqual(P(8, 5))
    expect(anchorOf(d, { id: 'J1' })).toEqual(P(3, 4))
    expect(anchorOf(d, { id: 'B1' })).toBeNull()
    expect(anchorOf(d, { id: 'nope' })).toBeNull()
  })

  it('never returns -0', () => {
    const c = { position: P(2, 0) }
    const a = portAnchor(c, 'in')
    expect(Object.is(a.x, 0)).toBe(true)
  })
})

describe('pointInRect', () => {
  const r = { x: 0, y: 0, w: 4, h: 2 }
  it('includes edges and corners, excludes outside, handles fractions', () => {
    expect(pointInRect(r, P(0, 0))).toBe(true)
    expect(pointInRect(r, P(4, 2))).toBe(true)
    expect(pointInRect(r, P(2, 1))).toBe(true)
    expect(pointInRect(r, P(4.5, 1))).toBe(false)
    expect(pointInRect(r, P(-1, 1))).toBe(false)
    expect(pointInRect(r, P(1.5, 2.1))).toBe(false)
    expect(pointInRect(r, P(1.5, 1.9))).toBe(true)
  })
})

describe('normalize (G2)', () => {
  it('leaves an already-normalized route alone', () => {
    const r = R([0, 0], [3, 0], [3, 2], [5, 2])
    expect(normalize(r)).toEqual(r)
  })

  it('straight run: removes the redundant middle point', () => {
    expect(normalize(R([0, 0], [1, 0], [3, 0]))).toEqual(R([0, 0], [3, 0]))
    expect(normalize(R([2, 0], [2, 4], [2, 9]))).toEqual(R([2, 0], [2, 9]))
    expect(normalize(R([0, 0], [1, 0], [2, 0], [3, 0], [3, 5]))).toEqual(R([0, 0], [3, 0], [3, 5]))
  })

  it('doubled back: (0,0)→(3,0)→(1,0) becomes (0,0)→(1,0)', () => {
    expect(normalize(R([0, 0], [3, 0], [1, 0]))).toEqual(R([0, 0], [1, 0]))
    expect(normalize(R([0, 0], [0, 4], [0, -2]))).toEqual(R([0, 0], [0, -2]))
  })

  it('doubled back in the middle of a longer route keeps the bends', () => {
    expect(normalize(R([0, 0], [3, 0], [3, 2], [3, 1], [6, 1]))).toEqual(R([0, 0], [3, 0], [3, 1], [6, 1]))
  })

  it('removes repeated points', () => {
    expect(normalize(R([0, 0], [0, 0], [2, 0], [2, 0], [2, 3]))).toEqual(R([0, 0], [2, 0], [2, 3]))
  })

  it('repeats until stable (cascading collapse)', () => {
    expect(normalize(R([0, 0], [5, 0], [5, 3], [5, 0], [8, 0]))).toEqual(R([0, 0], [8, 0]))
  })

  it('collapse to one point when both ends coincide', () => {
    expect(normalize(R([2, 2], [2, 2]))).toEqual(R([2, 2]))
    expect(normalize(R([0, 0], [3, 0], [0, 0]))).toEqual(R([0, 0]))
  })

  it('does not mutate its input and returns new objects', () => {
    const r = R([0, 0], [1, 0], [3, 0])
    const copy = JSON.parse(JSON.stringify(r))
    const out = normalize(r)
    expect(r).toEqual(copy)
    expect(out[0]).not.toBe(r[0])
  })

  it('keeps both end points', () => {
    const r = R([1, 1], [4, 1], [2, 1], [2, 5], [2, 3])
    const n = normalize(r)
    expect(n[0]).toEqual(r[0])
    expect(n[n.length - 1]).toEqual(r[r.length - 1])
  })
})

describe('normalizeRoute (collapse → detour)', () => {
  it('uses the defaultRoute detour when one point is left', () => {
    expect(normalizeRoute(R([0, 0], [3, 0], [0, 0]))).toEqual(defaultRoute(P(0, 0), P(0, 0)))
    expect(normalizeRoute(R([4, 4], [4, 4]))).toEqual(R([4, 4], [5, 4], [5, 5], [4, 5], [4, 4]))
  })
  it('otherwise equals normalize', () => {
    const r = R([0, 0], [3, 0], [1, 0])
    expect(normalizeRoute(r)).toEqual(R([0, 0], [1, 0]))
  })
})

describe('defaultRoute', () => {
  it('straight when sharing x or y', () => {
    expect(defaultRoute(P(0, 0), P(5, 0))).toEqual(R([0, 0], [5, 0]))
    expect(defaultRoute(P(2, 7), P(2, 1))).toEqual(R([2, 7], [2, 1]))
  })

  it('Z route with floor midpoint', () => {
    expect(defaultRoute(P(0, 0), P(4, 2))).toEqual(R([0, 0], [2, 0], [2, 2], [4, 2]))
    expect(defaultRoute(P(0, 0), P(5, 2))).toEqual(R([0, 0], [2, 0], [2, 2], [5, 2]))
    expect(defaultRoute(P(-5, 0), P(0, 3))).toEqual(R([-5, 0], [-3, 0], [-3, 3], [0, 3]))
  })

  it('points one cell apart', () => {
    expect(defaultRoute(P(0, 0), P(1, 1))).toEqual(R([0, 0], [0, 1], [1, 1])) // m = 0: repeated point removed
    expect(defaultRoute(P(0, 0), P(0, 1))).toEqual(R([0, 0], [0, 1]))
    expect(defaultRoute(P(0, 0), P(1, 0))).toEqual(R([0, 0], [1, 0]))
  })

  it('equal points: fixed detour that closes on p', () => {
    expect(defaultRoute(P(3, 3), P(3, 3))).toEqual(R([3, 3], [4, 3], [4, 4], [3, 4], [3, 3]))
  })

  it('never emits -0', () => {
    const r = defaultRoute(P(-1, 0), P(1, 2))
    for (const p of r) {
      expect(Object.is(p.x, -0)).toBe(false)
      expect(Object.is(p.y, -0)).toBe(false)
    }
  })

  it('property table: 100+ point pairs satisfy G1, G2 and keep both ends', () => {
    const vals = [-3, -1, 0, 1, 2, 5, 6]
    const pairs: [GridPoint, GridPoint][] = []
    for (const px of vals) for (const py of vals.slice(0, 4)) {
      for (const qx of [px, px + 1, px - 1, 4]) for (const qy of [py, py + 1, 3]) {
        pairs.push([P(px, py), P(qx, qy)])
      }
    }
    expect(pairs.length).toBeGreaterThanOrEqual(50)
    for (const [p, q] of pairs) {
      const r = defaultRoute(p, q)
      expect(r[0]).toEqual(p)
      expect(r[r.length - 1]).toEqual(q)
      expect(r.length).toBeGreaterThanOrEqual(2)
      expectG1G2(r)
    }
  })
})

describe('segments', () => {
  it('lists consecutive segments with orientation', () => {
    const s = segments(R([0, 0], [3, 0], [3, 2]))
    expect(s).toEqual([
      { index: 0, from: P(0, 0), to: P(3, 0), horizontal: true },
      { index: 1, from: P(3, 0), to: P(3, 2), horizontal: false },
    ])
  })
  it('is empty for fewer than 2 points', () => {
    expect(segments([])).toEqual([])
    expect(segments(R([1, 1]))).toEqual([])
  })
})

describe('locateOnRoute', () => {
  const route = R([0, 0], [4, 0], [4, 3], [8, 3])
  it('end', () => {
    expect(locateOnRoute(route, P(0, 0))).toEqual({ kind: 'end', index: 0 })
    expect(locateOnRoute(route, P(8, 3))).toEqual({ kind: 'end', index: 3 })
  })
  it('bend', () => {
    expect(locateOnRoute(route, P(4, 0))).toEqual({ kind: 'bend', index: 1 })
    expect(locateOnRoute(route, P(4, 3))).toEqual({ kind: 'bend', index: 2 })
  })
  it('interior gives the segment index, both directions', () => {
    expect(locateOnRoute(route, P(2, 0))).toEqual({ kind: 'interior', index: 0 })
    expect(locateOnRoute(route, P(4, 2))).toEqual({ kind: 'interior', index: 1 })
    expect(locateOnRoute(route, P(6, 3))).toEqual({ kind: 'interior', index: 2 })
    expect(locateOnRoute(R([5, 5], [5, 1]), P(5, 3))).toEqual({ kind: 'interior', index: 0 })
  })
  it('null when off the route', () => {
    expect(locateOnRoute(route, P(2, 1))).toBeNull()
    expect(locateOnRoute(route, P(9, 3))).toBeNull()
    expect(locateOnRoute(route, P(-1, 0))).toBeNull()
  })
})

describe('crossings', () => {
  it('a plus is one crossing; the vertical segment gets the gap', () => {
    const d = doc([pipe('H', R([0, 2], [6, 2])), pipe('V', R([3, 0], [3, 5]))])
    expect(crossings(d)).toEqual([
      {
        point: P(3, 2),
        vertical: { pipeId: 'V', segment: 0 },
        horizontal: { pipeId: 'H', segment: 0 },
      },
    ])
  })

  it('a T-touch is not a crossing', () => {
    const d = doc([pipe('H', R([0, 2], [6, 2])), pipe('V', R([3, 2], [3, 5]))])
    expect(crossings(d)).toEqual([])
    const d2 = doc([pipe('H', R([0, 2], [6, 2])), pipe('V', R([3, 0], [3, 2]))])
    expect(crossings(d2)).toEqual([])
  })

  it('an L corner touching another pipe at a bend is not a crossing', () => {
    const d = doc([pipe('H', R([0, 2], [6, 2])), pipe('V', R([3, 2], [3, 5], [8, 5]))])
    expect(crossings(d)).toEqual([])
  })

  it('a shared junction is not a crossing, even when both pass straight through it', () => {
    const d = doc(
      [pipe('H', R([0, 2], [6, 2])), pipe('V', R([3, 0], [3, 5]))],
      [{ id: 'J1', x: 3, y: 2 }],
    )
    expect(crossings(d)).toEqual([])
  })

  it('pipes meeting at a junction end point are not a crossing', () => {
    const d = doc(
      [pipe('H', R([0, 2], [3, 2])), pipe('V', R([3, 2], [3, 5]))],
      [{ id: 'J1', x: 3, y: 2 }],
    )
    expect(crossings(d)).toEqual([])
  })

  it('a self-crossing pipe is found', () => {
    // (0,2)→(6,2)→(6,4)→(3,4)→(3,0): the last segment crosses the first at (3,2)
    // and also passes (3,4), a bend, which is not a crossing.
    const d = doc([pipe('S', R([0, 2], [6, 2], [6, 4], [3, 4], [3, 0]))])
    expect(crossings(d)).toEqual([
      {
        point: P(3, 2),
        vertical: { pipeId: 'S', segment: 3 },
        horizontal: { pipeId: 'S', segment: 0 },
      },
    ])
  })

  it('collinear overlap is not a crossing', () => {
    const d = doc([pipe('A', R([0, 2], [6, 2])), pipe('B', R([3, 2], [9, 2])), pipe('C', R([1, 0], [1, 3])), pipe('D', R([1, 1], [1, 5]))])
    // C and D overlap vertically; A crosses C and D at (1,2).
    const found = crossings(d).map((c) => `${c.vertical.pipeId}x${c.horizontal.pipeId}@${c.point.x},${c.point.y}`)
    expect(found).toEqual(['CxA@1,2', 'DxA@1,2'])
    const onlyCollinear = doc([pipe('A', R([0, 2], [6, 2])), pipe('B', R([3, 2], [9, 2]))])
    expect(crossings(onlyCollinear)).toEqual([])
  })

  it('no pipes or one pipe: none', () => {
    expect(crossings(doc([]))).toEqual([])
    expect(crossings(doc([pipe('A', R([0, 0], [4, 0], [4, 4]))]))).toEqual([])
  })

  it('works regardless of segment direction', () => {
    const d = doc([pipe('H', R([6, 2], [0, 2])), pipe('V', R([3, 5], [3, 0]))])
    expect(crossings(d)).toHaveLength(1)
  })
})
