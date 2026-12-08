// P2-T12 tester tests: independent of pipe.test.tsx. Clicks go through the real
// dispatcher -> store -> pipeTool. Mirrors the real-browser run of the AC5 system.
import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseDrawing } from '../../model/checkDrawing'
import { portAnchor } from '../../model/geometry'
import type { GridPoint, SystemDescription } from '../../model/schema'
import { EMPTY_DOC, useFluidStore } from '../../store'
import { createDispatcher, type PointerEventLike } from '../gestures'

const st = () => useFluidStore.getState()

const coil = (id: string, y: number) => ({
  id,
  type: 'coil',
  position: { x: 30, y },
  airside: { position: { x: 30, y } },
  parameters: { coil_type: 'direct_load', load_btu_hr: 60000, dt_f: 20, mode: 'heating' },
})
const B1 = { id: 'B1', type: 'boiler', position: { x: 8, y: 15 }, parameters: { supply_temp_f: 180 } }
const C1 = coil('C1', 10)
const C2 = coil('C2', 17)
const C3 = coil('C3', 23)
const doc0 = () =>
  ({ ...EMPTY_DOC, components: [B1, C1, C2, C3] }) as unknown as SystemDescription
const A = (c: object, port: 'in' | 'out') => portAnchor(c as never, port)
const at = (g: GridPoint, dx: number, dy: number): GridPoint => ({ x: g.x + dx, y: g.y + dy })

const disp = createDispatcher((x, y) => ({ x, y }))
const ev = (x: number, y: number): PointerEventLike => ({
  button: 0,
  clientX: x,
  clientY: y,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  target: null,
})
const click = (g: GridPoint) =>
  act(() => {
    disp.pointerDown(ev(g.x, g.y))
    disp.pointerUp(ev(g.x, g.y))
  })
const draw = (...pts: GridPoint[]) => pts.forEach(click)
const draft = () => {
  const t = st().tool
  return t.kind === 'pipe' ? t.draft : null
}

beforeEach(() => {
  st().resetDocument(doc0())
  st().setResult(null)
  st().setTool({ kind: 'pipe', draft: null })
  st().showNotice(null)
  st().setPointer(null)
})

type End = { id: string; port?: string } | undefined
const key = (e: End) => (e ? e.id + (e.port ? '.' + e.port : '') : 'OPEN')

describe('P2-T12 tester: AC5 drawn by clicks only', () => {
  function drawAc5() {
    const bo = A(B1, 'out')
    const bi = A(B1, 'in')
    draw(bo, at(bo, 9, 0), at(bo, 9, -5), A(C1, 'in')) // supply to C1 with two bends
    draw(A(C2, 'in'), at(bo, 5, 2), at(bo, 5, 0)) // ends on pipe: junction
    draw(A(C3, 'in'), at(bo, 2, 8), at(bo, 2, 0)) // ends on pipe: junction
    const c1o = A(C1, 'out')
    draw(c1o, at(c1o, 4, 0), at(c1o, 4, 19), at(bi, -2, 14), at(bi, -2, 0), bi) // return
    draw(A(C2, 'out'), at(A(C2, 'out'), 4, 0)) // lands on return pipe: junction
    draw(A(C3, 'out'), at(A(C3, 'out'), 4, 0)) // lands on return pipe: junction
  }

  it('P2-6: 10 pipes, 4 junctions of 3 pipes, no open ends, every connector used once, valid doc', () => {
    drawAc5()
    const d = st().doc
    expect(st().notice).toBeNull()
    expect(d.nodes).toHaveLength(4)
    expect(d.pipes).toHaveLength(10)
    const deg: Record<string, number> = {}
    for (const p of d.pipes)
      for (const e of [p.a, p.b]) deg[key(e as End)] = (deg[key(e as End)] ?? 0) + 1
    expect(deg.OPEN).toBeUndefined()
    for (const n of d.nodes) expect(deg[n.id]).toBe(3)
    for (const k of ['B1.out', 'B1.in', 'C1.in', 'C1.out', 'C2.in', 'C2.out', 'C3.in', 'C3.out'])
      expect(deg[k]).toBe(1)
    expect(draft()).toBeNull()
    expect(st().tool.kind).toBe('pipe')
    expect(parseDrawing(JSON.parse(JSON.stringify(d))).ok).toBe(true)
  })

  it('P2-6: supply and return are connected through the junctions as in AC5', () => {
    drawAc5()
    const adj = new Map<string, Set<string>>()
    const link = (a: string, b: string) => {
      if (!adj.has(a)) adj.set(a, new Set())
      if (!adj.has(b)) adj.set(b, new Set())
      adj.get(a)!.add(b)
      adj.get(b)!.add(a)
    }
    for (const p of st().doc.pipes) link(key(p.a as End), key(p.b as End))
    const reach = (s: string, t: string) => {
      const seen = new Set([s])
      const q = [s]
      while (q.length) {
        const u = q.shift()!
        if (u === t) return true
        for (const v of adj.get(u) ?? []) if (!seen.has(v)) {
          seen.add(v)
          q.push(v)
        }
      }
      return false
    }
    for (const c of ['C1', 'C2', 'C3']) {
      expect(reach('B1.out', c + '.in')).toBe(true)
      expect(reach(c + '.out', 'B1.in')).toBe(true)
    }
    // pipes only touch junctions at supply or return side, never join supply and return
    expect(reach('B1.out', 'B1.in')).toBe(false)
  })

  it('P2-6: undo of the last pipe removes the drawn pipe and the split together (one step): 8 pipes, 3 junctions', () => {
    drawAc5()
    act(() => st().undo())
    expect(st().doc.pipes).toHaveLength(8)
    expect(st().doc.nodes).toHaveLength(3)
  })
})

