import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type OnNodesChange,
} from '@xyflow/react'
import '@xyflow/react/style.css'
import {
  ApiError,
  categoryOf,
  checkWorkflow,
  deleteWorkflow,
  formatDuration,
  getWorkflowConfig,
  saveWorkflow,
  setAdminToken,
  type UnitCategory,
  type UnitTypeInfo,
  type WorkflowConfig,
} from '../api'
import { nodeTypes } from '../components/nodeTypes'
import { layoutWorkflow, NODE_HEIGHT, NODE_WIDTH, type FlowEdge, type UnitNode } from '../layout'
import { ConnectDialog } from './ConnectDialog'
import { Inspector, type Selection } from './Inspector'
import {
  addUnit,
  connect,
  definitionOf,
  disconnect,
  emptyWorkflow,
  moveUnit,
  normalize,
  removeUnits,
  tidyLayout,
  withLayout,
} from './model'
import { Palette, UNIT_TYPE_MIME } from './Palette'

const NAME_PATTERN = /^[A-Za-z0-9_.-]{1,100}$/

interface Props {
  /** The workflow to edit, or null to create one. */
  name: string | null
  unitTypes: UnitTypeInfo[]
  /** Default timeout of the engine, shown when the workflow sets none. */
  defaultTimeoutMs?: number
  onDirtyChange: (dirty: boolean) => void
  onSaved: (name: string, created: boolean) => void
  onDeleted: (name: string) => void
  onClose: () => void
}

export function WorkflowEditor(props: Props) {
  return (
    <ReactFlowProvider>
      <EditorLoader {...props} />
    </ReactFlowProvider>
  )
}

type Loaded = { config: WorkflowConfig; version?: number }

function EditorLoader(props: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(props.name === null ? { config: emptyWorkflow() } : null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (props.name === null) return
    const controller = new AbortController()
    getWorkflowConfig(props.name, controller.signal).then(
      (stored) => setLoaded({ config: withLayout(stored.config, stored.name), version: stored.version }),
      (e: unknown) => !controller.signal.aborted && setError(e instanceof Error ? e.message : String(e)),
    )
    return () => controller.abort()
  }, [props.name, attempt])

  if (error) {
    return (
      <section className="details">
        <div className="notice notice--error" role="alert">
          <p>Could not load {props.name} for editing: {error}</p>
          <button
            type="button"
            onClick={() => {
              setError(null)
              setAttempt((n) => n + 1)
            }}
          >
            Retry
          </button>
        </div>
      </section>
    )
  }
  if (!loaded) return <section className="details muted">Loading {props.name}…</section>
  return (
    <Editor
      // Start over (discarding the draft) when a newer version is loaded.
      key={`${props.name}:${loaded.version}`}
      {...props}
      initial={loaded}
      reloadLatest={() => {
        setLoaded(null)
        setAttempt((n) => n + 1)
      }}
    />
  )
}

type Check = { status: 'idle' } | { status: 'checking' } | { status: 'valid' } | { status: 'invalid'; message: string }
type CheckResult = { structure: string } & ({ status: 'valid' } | { status: 'invalid'; message: string })
type SaveState =
  | { status: 'idle' | 'saving' }
  | { status: 'saved'; warning?: string }
  | { status: 'error'; message: string; needsToken?: boolean; conflict?: boolean }

