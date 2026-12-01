import dagre from '@dagrejs/dagre'
import { MarkerType, type Edge, type Node } from '@xyflow/react'
import type { WorkflowDefinition, EdgeKind, UnitCategory } from './api'

export const NODE_WIDTH = 220
export const NODE_HEIGHT = 68

export interface UnitNodeData extends Record<string, unknown> {
  id: string
  type: string
  isStart: boolean
  unreachable: boolean
  /** No route or `next` leaves this unit, so the run ends here. */
  isTerminal: boolean
  /** The unit type's category, when the unit types are known. */
  category?: UnitCategory
  /** In the editor: handles can be dragged to connect units. */
  editable?: boolean
}

export interface FlowEdgeData extends Record<string, unknown> {
  via: EdgeKind
  label?: string
}

export type UnitNode = Node<UnitNodeData, 'unit'>
export type FlowEdge = Edge<FlowEdgeData>

export function edgeId(from: string, to: string, via: EdgeKind, label?: string): string {
  return `${from}->${to}:${via === 'route' ? `route:${label}` : 'next'}`
}

/** Turns a workflow definition into positioned React Flow nodes and edges, top to bottom. */
export function layoutWorkflow(
  def: WorkflowDefinition,
  categoryOfType?: (type: string) => UnitCategory,
): { nodes: UnitNode[]; edges: FlowEdge[] } {
  const g = new dagre.graphlib.Graph({ multigraph: true })
  g.setGraph({ rankdir: 'TB', nodesep: 48, ranksep: 72, edgesep: 24 })
  g.setDefaultEdgeLabel(() => ({}))

  // `order` is breadth-first from `start`, so dagre places units in flow order.
  const ids = def.order.filter((id) => id in def.units)
  for (const id of Object.keys(def.units)) if (!ids.includes(id)) ids.push(id)
  for (const id of ids) g.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT })

  const edges: FlowEdge[] = []
  for (const e of def.edges) {
    if (!(e.from in def.units) || !(e.to in def.units)) continue
    const id = edgeId(e.from, e.to, e.via, e.label)
    // Labels get space in the layout so they do not sit on top of nodes.
    g.setEdge(e.from, e.to, { width: e.label ? e.label.length * 7 + 16 : 0, height: 20 }, id)
    edges.push({
      id,
      source: e.from,
      target: e.to,
      label: e.via === 'route' ? e.label : 'next',
      data: { via: e.via, label: e.label },
      className: `flow-edge flow-edge--${e.via}`,
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
    })
  }

  dagre.layout(g)
  // Positions saved by the editor win over the automatic layout.
  const saved = def.layout ?? {}

  const unreachable = new Set(def.unreachable ?? [])
  const hasOutgoing = new Set(def.edges.map((e) => e.from))
  const nodes: UnitNode[] = ids.map((id) => {
    const { x, y } = g.node(id)
    return {
      id,
      type: 'unit',
      // dagre gives centres; React Flow wants the top-left corner.
      position: saved[id] ?? { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 },
      data: {
        id,
        type: def.units[id].type,
        isStart: id === def.start,
        unreachable: unreachable.has(id),
        isTerminal: !hasOutgoing.has(id),
        category: categoryOfType?.(def.units[id].type),
      },
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    }
  })

  return { nodes, edges }
}
