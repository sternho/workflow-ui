import { useMemo, useState } from 'react'
import { describeTrigger, formatDuration, type WorkflowInfo } from '../api'
import type { AsyncState } from '../useAsync'

const NONE: WorkflowInfo[] = []

interface Props {
  state: AsyncState<WorkflowInfo[]> | null
  selected: string | null
  /** Workflows can be created (the engine's config is in MongoDB). */
  editable?: boolean
  onSelect: (name: string) => void
  onCreate?: () => void
  onReload: () => void
}

export function WorkflowList({ state, selected, editable, onSelect, onCreate, onReload }: Props) {
  const [query, setQuery] = useState('')
  const workflows = state?.status === 'ok' ? state.data : NONE
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? workflows.filter((w) => w.name.toLowerCase().includes(q)) : workflows
  }, [workflows, query])

  return (
    <nav className="sidebar" aria-label="Workflows">
      <div className="sidebar__head">
        <h2>Workflows</h2>
        <div className="sidebar__actions">
          {editable && onCreate && (
            <button type="button" className="button button--small button--primary" onClick={onCreate}>
              + New
            </button>
          )}
          <button type="button" className="icon-button" onClick={onReload} title="Reload" aria-label="Reload workflows">
            ↻
          </button>
        </div>
      </div>
      <input
        type="search"
        className="search"
        placeholder="Filter…"
        aria-label="Filter workflows"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />

      {state?.status === 'loading' && <p className="muted">Loading…</p>}
      {state?.status === 'error' && (
        <div className="notice notice--error" role="alert">
          <p>{state.error.message}</p>
          <button type="button" onClick={onReload}>
            Retry
          </button>
        </div>
      )}
      {state?.status === 'ok' && workflows.length === 0 && <p className="muted">The engine has no workflows.</p>}
      {state?.status === 'ok' && workflows.length > 0 && shown.length === 0 && (
        <p className="muted">No workflow matches “{query}”.</p>
      )}

      <ul className="workflow-list">
        {shown.map((w) => (
          <li key={w.name}>
            <button
              type="button"
              className="workflow-item"
              aria-current={w.name === selected ? 'page' : undefined}
              onClick={() => onSelect(w.name)}
            >
              <span className="workflow-item__name">
                {w.name}
                {w.trigger && (
                  <span className={`trigger trigger--${w.trigger.type}`} title={`Started by ${describeTrigger(w.trigger)}`}>
                    {describeTrigger(w.trigger)}
                  </span>
                )}
              </span>
              <span className="workflow-item__meta">
                {w.units.length} {w.units.length === 1 ? 'unit' : 'units'} · timeout {formatDuration(w.timeout_ms)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
