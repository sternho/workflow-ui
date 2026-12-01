import { useId, useState } from 'react'
import { categoryOf, type EdgeKind, type UnitTypeInfo, type WorkflowConfig } from '../api'
import {
  connect,
  disconnect,
  removeUnits,
  renameRoute,
  renameUnit,
  setStart,
  updateUnit,
} from './model'

export type Selection = { kind: 'unit'; id: string } | { kind: 'edge'; from: string; via: EdgeKind; label?: string }

interface Props {
  config: WorkflowConfig
  types: UnitTypeInfo[]
  selection: Selection | null
  readOnly: boolean
  onChange: (config: WorkflowConfig) => void
  onSelect: (selection: Selection | null) => void
  /** Workflow-level settings, shown when nothing is selected. */
  settings: React.ReactNode
}

export function Inspector(props: Props) {
  const { selection, config } = props
  if (selection?.kind === 'unit' && selection.id in config.units) {
    return <UnitInspector {...props} id={selection.id} />
  }
  if (selection?.kind === 'edge' && selection.from in config.units) {
    return <EdgeInspector {...props} edge={selection} />
  }
  return (
    <aside className="panel inspector" aria-label="Workflow settings">
      {props.settings}
    </aside>
  )
}

/** A text field that applies its value on Enter or blur, and shows why a value was refused. */
function CommitInput({
  label,
  value,
  onCommit,
  disabled,
  mono = true,
}: {
  label: string
  value: string
  onCommit: (value: string) => void
  disabled?: boolean
  mono?: boolean
}) {
  // The text being typed, tied to the value it started from: when the value
  // changes elsewhere (undo, rename from the graph), the field shows it again.
  const [edit, setEdit] = useState<{ base: string; text: string; error: string | null } | null>(null)
  const current = edit && edit.base === value ? edit : null
  const text = current ? current.text : value
  const error = current?.error ?? null
  const setText = (t: string) => setEdit({ base: value, text: t, error: null })
  const setError = (e: string | null) => setEdit({ base: value, text, error: e })
  const inputId = useId()
  const commit = () => {
    if (text === value) return
    try {
      onCommit(text.trim())
      setEdit(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="field">
      <label className="field__label" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        className={`input${mono ? ' input--mono' : ''}`}
        value={text}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-error` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') {
            setEdit(null)
          }
        }}
      />
      {error && (
        <span className="field__error" id={`${inputId}-error`}>
          {error}
        </span>
      )}
    </div>
  )
}

function UnitInspector({ config, types, readOnly, onChange, onSelect, id }: Props & { id: string }) {
  const unit = config.units[id]
  const type = types.find((t) => t.name === unit.type)
  const category = categoryOf(type)
  // Nothing may lead back to a start unit.
  const isStartUnit = (u: string) => categoryOf(types.find((t) => t.name === config.units[u].type)) === 'start'
  const others = Object.keys(config.units).filter((u) => !isStartUnit(u))
  const choicesFor = (current: string | undefined) => (current && !others.includes(current) ? [current, ...others] : others)
  // What is typed in the params box. It is shown as typed (not reformatted)
  // while it still describes the stored params; a change made elsewhere
  // (another unit selected, "Use example params") replaces it.
  const stored = JSON.stringify(unit.params ?? {}, null, 2)
  const [paramsDraft, setParamsDraft] = useState<{ unit: string; text: string; error: string | null } | null>(null)
  const draftIsCurrent =
    paramsDraft !== null &&
    paramsDraft.unit === id &&
    (paramsDraft.error !== null || sameJson(paramsDraft.text, stored))
  const paramsText = draftIsCurrent ? paramsDraft.text : stored
  const paramsError = draftIsCurrent ? paramsDraft.error : null

  const paramsId = useId()
  const routes = Object.entries(unit.routes ?? {})
  const unusedSuggestion = type?.routes.find((r) => !(r in (unit.routes ?? {})))

  return (
    <aside className="panel inspector" aria-label={`Unit ${id}`}>
      <div className="panel__head">
        <h3>Unit</h3>
        <button type="button" className="icon-button" onClick={() => onSelect(null)} aria-label="Close unit">
          ×
        </button>
      </div>

      <CommitInput
        label="Id"
        value={id}
        disabled={readOnly}
        onCommit={(next) => {
          onChange(renameUnit(config, id, next))
          onSelect({ kind: 'unit', id: next })
        }}
      />

      <label className="field">
        <span className="field__label">Type</span>
        <select
          className="input"
          value={unit.type}
          disabled={readOnly}
          onChange={(e) => onChange(updateUnit(config, id, { type: e.target.value }))}
        >
          {!type && <option value={unit.type}>{unit.type} (unknown)</option>}
          {types.map((t) => (
            <option key={t.name} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
        {type?.description && <span className="muted small">{type.description}</span>}
      </label>

      <div className="field">
        <label className="field__label" htmlFor={paramsId}>
          Params <span className="muted">(JSON)</span>
        </label>
        <textarea
          id={paramsId}
          aria-describedby={paramsError ? `${paramsId}-error` : undefined}
          className="input input--mono params"
          rows={Math.min(14, Math.max(4, paramsText.split('\n').length + 1))}
          spellCheck={false}
          value={paramsText}
          disabled={readOnly}
          aria-invalid={paramsError ? true : undefined}
          onChange={(e) => {
            const text = e.target.value
            let parsed: unknown
            try {
              parsed = JSON.parse(text)
            } catch (err) {
              setParamsDraft({ unit: id, text, error: err instanceof Error ? err.message : 'Invalid JSON' })
              return
            }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              setParamsDraft({ unit: id, text, error: 'Params must be a JSON object' })
              return
            }
            setParamsDraft({ unit: id, text, error: null })
            onChange(updateUnit(config, id, { params: parsed as Record<string, unknown> }))
          }}
        />
        {paramsError && (
          <span className="field__error" id={`${paramsId}-error`}>
            {paramsError}
          </span>
        )}
        {type && !readOnly && (
          <button
            type="button"
            className="link-button small"
            onClick={() => onChange(updateUnit(config, id, { params: structuredClone(type.params_example) }))}
          >
            Use example params
          </button>
        )}
      </div>

      {(category === 'start' || config.start === id) && (
        <div className="field">
          <span className="field__label">Start</span>
          {config.start === id ? (
            <span className="badge badge--start">start unit</span>
          ) : (
            <button type="button" className="button" disabled={readOnly} onClick={() => onChange(setStart(config, id))}>
              Make this the start unit
            </button>
          )}
        </div>
      )}

      {category === 'end' ? (
        <p className="muted small">End unit: the run finishes here, so it has no routes or next.</p>
      ) : (
        <>
          <div className="field">
            <span className="field__label">Routes</span>
            {routes.length === 0 && <span className="muted small">None. Drag from the unit's bottom handle to add one.</span>}
            {routes.map(([label, target]) => (
              <div className="route-row" key={label}>
                <CommitInput
                  label={`Route ${label} label`}
                  value={label}
                  disabled={readOnly}
                  onCommit={(next) => onChange(renameRoute(config, id, label, next))}
                />
                <span aria-hidden>→</span>
                <select
                  className="input"
                  aria-label={`Route ${label} goes to`}
                  value={target}
                  disabled={readOnly}
                  onChange={(e) => onChange(connect(config, id, e.target.value, label))}
                >
                  {choicesFor(target).map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove route ${label}`}
                  disabled={readOnly}
                  onClick={() => onChange(disconnect(config, id, 'route', label))}
                >
                  ×
                </button>
              </div>
            ))}
            {!readOnly && others.length > 1 && (
              <button
                type="button"
                className="link-button small"
                onClick={() => {
                  const existing = unit.routes ?? {}
                  let label = unusedSuggestion ?? 'route'
                  for (let n = 2; label in existing; n++) label = `route_${n}`
                  const target = others.find((o) => o !== id) ?? id
                  onChange(connect(config, id, target, label))
                }}
              >
                + Add route{unusedSuggestion ? ` "${unusedSuggestion}"` : ''}
              </button>
            )}
          </div>

          <label className="field">
            <span className="field__label">
              Next <span className="muted">(when the unit returns Default)</span>
            </span>
            <select
              className="input"
              value={unit.next ?? ''}
              disabled={readOnly}
              onChange={(e) =>
                onChange(e.target.value ? connect(config, id, e.target.value, null) : disconnect(config, id, 'next'))
              }
            >
              <option value="">— none: the workflow ends —</option>
              {choicesFor(unit.next).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      {!readOnly && (
        <button
          type="button"
          className="button button--danger"
          onClick={() => {
            onChange(removeUnits(config, [id]))
            onSelect(null)
          }}
        >
          Delete unit
        </button>
      )}
    </aside>
  )
}