describe('P2-T12 tester: crossings, refusals, Esc, hover', () => {
  it('P2-7: a pipe whose middle crosses another pipe adds no junction and does not split it', () => {
    const bo = A(B1, 'out')
    draw(bo, at(bo, 9, 0), at(bo, 9, -5), A(C1, 'in'))
    const first = JSON.stringify(st().doc.pipes[0])
    draw(A(C2, 'in'), at(bo, 13, -2), at(bo, 5, -2), at(bo, 5, 3), at(A(B1, 'in'), 0, 3), A(B1, 'in'))
    expect(st().doc.nodes).toHaveLength(0)
    expect(st().doc.pipes).toHaveLength(2)
    expect(JSON.stringify(st().doc.pipes[0])).toBe(first)
  })

  it('P2-7: ending on a pipe interior gives exactly one junction, which splits that pipe into two', () => {
    const bo = A(B1, 'out')
    draw(bo, at(bo, 9, 0), at(bo, 9, -5), A(C1, 'in'))
    draw(A(C3, 'in'), at(bo, 2, 8), at(bo, 2, 0))
    const d = st().doc
    expect(d.nodes).toHaveLength(1)
    expect(d.pipes).toHaveLength(3)
    const j = d.nodes[0].id
    expect(d.pipes.filter((p) => key(p.a as End) === j || key(p.b as End) === j)).toHaveLength(3)
    expect(d.pipes.some((p) => key(p.a as End) === 'B1.out' && key(p.b as End) === 'C1.in')).toBe(false)
  })

  it('P2-8: first Esc keeps an open-ended pipe and the tool; second Esc selects; clicks then do nothing', () => {
    const bo = A(B1, 'out')
    draw(bo, at(bo, 9, 0))
    act(() => st().pipeEscape())
    expect(st().doc.pipes).toHaveLength(1)
    expect(st().doc.pipes[0].b).toBeUndefined()
    expect(draft()).toBeNull()
    expect(st().tool.kind).toBe('pipe')
    act(() => st().pipeEscape())
    expect(st().tool.kind).toBe('select')
    click(A(C1, 'in'))
    expect(st().tool.kind).toBe('select')
    expect(st().doc.pipes).toHaveLength(1)
  })

  it('P2-8: Esc with only a start point discards the draft without adding a pipe', () => {
    click(A(C1, 'in'))
    expect(draft()).not.toBeNull()
    act(() => st().pipeEscape())
    expect(st().doc.pipes).toHaveLength(0)
    expect(draft()).toBeNull()
    expect(st().tool.kind).toBe('pipe')
  })

  it('occupied connector: refused on both an out and an in, notice shown, draft kept, then the draft still completes', () => {
    const bo = A(B1, 'out')
    draw(bo, at(bo, 9, 0), at(bo, 9, -5), A(C1, 'in'))
    draw(A(C2, 'in'), at(A(C2, 'in'), -4, 0))
    const kept = draft()
    click(bo)
    expect(st().notice).toMatch(/already has a pipe/)
    expect(draft()).toEqual(kept)
    st().showNotice(null)
    click(A(C1, 'in'))
    expect(st().notice).toMatch(/already has a pipe/)
    expect(draft()).toEqual(kept)
    expect(st().doc.pipes).toHaveLength(1)
    click(A(C3, 'out'))
    expect(st().doc.pipes).toHaveLength(2)
    expect(draft()).toBeNull()
  })

  it('a pipe from a component connector to its own other connector is refused with a notice and the draft is kept', () => {
    draw(A(C2, 'in'), at(A(C2, 'in'), 2, 0))
    const kept = draft()
    click(A(C2, 'out'))
    expect(st().notice).toMatch(/connect an object to itself/)
    expect(st().doc.pipes).toHaveLength(0)
    expect(draft()).toEqual(kept)
  })
})
