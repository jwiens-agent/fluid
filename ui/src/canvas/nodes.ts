/**
 * Node adapter (PLAN 16.1): v2 document → React Flow nodes, in flow px.
 * There is no `origin` on any node.
 *  - Component: top-left px ((x−2)·20, (y−1)·20), 80×40.
 *  - Junction: top-left px (x·20−10, y·20−10), 20×20.
 */
import type { Node } from '@xyflow/react'
import { COMPONENT_H, COMPONENT_W } from '../model/geometry'
import { GRID } from '../model/defaults'
import type { Junction } from '../model/schema'
import type { ViewComponent, ViewDoc } from '../model/views'

export const COMPONENT_PX = { w: COMPONENT_W * GRID, h: COMPONENT_H * GRID }
export const JUNCTION_PX = 20

export type ComponentNodeData = { kind: 'component'; component: ViewComponent; selected: boolean }
export type JunctionNodeData = { kind: 'junction'; junction: Junction; selected: boolean }
export type FlowNodeData = ComponentNodeData | JunctionNodeData
export type FlowNode = Node<FlowNodeData>

export function componentNode(c: ViewComponent, selected: boolean): FlowNode {
  return {
    id: c.id,
    type: c.type,
    position: { x: (c.position.x - COMPONENT_W / 2) * GRID, y: (c.position.y - COMPONENT_H / 2) * GRID },
    width: COMPONENT_PX.w,
    height: COMPONENT_PX.h,
    data: { kind: 'component', component: c, selected },
    draggable: false,
    selectable: false,
    connectable: false,
    focusable: false,
  }
}

export function junctionNode(j: Junction, selected: boolean): FlowNode {
  return {
    id: j.id,
    type: 'junction',
    position: { x: j.position.x * GRID - JUNCTION_PX / 2, y: j.position.y * GRID - JUNCTION_PX / 2 },
    width: JUNCTION_PX,
    height: JUNCTION_PX,
    data: { kind: 'junction', junction: j, selected },
    draggable: false,
    selectable: false,
    connectable: false,
    focusable: false,
  }
}

/** One React Flow node per component and junction, in document order. */
export function toFlowNodes(doc: Pick<ViewDoc, 'components' | 'nodes'>, selection: readonly string[]): FlowNode[] {
  const sel = new Set(selection)
  return [
    ...doc.components.map((c) => componentNode(c, sel.has(c.id))),
    ...doc.nodes.map((j) => junctionNode(j, sel.has(j.id))),
  ]
}
