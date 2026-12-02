/**
 * The zustand document store (section 6 of `docs/PLAN.md`): React Flow
 * `nodes`/`edges`, selection, calc state and result. Later tasks consume
 * this store and do not change its shape, except T12. No calculation here.
 */
import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react'
import { create } from 'zustand'
import { isValidConnection } from './model/connections'
import { defaultParameters } from './model/defaults'
import { nextId } from './model/ids'
import type {
  CalculationResult,
  CoilParameters,
  ComponentType,
  Position,
  SourceParameters,
} from './model/schema'
import type { SystemDescription } from './model/schemaV1'
import {
  deserialize,
  snapPosition,
  type FluidNode,
  type PipeEdge,
} from './model/serialize'

export type CalcState = { state: 'idle' | 'running' | 'error'; message?: string }
export type ParameterPatch = Partial<SourceParameters & CoilParameters>

export interface FluidStore {
  nodes: FluidNode[]
  edges: PipeEdge[]
  selectedId: string | null
  result: CalculationResult | null
  calc: CalcState
  /** fieldKey → message, from the Inspector. */
  invalidFields: Record<string, string>

  onNodesChange: (changes: NodeChange<FluidNode>[]) => void
  onEdgesChange: (changes: EdgeChange<PipeEdge>[]) => void
  onConnect: (connection: Connection) => void

  addComponent: (type: ComponentType, position: Position) => string
  addJunction: (position: Position) => string
  updateParameters: (id: string, patch: ParameterPatch) => void
  rename: (id: string, name: string) => void
  deleteObject: (id: string) => void
  select: (id: string | null) => void
  setFieldValidity: (fieldKey: string, message: string | null) => void
  loadDocument: (doc: SystemDescription) => void
  clearDrawing: () => void
  setCalcState: (calc: CalcState) => void
  setResult: (result: CalculationResult | null) => void
}

function usedIds(s: { nodes: FluidNode[]; edges: PipeEdge[] }): string[] {
  return [...s.nodes.map((n) => n.id), ...s.edges.map((e) => e.id)]
}

export const useFluidStore = create<FluidStore>((set, get) => ({
  nodes: [],
  edges: [],
  selectedId: null,
  result: null,
  calc: { state: 'idle' },
  invalidFields: {},

  onNodesChange: (changes) =>
    set((s) => {
      const removed = new Set<string>()
      let docChanged = false
      let selectedId = s.selectedId
      for (const c of changes) {
        if (c.type === 'remove') {
          removed.add(c.id)
          docChanged = true
        } else if (c.type === 'add' || c.type === 'replace') {
          docChanged = true
        } else if (c.type === 'position' && c.dragging !== true) {
          // Only the end of a move changes the document.
          docChanged = true
        } else if (c.type === 'select') {
          if (c.selected) selectedId = c.id
          else if (selectedId === c.id) selectedId = null
        }
      }
      let edges = s.edges
      if (removed.size) {
        const gone = new Set(removed)
        edges = edges.filter((e) => {
          const cascade = removed.has(e.source) || removed.has(e.target)
          if (cascade) gone.add(e.id)
          return !cascade
        })
        if (selectedId && gone.has(selectedId)) selectedId = null
      }
      return {
        nodes: applyNodeChanges(changes, s.nodes),
        edges,
        selectedId,
        ...(docChanged ? { result: null } : {}),
      }
    }),

  onEdgesChange: (changes) =>
    set((s) => {
      const docChanged = changes.some(
        (c) => c.type === 'remove' || c.type === 'add' || c.type === 'replace',
      )
      let selectedId = s.selectedId
      for (const c of changes) {
        if (c.type === 'select') {
          if (c.selected) selectedId = c.id
          else if (selectedId === c.id) selectedId = null
        } else if (c.type === 'remove' && selectedId === c.id) selectedId = null
      }
      return {
        edges: applyEdgeChanges(changes, s.edges),
        selectedId,
        ...(docChanged ? { result: null } : {}),
      }
    }),

  onConnect: (connection) =>
    set((s) => {
      if (!isValidConnection(connection, s.nodes, s.edges)) return {}
      const edge: PipeEdge = {
        id: nextId('pipe', usedIds(s)),
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle ?? null,
        targetHandle: connection.targetHandle ?? null,
        data: {},
      }
      return { edges: [...s.edges, edge], result: null }
    }),

  addComponent: (type, position) => {
    const id = nextId(type, usedIds(get()))
    const pos = snapPosition(position)
    const node: FluidNode =
      type === 'coil'
        ? { id, type, position: pos, data: { parameters: defaultParameters('coil') } }
        : { id, type, position: pos, data: { parameters: defaultParameters(type) } }
    set((s) => ({ nodes: [...s.nodes, node], result: null }))
    return id
  },

  addJunction: (position) => {
    const id = nextId('junction', usedIds(get()))
    const node: FluidNode = { id, type: 'junction', position: snapPosition(position), data: {} }
    set((s) => ({ nodes: [...s.nodes, node], result: null }))
    return id
  },

  updateParameters: (id, patch) =>
    set((s) => ({
      nodes: s.nodes.map((n) =>
        n.id === id && (n.type === 'boiler' || n.type === 'chiller' || n.type === 'coil')
          ? ({ ...n, data: { ...n.data, parameters: { ...n.data.parameters, ...patch } } } as FluidNode)
          : n,
      ),
      result: null,
    })),

  rename: (id, name) =>
    set((s) => {
      const trimmed = name === '' ? undefined : name
      return {
        nodes: s.nodes.map((n) =>
          n.id === id ? ({ ...n, data: { ...n.data, name: trimmed } } as FluidNode) : n,
        ),
        edges: s.edges.map((e) => (e.id === id ? { ...e, data: { ...e.data, name: trimmed } } : e)),
        result: null,
      }
    }),

  deleteObject: (id) =>
    set((s) => {
      const gone = new Set([id])
      for (const e of s.edges) if (e.source === id || e.target === id) gone.add(e.id)
      return {
        nodes: s.nodes.filter((n) => n.id !== id),
        edges: s.edges.filter((e) => !gone.has(e.id)),
        selectedId: s.selectedId && gone.has(s.selectedId) ? null : s.selectedId,
        result: null,
      }
    }),

  // Selection is not a document change: result is kept.
  select: (id) =>
    set((s) => ({
      selectedId: id,
      nodes: s.nodes.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })),
      edges: s.edges.map((e) => (e.selected === (e.id === id) ? e : { ...e, selected: e.id === id })),
    })),

  setFieldValidity: (fieldKey, message) =>
    set((s) => {
      const next = { ...s.invalidFields }
      if (message === null) delete next[fieldKey]
      else next[fieldKey] = message
      return { invalidFields: next }
    }),

  loadDocument: (doc) =>
    set({ ...deserialize(doc), selectedId: null, invalidFields: {}, result: null }),

  clearDrawing: () =>
    set({ nodes: [], edges: [], selectedId: null, invalidFields: {}, result: null }),

  setCalcState: (calc) => set({ calc }),
  setResult: (result) => set({ result }),
}))
