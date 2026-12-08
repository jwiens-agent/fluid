/**
 * `Canvas.tsx`: React Flow as a viewport only (PLAN 16.1, E10): pan (middle
 * button), wheel zoom, the line background and the component/junction boxes.
 * Node drag, connect, select, the delete key, keyboard moves and snapping are
 * all switched off. Pipes, drafts, previews and the selection box are our own
 * SVG in `<ViewportPortal>` above the nodes. All editing input goes through
 * the dispatcher in `gestures.ts` in grid units.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useStoreApi,
  ViewportPortal,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { GRID } from '../model/defaults'
import { selectShownDoc, useFluidStore } from '../store'
import { usePrefs } from '../prefs/prefs'
import { useTheme } from '../theme/theme'
import { createDispatcher, installKeyboard, type PointerEventLike } from './gestures'
import { Notice } from './Notice'
import { toFlowNodes, type FlowNode } from './nodes'
import { ComponentNode } from './nodes/ComponentNode'
import { JunctionNode } from './nodes/JunctionNode'
import { DraftLayer } from './pipe/DraftLayer'
import { GhostLayer } from './place/GhostLayer'
import { PipeLayer } from './PipeLayer'
import { bindResultScale } from './resultText'
import { BoxOverlay } from './select/BoxOverlay'
import { registerViewportCentre } from './viewport'
import './canvas.css'

const NODE_TYPES: NodeTypes = {
  boiler: ComponentNode,
  chiller: ComponentNode,
  coil: ComponentNode,
  junction: JunctionNode,
  room: ComponentNode,
}

const NO_EDGES: never[] = []
const PAN_ON_DRAG = [1]

function CanvasInner() {
  const doc = useFluidStore(selectShownDoc)
  const selection = useFluidStore((s) => s.selection)
  const view = useFluidStore((s) => s.view)
  const colorMode = useTheme((s) => s.resolved)
  const showGrid = usePrefs((s) => s.showGrid)
  const container = useRef<HTMLDivElement>(null)
  const rf = useRef<ReactFlowInstance<FlowNode> | null>(null)
  const rfStore = useStoreApi()
  // --result-scale = 1 / zoom on .canvas (PLAN 36.1): result text keeps 10 pt on screen.
  useEffect(() => bindResultScale(container.current!, rfStore), [rfStore])

  const nodes = useMemo(() => toFlowNodes(doc, selection), [doc, selection])

  const dispatcher = useMemo(
    () =>
      createDispatcher((clientX, clientY) => {
        const p = rf.current?.screenToFlowPosition({ x: clientX, y: clientY }) ?? { x: 0, y: 0 }
        return { x: p.x / GRID, y: p.y / GRID }
      }),
    [],
  )

  useEffect(() => installKeyboard(), [])
  useEffect(() => () => registerViewportCentre(null), [])

  const onInit = useCallback((instance: ReactFlowInstance<FlowNode>) => {
    rf.current = instance
    registerViewportCentre(() => {
      const r = container.current?.getBoundingClientRect()
      const p = instance.screenToFlowPosition({
        x: (r?.left ?? 0) + (r?.width ?? 0) / 2,
        y: (r?.top ?? 0) + (r?.height ?? 0) / 2,
      })
      return { x: p.x / GRID, y: p.y / GRID }
    })
  }, [])

  const onMoveEnd = useCallback(
    (_e: unknown, vp: { x: number; y: number; zoom: number }) => useFluidStore.getState().setViewport(view, vp),
    [view],
  )

  const onPointerDown = (e: React.PointerEvent) => {
    // The canvas takes focus on every pointerdown (PLAN 16.12) and keeps it
    // off the browser's text selection.
    container.current?.focus({ preventScroll: true })
    dispatcher.pointerDown(e as PointerEventLike)
    if (e.button === 0) {
      try {
        container.current?.setPointerCapture?.(e.pointerId)
      } catch {
        /* capture is best effort */
      }
    }
  }

  return (
    <div
      className="canvas"
      ref={container}
      data-testid="canvas"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={(e) => dispatcher.pointerMove(e as PointerEventLike)}
      onPointerUp={(e) => dispatcher.pointerUp(e as PointerEventLike)}
      onPointerCancel={(e) => dispatcher.pointerUp(e as PointerEventLike)}
      onPointerLeave={() => dispatcher.pointerLeave()}
    >
      <ReactFlow<FlowNode>
        nodes={nodes}
        edges={NO_EDGES}
        nodeTypes={NODE_TYPES}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        panOnDrag={PAN_ON_DRAG}
        selectionOnDrag={false}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        deleteKeyCode={null}
        disableKeyboardA11y
        zoomOnDoubleClick={false}
        colorMode={colorMode}
        onInit={onInit}
        fitView={false}
        defaultViewport={useFluidStore.getState().viewports[view]}
        onMoveEnd={onMoveEnd}
        proOptions={{ hideAttribution: false }}
      >
        {showGrid && <Background variant={BackgroundVariant.Lines} gap={GRID} />}
        <ViewportPortal>
          <PipeLayer />
          <DraftLayer />
          <GhostLayer />
          <BoxOverlay />
        </ViewportPortal>
      </ReactFlow>
      <Notice />
    </div>
  )
}

export function Canvas() {
  // A fresh React Flow per view, started at that view's own pan and zoom (R20.1).
  const view = useFluidStore((s) => s.view)
  return (
    <ReactFlowProvider key={view}>
      <CanvasInner key={view} />
    </ReactFlowProvider>
  )
}
