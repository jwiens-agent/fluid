/**
 * `Canvas.tsx`: React Flow wired to the store, 20 px grid snapping, line
 * background, `isValidConnection` from `model/connections.ts` and the
 * Delete/Backspace keys (section 6 of `docs/PLAN.md`).
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Background,
  BackgroundVariant,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type DefaultEdgeOptions,
  type Edge,
  type NodeChange,
  type ReactFlowInstance,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { isValidConnection } from '../model/connections'
import type { FluidNode, PipeEdge as PipeEdgeModel } from '../model/serialize'
import { useFluidStore } from '../store'
import { PipeEdge } from './edges/PipeEdge'
import { ComponentNode } from './nodes/ComponentNode'
import { JunctionNode } from './nodes/JunctionNode'
import { registerViewportCenter } from './viewport'
import './canvas.css'

const NODE_TYPES = {
  boiler: ComponentNode,
  chiller: ComponentNode,
  coil: ComponentNode,
  junction: JunctionNode,
}
const EDGE_TYPES = { pipe: PipeEdge }
const SNAP_GRID: [number, number] = [20, 20]
const DELETE_KEYS = ['Backspace', 'Delete']

/** Every stored pipe is drawn as a `pipe` step edge with an arrow at the target. */
export const PIPE_EDGE_DEFAULTS: DefaultEdgeOptions = {
  type: 'pipe',
  markerEnd: { type: MarkerType.ArrowClosed },
}

const GRID = 20

/** Round to the grid; `+ 0` turns -0 into 0. */
const snap = (v: number) => Math.round(v / GRID) * GRID + 0

/**
 * A junction has `origin: [0.5, 0.5]`, but React Flow snaps the absolute
 * top-left during a drag and only then adds the half-size offset, leaving the
 * stored centre 10 px off the grid. Round every junction position change so
 * the store always receives a multiple of 20 equal to the circle centre.
 */
export function snapJunctionChanges(
  changes: NodeChange<FluidNode>[],
  nodes: FluidNode[],
): NodeChange<FluidNode>[] {
  const junctions = new Set(nodes.filter((n) => n.type === 'junction').map((n) => n.id))
  return changes.map((c) =>
    c.type === 'position' && c.position && junctions.has(c.id)
      ? { ...c, position: { x: snap(c.position.x), y: snap(c.position.y) } }
      : c,
  )
}

function CanvasInner() {
  const nodes = useFluidStore((s) => s.nodes)
  const edges = useFluidStore((s) => s.edges)
  const storeNodesChange = useFluidStore((s) => s.onNodesChange)
  const onNodesChange = useCallback(
    (changes: NodeChange<FluidNode>[]) =>
      storeNodesChange(snapJunctionChanges(changes, useFluidStore.getState().nodes)),
    [storeNodesChange],
  )
  const onEdgesChange = useFluidStore((s) => s.onEdgesChange)
  const onConnect = useFluidStore((s) => s.onConnect)
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => () => registerViewportCenter(null), [])

  // Display copies: junctions are centred on their grid point (per-node
  // origin) and pipes get the pipe edge type with an arrow. The store keeps
  // the plain document.
  const shownNodes = useMemo(
    () =>
      nodes.map((n) =>
        n.type === 'junction'
          ? { ...n, origin: [0.5, 0.5] as [number, number], width: 20, height: 20 }
          : { ...n, width: 80, height: 40 },
      ),
    [nodes],
  )
  const shownEdges = useMemo(() => edges.map((e) => ({ ...PIPE_EDGE_DEFAULTS, ...e })), [edges])

  const valid = useCallback(
    (c: Connection | Edge) => {
      const s = useFluidStore.getState()
      return isValidConnection(c, s.nodes, s.edges)
    },
    [],
  )

  const onInit = useCallback((rf: ReactFlowInstance<FluidNode, PipeEdgeModel>) => {
    registerViewportCenter(() => {
      const r = container.current?.getBoundingClientRect()
      return rf.screenToFlowPosition({
        x: (r?.left ?? 0) + (r?.width ?? 0) / 2,
        y: (r?.top ?? 0) + (r?.height ?? 0) / 2,
      })
    })
  }, [])

  return (
    <div className="canvas" ref={container} data-testid="canvas">
      <ReactFlow<FluidNode, PipeEdgeModel>
        nodes={shownNodes}
        edges={shownEdges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        defaultEdgeOptions={PIPE_EDGE_DEFAULTS}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        isValidConnection={valid}
        onInit={onInit}
        snapToGrid
        snapGrid={SNAP_GRID}
        deleteKeyCode={DELETE_KEYS}
        onPaneClick={() => useFluidStore.getState().select(null)}
        fitView={false}
      >
        <Background variant={BackgroundVariant.Lines} gap={20} />
      </ReactFlow>
    </div>
  )
}

export function Canvas() {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  )
}
