import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { UnitNode } from '../layout'

export function UnitNodeView({ data, selected }: NodeProps<UnitNode>) {
  const classes = [
    'unit-node',
    data.isStart && 'unit-node--start',
    data.isTerminal && 'unit-node--terminal',
    data.unreachable && 'unit-node--unreachable',
    selected && 'unit-node--selected',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <div className={classes} data-testid={`unit-node-${data.id}`}>
      <Handle type="target" position={Position.Top} isConnectable={!!data.editable} />
      <div className="unit-node__badges">
        {data.isStart && <span className="badge badge--start">start</span>}
        {data.isTerminal && <span className="badge badge--end">end</span>}
        {data.unreachable && <span className="badge badge--warn">unreachable</span>}
      </div>
      <div className="unit-node__id">{data.id}</div>
      <div className="unit-node__type">{data.type}</div>
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={!!data.editable}
        title={data.editable ? 'Drag to another unit to connect' : undefined}
      />
    </div>
  )
}
