import { describe, expect, it } from 'vitest'
import { isValidConnection, type ConnEdge, type ConnNode } from './connections'

const nodes: ConnNode[] = [
  { id: 'B1', type: 'boiler' },
  { id: 'C1', type: 'coil' },
  { id: 'C2', type: 'coil' },
  { id: 'J1', type: 'junction' },
  { id: 'J2', type: 'junction' },
]
const none: ConnEdge[] = []

describe('duplicate pipes ignore junction handles', () => {
  const nodes3: ConnNode[] = [...nodes, { id: 'J3', type: 'junction' }]
  // As reloaded from a document: junction pipes carry null handles.
  const reloaded: ConnEdge[] = [{ source: 'J1', target: 'J2', sourceHandle: null, targetHandle: null }]

  it('rejects a named-handle J1 -> J2 when a null-handle J1 -> J2 exists', () => {
    expect(
      isValidConnection({ source: 'J1', target: 'J2', sourceHandle: 'r', targetHandle: 'l' }, nodes3, reloaded),
    ).toBe(false)
  })

  it('still allows branching J1 -> J3 and the reverse J2 -> J1', () => {
    const c = { source: 'J1', target: 'J3', sourceHandle: 'r', targetHandle: 'l' }
    expect(isValidConnection(c, nodes3, reloaded)).toBe(true)
    expect(isValidConnection({ source: 'J2', target: 'J1' }, nodes3, reloaded)).toBe(true)
  })
})

describe('isValidConnection truth table', () => {
  const cases: [string, Parameters<typeof isValidConnection>[0], boolean][] = [
    ['component out -> component in', { source: 'B1', sourceHandle: 'out', target: 'C1', targetHandle: 'in' }, true],
    ['component out -> junction', { source: 'B1', sourceHandle: 'out', target: 'J1' }, true],
    ['junction -> component in', { source: 'J1', target: 'C1', targetHandle: 'in' }, true],
    ['junction -> junction', { source: 'J1', target: 'J2' }, true],
    ['component in as source', { source: 'B1', sourceHandle: 'in', target: 'C1', targetHandle: 'in' }, false],
    ['component out as target', { source: 'B1', sourceHandle: 'out', target: 'C1', targetHandle: 'out' }, false],
    ['component in as source into junction', { source: 'B1', sourceHandle: 'in', target: 'J1' }, false],
    ['junction into component out', { source: 'J1', target: 'C1', targetHandle: 'out' }, false],
    ['component without handle as source', { source: 'B1', target: 'J1' }, false],
    ['component without handle as target', { source: 'J1', target: 'C1' }, false],
    ['self connection (junction)', { source: 'J1', target: 'J1' }, false],
    ['self connection (component)', { source: 'C1', sourceHandle: 'out', target: 'C1', targetHandle: 'in' }, false],
    ['missing source', { source: null, target: 'J1' }, false],
    ['missing target', { source: 'J1', target: null }, false],
    ['unknown node', { source: 'J1', target: 'nope' }, false],
  ]
  it.each(cases)('%s -> %s', (_name, c, want) => {
    expect(isValidConnection(c, nodes, none)).toBe(want)
  })

  it('rejects a second pipe on a component out port', () => {
    const edges: ConnEdge[] = [{ source: 'B1', sourceHandle: 'out', target: 'J1' }]
    expect(
      isValidConnection({ source: 'B1', sourceHandle: 'out', target: 'J2' }, nodes, edges),
    ).toBe(false)
  })

  it('rejects a second pipe on a component in port', () => {
    const edges: ConnEdge[] = [{ source: 'J1', target: 'C1', targetHandle: 'in' }]
    expect(
      isValidConnection({ source: 'J2', target: 'C1', targetHandle: 'in' }, nodes, edges),
    ).toBe(false)
  })

  it('allows a junction to have many pipes', () => {
    const edges: ConnEdge[] = [{ source: 'J1', target: 'C1', targetHandle: 'in' }]
    expect(
      isValidConnection({ source: 'J1', target: 'C2', targetHandle: 'in' }, nodes, edges),
    ).toBe(true)
  })

  it('rejects a duplicate pipe between the same junctions', () => {
    const edges: ConnEdge[] = [{ source: 'J1', target: 'J2' }]
    expect(isValidConnection({ source: 'J1', target: 'J2' }, nodes, edges)).toBe(false)
  })

  it('allows the same port pair only once but other ports freely', () => {
    const edges: ConnEdge[] = [{ source: 'B1', sourceHandle: 'out', target: 'C1', targetHandle: 'in' }]
    expect(
      isValidConnection({ source: 'B1', sourceHandle: 'out', target: 'C1', targetHandle: 'in' }, nodes, edges),
    ).toBe(false)
    // C1.in is taken, C2.in is free, but B1.out is taken.
    expect(
      isValidConnection({ source: 'J1', target: 'C2', targetHandle: 'in' }, nodes, edges),
    ).toBe(true)
  })
})
