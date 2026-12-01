import { useMemo } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
} from '@xyflow/react'
import '@xyflow/react/style.css'
import type { WorkflowDefinition } from '../api'
import { layoutWorkflow } from '../layout'
import { nodeTypes } from './nodeTypes'


interface Props {
  definition: WorkflowDefinition
  selectedUnit: string | null
  onSelectUnit: (unit: string | null) => void
}

export function WorkflowGraph({ definition, selectedUnit, onSelectUnit }: Props) {
  const layout = useMemo(() => layoutWorkflow(definition), [definition])

  const nodes = useMemo(
    () => layout.nodes.map((n) => ({ ...n, selected: n.id === selectedUnit })),
    [layout, selectedUnit],
  )
  const edges = useMemo(
    () =>
      layout.edges.map((e) => {
        const touches = selectedUnit !== null && (e.source === selectedUnit || e.target === selectedUnit)
        // Highlighted by colour only: dashes already mean `next`.
        return touches ? { ...e, className: `${e.className} flow-edge--active` } : e
      }),
    [layout, selectedUnit],
  )

  return (
    <div className="graph" aria-label={`Flow of ${definition.name}`}>
      <ReactFlow
        // Re-fit when a different workflow is shown.
        key={definition.name}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1.2 }}
        minZoom={0.2}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        onNodeClick={(_, node) => onSelectUnit(node.id)}
        onPaneClick={() => onSelectUnit(null)}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}