function Editor({
  name: existingName,
  unitTypes,
  defaultTimeoutMs,
  initial,
  reloadLatest,
  onDirtyChange,
  onSaved,
  onDeleted,
  onClose,
}: Props & { initial: Loaded; reloadLatest: () => void }) {
  const creating = existingName === null
  const readOnly = !creating && initial.version === undefined
  const { screenToFlowPosition } = useReactFlow()
  const canvas = useRef<HTMLDivElement>(null)

  const [config, setConfig] = useState(initial.config)
  const [saved, setSaved] = useState(initial.config)
  const [version, setVersion] = useState(initial.version)
  const [newName, setNewName] = useState('')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [pending, setPending] = useState<{ from: string; to: string } | null>(null)
  const [checked, setChecked] = useState<CheckResult | null>(null)
  const [save, setSave] = useState<SaveState>({ status: 'idle' })
  const [token, setToken] = useState('')

  const nameId = useId()
  const name = creating ? newName.trim() : existingName
  const dirty = creating ? Object.keys(config.units).length > 0 || newName !== '' : JSON.stringify(config) !== JSON.stringify(saved)

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // Check the draft with the engine as the user edits. Moving units around
  // does not change what is checked, so it does not trigger a check.
  const structure = useMemo(() => JSON.stringify(normalize({ ...config, layout: undefined })), [config])
  const empty = Object.keys(config.units).length === 0
  useEffect(() => {
    if (empty) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const label = name && NAME_PATTERN.test(name) ? name : 'draft'
      checkWorkflow(label, JSON.parse(structure) as WorkflowConfig, controller.signal).then(
        () => setChecked({ structure, status: 'valid' }),
        (e: unknown) => {
          if (controller.signal.aborted) return
          setChecked({ structure, status: 'invalid', message: e instanceof Error ? e.message : String(e) })
        },
      )
    }, 400)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // `name` only labels the check; re-checking when it is typed is not needed.
  }, [structure, empty]) // eslint-disable-line react-hooks/exhaustive-deps
  const check: Check = empty
    ? { status: 'idle' }
    : checked?.structure === structure
      ? checked
      : { status: 'checking' }

  const change = useCallback((next: WorkflowConfig) => {
    setConfig(next)
    setSave((s) => (s.status === 'saved' ? { status: 'idle' } : s))
  }, [])

  // ----- Graph -----

  const categoryOfType = useMemo(() => {
    const byName = new Map(unitTypes.map((t) => [t.name, categoryOf(t)]))
    return (type: string): UnitCategory => byName.get(type) ?? 'process'
  }, [unitTypes])
  const categoryOfUnit = useCallback(
    (id: string): UnitCategory | undefined => {
      const unit = config.units[id]
      return unit && categoryOfType(unit.type)
    },
    [config, categoryOfType],
  )
  const startUnits = Object.keys(config.units).filter((id) => categoryOfUnit(id) === 'start')
  const hasStart = startUnits.length > 0

  const def = useMemo(() => definitionOf(name ?? 'draft', config), [name, config])
  const layout = useMemo(() => layoutWorkflow(def, categoryOfType), [def, categoryOfType])
  const nodes: UnitNode[] = useMemo(
    () =>
      layout.nodes.map((n) => ({
        ...n,
        draggable: !readOnly,
        selected: selection?.kind === 'unit' && selection.id === n.id,
        data: { ...n.data, editable: !readOnly },
      })),
    [layout, selection, readOnly],
  )
  const edges: FlowEdge[] = useMemo(
    () =>
      layout.edges.map((e) => {
        const selected =
          selection?.kind === 'edge' &&
          selection.from === e.source &&
          selection.via === e.data?.via &&
          (selection.via === 'next' || selection.label === e.data?.label)
        return { ...e, selected, className: `${e.className}${selected ? ' flow-edge--active' : ''}`, interactionWidth: 16 }
      }),
    [layout, selection],
  )

  const onNodesChange: OnNodesChange<UnitNode> = useCallback(
    (changes) => {
      if (readOnly) return
      let next = config
      for (const c of changes.getByType('position')) if (c.position) next = moveUnit(next, c.id, c.position)
      if (next !== config) setConfig(next)
    },
    [config, readOnly],
  )

  const addAt = useCallback(
    (type: UnitTypeInfo, center: { x: number; y: number }) => {
      const isStart = categoryOf(type) === 'start'
      // A workflow has one start unit.
      if (isStart && hasStart) return
      const position = { x: Math.round(center.x - NODE_WIDTH / 2), y: Math.round(center.y - NODE_HEIGHT / 2) }
      const { config: next, id } = addUnit(config, type.name, type.params_example, position, isStart)
      change(next)
      setSelection({ kind: 'unit', id })
    },
    [config, change, hasStart],
  )

  const addInMiddle = (type: UnitTypeInfo) => {
    const rect = canvas.current?.getBoundingClientRect()
    const centre = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : { x: 0, y: 0 }
    // Nudge so units added one after another do not land exactly on top of each other.
    const n = Object.keys(config.units).length % 5
    const p = screenToFlowPosition(centre)
    addAt(type, { x: p.x + n * 24, y: p.y + n * 24 })
  }

  // ----- Save / delete -----

  async function doSave() {
    if (!name || !NAME_PATTERN.test(name)) return
    setSave({ status: 'saving' })
    try {
      const report = await saveWorkflow(name, normalize(config), creating ? undefined : version)
      setVersion(report.version)
      setSaved(config)
      setSave({ status: 'saved', warning: report.reload_error })
      onSaved(name, report.created)
    } catch (e) {
      const status = e instanceof ApiError ? e.status : undefined
      setSave({
        status: 'error',
        message: e instanceof Error ? e.message : String(e),
        needsToken: status === 401,
        conflict: status === 409 && !creating,
      })
    }
  }

  async function doDelete() {
    if (creating || version === undefined || !existingName) return
    if (!window.confirm(`Delete workflow ${existingName}? Running servers stop offering it at once.`)) return
    setSave({ status: 'saving' })
    try {
      await deleteWorkflow(existingName, version)
      onDirtyChange(false)
      onDeleted(existingName)
    } catch (e) {
      const status = e instanceof ApiError ? e.status : undefined
      setSave({ status: 'error', message: e instanceof Error ? e.message : String(e), needsToken: status === 401 })
    }
  }

  const nameError = creating && newName.trim() !== '' && !NAME_PATTERN.test(newName.trim())
  const canSave =
    !readOnly && dirty && save.status !== 'saving' && !!name && NAME_PATTERN.test(name) && check.status !== 'invalid'
  const units = Object.keys(config.units)
  // Only start units can be the start; an older workflow's start is kept visible.
  const startChoices = config.start && !startUnits.includes(config.start) ? [config.start, ...startUnits] : startUnits
  // Nothing leads into a start unit, and nothing leaves an end unit.
  const canConnect = (from: string | null, to: string | null) =>
    !!from && !!to && from !== to && categoryOfUnit(from) !== 'end' && categoryOfUnit(to) !== 'start'

  const settings = (
    <>
      <h3>Workflow</h3>
      {creating && (
        <div className="field">
          <label className="field__label" htmlFor={nameId}>
            Name
          </label>
          <input
            id={nameId}
            className="input input--mono"
            value={newName}
            placeholder="e.g. refund_request"
            aria-invalid={nameError || undefined}
            aria-describedby={nameError ? `${nameId}-error` : undefined}
            onChange={(e) => setNewName(e.target.value)}
            autoFocus
          />
          {nameError && (
            <span className="field__error" id={`${nameId}-error`}>
              Use 1-100 letters, digits, _ - or .
            </span>
          )}
        </div>
      )}
      <label className="field">
        <span className="field__label">Start unit</span>
        <select
          className="input"
          value={config.start}
          disabled={readOnly || startChoices.length === 0}
          onChange={(e) => change({ ...config, start: e.target.value })}
        >
          {startChoices.length === 0 && <option value="">— add a start unit —</option>}
          {startChoices.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">Timeout (ms)</span>
        <input
          className="input"
          type="number"
          min={1}
          value={config.timeout_ms ?? ''}
          placeholder={defaultTimeoutMs ? `default (${formatDuration(defaultTimeoutMs)})` : 'engine default'}
          disabled={readOnly}
          onChange={(e) => change({ ...config, timeout_ms: e.target.value ? Number(e.target.value) : undefined })}
        />
      </label>
      <label className="field">
        <span className="field__label">Max steps</span>
        <input
          className="input"
          type="number"
          min={1}
          value={config.max_steps ?? ''}
          placeholder="100"
          disabled={readOnly}
          onChange={(e) => change({ ...config, max_steps: e.target.value ? Number(e.target.value) : undefined })}
        />
      </label>
      <p className="muted small">
        Select a unit or a connection to change it. Drag from a unit's bottom handle to another unit to connect them.
        Delete or Backspace removes what is selected.
      </p>
      {!creating && !readOnly && (
        <button type="button" className="button button--danger" onClick={doDelete}>
          Delete workflow
        </button>
      )}
    </>
  )

  return (
    <section className="editor" aria-label={creating ? 'New workflow' : `Editing ${existingName}`}>
      <header className="editor__bar">
        <div className="editor__title">
          <h2>{creating ? 'New workflow' : existingName}</h2>
          <span className="muted small">
            {readOnly ? 'read-only' : creating ? 'not saved yet' : `version ${version}`}
            {dirty && !readOnly && ' · unsaved changes'}
          </span>
        </div>
        <CheckBadge check={check} />
        <div className="editor__actions">
          <button
            type="button"
            className="button"
            disabled={readOnly || units.length === 0}
            onClick={() => change(tidyLayout(config))}
          >
            Tidy up
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              if (!dirty || window.confirm('Discard your unsaved changes?')) onClose()
            }}
          >
            {dirty ? 'Discard' : 'Close'}
          </button>
          <button type="button" className="button button--primary" disabled={!canSave} onClick={doSave}>
            {save.status === 'saving' ? 'Saving…' : creating ? 'Create' : 'Save'}
          </button>
        </div>
      </header>

      {readOnly && (
        <div className="notice notice--warn" role="status">
          The engine reads its config from a file, so workflows cannot be changed here. Start it with
          WORKFLOW_CONFIG_SOURCE=mongodb to edit them.
        </div>
      )}
      {save.status === 'saved' && (
        <div className="notice notice--ok" role="status">
          Saved{save.warning ? `, but this server could not reload: ${save.warning}` : '. The engine uses it now.'}
        </div>
      )}
      {save.status === 'error' && (
        <div className="notice notice--error" role="alert">
          <p>{save.message}</p>
          {save.needsToken && (
            <form
              className="token-form"
              onSubmit={(e) => {
                e.preventDefault()
                setAdminToken(token)
                void doSave()
              }}
            >
              <input
                className="input"
                type="password"
                placeholder="Admin token"
                aria-label="Admin token"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoFocus
              />
              <button type="submit" className="button" disabled={!token}>
                Use token and save
              </button>
            </form>
          )}
          {save.conflict && (
            <button
              type="button"
              className="button"
              onClick={() => {
                if (window.confirm('Load the latest version? Your changes here will be lost.')) reloadLatest()
              }}
            >
              Load the latest version
            </button>
          )}
        </div>
      )}

      <div className="editor__body">
        {!readOnly && <Palette types={unitTypes} hasStart={hasStart} onAdd={addInMiddle} />}
        <div
          ref={canvas}
          className="graph"
          data-testid="editor-canvas"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(UNIT_TYPE_MIME)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={(e) => {
            const typeName = e.dataTransfer.getData(UNIT_TYPE_MIME)
            const type = unitTypes.find((t) => t.name === typeName)
            if (!type || readOnly) return
            e.preventDefault()
            addAt(type, screenToFlowPosition({ x: e.clientX, y: e.clientY }))
          }}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            isValidConnection={(c) => canConnect(c.source, c.target)}
            onConnect={(c: Connection) =>
              !readOnly && canConnect(c.source, c.target) && setPending({ from: c.source, to: c.target })
            }
            onNodeClick={(_, n) => setSelection({ kind: 'unit', id: n.id })}
            onEdgeClick={(_, e) =>
              e.data && setSelection({ kind: 'edge', from: e.source, via: e.data.via, label: e.data.label })
            }
            onPaneClick={() => setSelection(null)}
            onNodesDelete={(deleted) => {
              change(removeUnits(config, deleted.map((n) => n.id)))
              setSelection(null)
            }}
            onEdgesDelete={(deleted) => {
              let next = config
              for (const e of deleted) if (e.data) next = disconnect(next, e.source, e.data.via, e.data.label)
              change(next)
              setSelection(null)
            }}
            deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
            nodesConnectable={!readOnly}
            // Fit an existing workflow on open. An empty canvas must not
            // fit itself to the first unit dropped: the view would jump and
            // the next units would land somewhere else than dropped.
            fitView={!creating}
            fitViewOptions={{ padding: 0.2, maxZoom: 1.1 }}
            defaultViewport={{ x: 40, y: 40, zoom: 1 }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
          {units.length === 0 && (
            <div className="canvas-hint muted">
              Drag a start unit (such as http_trigger or kafka_trigger) from the left onto the canvas to begin.
            </div>
          )}
        </div>
        <Inspector
          config={config}
          types={unitTypes}
          selection={selection}
          readOnly={readOnly}
          onChange={change}
          onSelect={setSelection}
          settings={settings}
        />
      </div>

      {pending && (
        <ConnectDialog
          from={pending.from}
          to={pending.to}
          unit={config.units[pending.from]}
          type={unitTypes.find((t) => t.name === config.units[pending.from].type)}
          onCancel={() => setPending(null)}
          onConfirm={(label) => {
            change(connect(config, pending.from, pending.to, label))
            setSelection({ kind: 'edge', from: pending.from, via: label === null ? 'next' : 'route', label: label ?? undefined })
            setPending(null)
          }}
        />
      )}
    </section>
  )
}

function CheckBadge({ check }: { check: Check }) {
  if (check.status === 'idle') return null
  if (check.status === 'checking') return <span className="check check--checking">Checking…</span>
  if (check.status === 'valid') return <span className="check check--valid">✓ Valid</span>
  return (
    <span className="check check--invalid" role="status" title={check.message}>
      ✗ {check.message}
    </span>
  )
}

