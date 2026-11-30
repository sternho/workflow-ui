import { useState } from 'react'
import { formatDuration, getWorkflow, type WorkflowDefinition } from '../api'
import { useAsync } from '../useAsync'
import { UnitDetails } from './UnitDetails'
import { WorkflowGraph } from './WorkflowGraph'

interface Props {
  name: string
  selectedUnit: string | null
  onSelectUnit: (unit: string | null) => void
  /** Show an Edit button (the engine's config is in MongoDB). */
  editable?: boolean
  onEdit?: () => void
}

type Tab = 'flow' | 'json'

export function WorkflowDetails({ name, selectedUnit, onSelectUnit, editable, onEdit }: Props) {
  const [state, reload] = useAsync<WorkflowDefinition>(name, getWorkflow)
  const [tab, setTab] = useState<Tab>('flow')

  if (!state || state.status === 'loading') {
    return <section className="details muted">Loading {name}…</section>
  }
  if (state.status === 'error') {
    return (
      <section className="details">
        <div className="notice notice--error" role="alert">
          <p>
            Could not load <strong>{name}</strong>: {state.error.message}
          </p>
          <button type="button" onClick={reload}>
            Retry
          </button>
        </div>
      </section>
    )
  }

  const def = state.data
  const unitCount = Object.keys(def.units).length
  return (
    <section className="details" aria-label={`Workflow ${def.name}`}>
      <header className="details__head">
        <div>
          <h2>{def.name}</h2>
          <dl className="summary">
            <div>
              <dt>Start</dt>
              <dd>
                <button type="button" className="link" onClick={() => onSelectUnit(def.start)}>
                  {def.start}
                </button>
              </dd>
            </div>
            <div>
              <dt>Units</dt>
              <dd>{unitCount}</dd>
            </div>
            <div>
              <dt>Timeout</dt>
              <dd>{formatDuration(def.timeout_ms)}</dd>
            </div>
            <div>
              <dt>Max steps</dt>
              <dd>{def.max_steps}</dd>
            </div>
          </dl>
        </div>
        <div className="details__actions">
        {editable && onEdit && (
          <button type="button" className="button button--primary" onClick={onEdit}>
            Edit
          </button>
        )}
        <div className="tabs" role="tablist" aria-label="View">
          {(['flow', 'json'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className="tab"
              onClick={() => setTab(t)}
            >
              {t === 'flow' ? 'Flow' : 'JSON'}
            </button>
          ))}
        </div>
        </div>
      </header>

      {def.unreachable && def.unreachable.length > 0 && (
        <div className="notice notice--warn" role="status">
          No path from <code>{def.start}</code> reaches: {def.unreachable.join(', ')}.
        </div>
      )}

      {tab === 'flow' ? (
        <div className="flow">
          <WorkflowGraph definition={def} selectedUnit={selectedUnit} onSelectUnit={onSelectUnit} />
          <UnitDetails definition={def} unitId={selectedUnit} onSelectUnit={onSelectUnit} />
        </div>
      ) : (
        <pre className="code code--full" aria-label="Workflow definition JSON">
          {JSON.stringify(def, null, 2)}
        </pre>
      )}
    </section>
  )
}
