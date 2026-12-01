import type { WorkflowDefinition } from '../api'

interface Props {
  definition: WorkflowDefinition
  unitId: string | null
  onSelectUnit: (unit: string | null) => void
}

function UnitLink({ id, onSelect }: { id: string; onSelect: (id: string) => void }) {
  return (
    <button type="button" className="link" onClick={() => onSelect(id)}>
      {id}
    </button>
  )
}

/** Side panel: the selected unit, or the list of all units when none is selected. */
export function UnitDetails({ definition, unitId, onSelectUnit }: Props) {
  const unit = unitId ? definition.units[unitId] : undefined

  if (!unitId || !unit) {
    return (
      <aside className="panel" aria-label="Units">
        <h3>Units</h3>
        <p className="muted small">In flow order. Select one, here or in the graph, to see its details.</p>
        <ol className="unit-list">
          {definition.order
            .filter((id) => id in definition.units)
            .map((id) => (
              <li key={id}>
                <UnitLink id={id} onSelect={onSelectUnit} />
                <span className="muted small"> {definition.units[id].type}</span>
              </li>
            ))}
        </ol>
      </aside>
    )
  }

  const routes = Object.entries(unit.routes ?? {})
  const incoming = definition.edges.filter((e) => e.to === unitId)
  const params = JSON.stringify(unit.params, null, 2)

  return (
    <aside className="panel" aria-label={`Unit ${unitId}`}>
      <div className="panel__head">
        <h3>{unitId}</h3>
        <button type="button" className="icon-button" onClick={() => onSelectUnit(null)} aria-label="Close unit details">
          ×
        </button>
      </div>

      <dl className="facts">
        <dt>Type</dt>
        <dd>
          <code>{unit.type}</code>
        </dd>
        {unitId === definition.start && (
          <>
            <dt>Start</dt>
            <dd>The workflow begins here.</dd>
          </>
        )}
        {definition.unreachable?.includes(unitId) && (
          <>
            <dt>Reachable</dt>
            <dd className="warn">No path from the start unit leads here.</dd>
          </>
        )}
      </dl>

      <h4>Params</h4>
      {params === '{}' ? <p className="muted small">None.</p> : <pre className="code">{params}</pre>}

      <h4>Goes to</h4>
      {routes.length === 0 && !unit.next ? (
        <p className="muted small">Nothing: the workflow ends after this unit, with or without output.</p>
      ) : (
        <table className="routes">
          <thead>
            <tr>
              <th scope="col">When the unit returns</th>
              <th scope="col">Next unit</th>
            </tr>
          </thead>
          <tbody>
            {routes.map(([label, target]) => (
              <tr key={label}>
                <td>
                  <code>goto("{label}")</code>
                </td>
                <td>
                  <UnitLink id={target} onSelect={onSelectUnit} />
                </td>
              </tr>
            ))}
            {unit.next && (
              <tr>
                <td>
                  <code>Default</code>
                </td>
                <td>
                  <UnitLink id={unit.next} onSelect={onSelectUnit} />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}

      <h4>Comes from</h4>
      {incoming.length === 0 ? (
        <p className="muted small">{unitId === definition.start ? 'The start of the workflow.' : 'No unit.'}</p>
      ) : (
        <ul className="plain">
          {incoming.map((e) => (
            <li key={`${e.from}-${e.via}-${e.label ?? ''}`}>
              <UnitLink id={e.from} onSelect={onSelectUnit} />{' '}
              <span className="muted small">{e.via === 'route' ? `on "${e.label}"` : 'by default'}</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
