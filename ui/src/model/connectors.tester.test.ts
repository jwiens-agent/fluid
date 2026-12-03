// Independent tester checks for P3-T1 (hand-typed from PLAN 24.2, not read from connectors.ts).
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { portAnchor } from './geometry'
import { portSpot } from './connectors'
import type { Component } from './schema'

const root = `${process.cwd()}/..`
const v2 = `${root}/schema/examples/v2`
const mk = (schemaText: string) =>
  new Ajv2020({ strict: true, allErrors: true }).compile(JSON.parse(schemaText))

// [sides, switched, inDx, inDy, inSide, outDx, outDy, outSide]
const TABLE: Array<[string, boolean, number, number, string, number, number, string]> = [
  ['left-right', false, -2, 0, 'left', 2, 0, 'right'],
  ['left-right', true, 2, 0, 'right', -2, 0, 'left'],
  ['top-bottom', false, 0, -1, 'top', 0, 1, 'bottom'],
  ['top-bottom', true, 0, 1, 'bottom', 0, -1, 'top'],
  ['top', false, -1, -1, 'top', 1, -1, 'top'],
  ['top', true, 1, -1, 'top', -1, -1, 'top'],
  ['bottom', false, -1, 1, 'bottom', 1, 1, 'bottom'],
  ['bottom', true, 1, 1, 'bottom', -1, 1, 'bottom'],
  ['left', false, -2, -1, 'left', -2, 1, 'left'],
  ['left', true, -2, 1, 'left', -2, -1, 'left'],
  ['right', false, 2, -1, 'right', 2, 1, 'right'],
  ['right', true, 2, 1, 'right', 2, -1, 'right'],
]

const comp = (sides: string, switched: boolean): Component =>
  ({
    id: 'C1',
    type: 'coil',
    connectors: switched ? { sides, switched: true } : { sides },
    position: { x: 10, y: 7 },
    parameters: {},
  }) as unknown as Component

describe('tester: 24.2 table, 12 spots, hand-typed', () => {
  for (const [s, sw, idx, idy, isd, odx, ody, osd] of TABLE) {
    it(`${s} switched=${sw}`, () => {
      expect(portSpot(comp(s, sw), 'in')).toEqual({ point: { x: 10 + idx, y: 7 + idy }, side: isd })
      expect(portSpot(comp(s, sw), 'out')).toEqual({ point: { x: 10 + odx, y: 7 + ody }, side: osd })
      expect(portAnchor(comp(s, sw), 'in')).toEqual({ x: 10 + idx, y: 7 + idy })
    })
  }
  it('default component and spelled-out default', () => {
    const c = { position: { x: 10, y: 7 } } as Component
    expect(portAnchor(c, 'in')).toEqual({ x: 8, y: 7 })
    expect(portAnchor(c, 'out')).toEqual({ x: 12, y: 7 })
    expect(portAnchor(comp('left-right', false), 'out')).toEqual({ x: 12, y: 7 })
  })
  it('12 distinct spots, on box edge, integer, no -0', () => {
    const seen = new Set<string>()
    for (const [s, sw] of TABLE.filter((t) => !t[1])) {
      for (const p of ['in', 'out'] as const) {
        const { point } = portSpot(comp(s, sw), p)
        seen.add(`${point.x},${point.y}`)
        expect(Object.is(point.x - 10 + 0, -0)).toBe(false)
        const dx = point.x - 10, dy = point.y - 7
        expect(Number.isInteger(point.x) && Number.isInteger(point.y)).toBe(true)
        expect(Math.abs(dx) === 2 || Math.abs(dy) === 1).toBe(true)
        expect(Math.abs(dx) <= 2 && Math.abs(dy) <= 1).toBe(true)
      }
    }
    expect(seen.size).toBe(12)
  })
})

describe('tester: schema verdicts', () => {
  const branch = mk(readFileSync(`${root}/schema/system-description.v2.schema.json`, 'utf8'))
  const mainText = execFileSync('git', ['show', 'origin/main:schema/system-description.v2.schema.json'], { cwd: root }).toString()
  const main = mk(mainText)
  const ls = (d: string) => readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => `${d}/${f}`)
  const j = (p: string) => JSON.parse(readFileSync(p, 'utf8'))
  it('Phase 2 fixtures: same verdict as main schema', () => {
    for (const d of ['valid', 'engine-invalid', 'invalid']) {
      for (const f of ls(`${v2}/${d}`)) expect(branch(j(f)), f).toBe(main(j(f)))
    }
  })
  it('connectors fixtures accepted/rejected', () => {
    for (const d of ['valid', 'geometry-invalid']) for (const f of ls(`${v2}/connectors/${d}`)) expect(branch(j(f)), f).toBe(true)
    const bad = ls(`${v2}/connectors/invalid`)
    expect(bad.length).toBe(6)
    for (const f of bad) expect(branch(j(f)), f).toBe(false)
  })
  it('old schema rejects connectors files (field really is new)', () => {
    expect(main(j(`${v2}/connectors/valid/ac5-layouts.json`))).toBe(false)
  })
  it('edge cases from handoff', () => {
    const d = j(`${v2}/connectors/valid/ac5-layouts.json`)
    const coil = d.components.find((c: Component) => c.type === 'coil')
    coil.connectors = { sides: 'left-right', switched: false }
    expect(branch(d)).toBe(true)
    coil.connectors = null
    expect(branch(d)).toBe(false)
    coil.connectors = { sides: 'diagonal' }
    expect(branch(d)).toBe(false)
    coil.connectors = { sides: 'top', extra: 1 }
    expect(branch(d)).toBe(false)
    coil.connectors = {}
    expect(branch(d)).toBe(false)
  })
})