function EdgeInspector({
  config,
  readOnly,
  onChange,
  onSelect,
  edge,
}: Props & { edge: Extract<Selection, { kind: 'edge' }> }) {
  const unit = config.units[edge.from]
  const to = edge.via === 'next' ? unit.next : unit.routes?.[edge.label ?? '']
  if (!to) return null
  return (
    <aside className="panel inspector" aria-label="Connection">
      <div className="panel__head">
        <h3>Connection</h3>
        <button type="button" className="icon-button" onClick={() => onSelect(null)} aria-label="Close connection">
          ×
        </button>
      </div>
      <p>
        <code>{edge.from}</code> → <code>{to}</code>
      </p>
      {edge.via === 'next' ? (
        <p className="muted small">
          Taken when <code>{edge.from}</code> returns Default.
        </p>
      ) : (
        <CommitInput
          label="Route label"
          value={edge.label ?? ''}
          disabled={readOnly}
          onCommit={(next) => {
            onChange(renameRoute(config, edge.from, edge.label ?? '', next))
            onSelect({ ...edge, label: next })
          }}
        />
      )}
      {!readOnly && (
        <button
          type="button"
          className="button button--danger"
          onClick={() => {
            onChange(disconnect(config, edge.from, edge.via, edge.label))
            onSelect(null)
          }}
        >
          Delete connection
        </button>
      )}
    </aside>
  )
}

function sameJson(a: string, b: string): boolean {
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b))
  } catch {
    return false
  }
}
