import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { UnitNode } from '../layout'

export function UnitNodeView({ data, selected }: NodeProps<UnitNode>) {
  // With the unit types known, the badges follow the type's category;
  // otherwise they follow the unit's place in the graph.
  const start = data.category ? data.category === 'start' : data.isStart
  const end = data.category ? data.category === 'end' : data.isTerminal
  const classes = [
    'unit-node',
    data.category && `unit-node--cat-${data.category}`,
    start && 'unit-node--start',
    end && 'unit-node--terminal',
    data.unreachable && 'unit-node--unreachable',
    selected && 'unit-node--selected',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={classes} data-testid={`unit-node-${data.id}`}>
      {/* Nothing leads into a start unit, and nothing leaves an end unit. */}
      {data.category !== 'start' && (
        <Handle type="target" position={Position.Top} isConnectable={!!data.editable} />
      )}
      <div className="unit-node__badges">
        {start && <span className="badge badge--start">start</span>}
        {end && <span className="badge badge--end">end</span>}
        {data.unreachable && <span className="badge badge--warn">unreachable</span>}
      </div>
      <div className="unit-node__id">{data.id}</div>
      <div className="unit-node__type">{data.type}</div>
      {data.category !== 'end' && (
        <Handle
          type="source"
          position={Position.Bottom}
          isConnectable={!!data.editable}
          title={data.editable ? 'Drag to another unit to connect' : undefined}
        />
      )}
    </div>
  )
}
