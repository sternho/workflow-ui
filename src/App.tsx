import { useCallback, useEffect, useRef, useState } from 'react'
import { ENGINE_URL, getAdminToken, listUnitTypes, listWorkflows, setAdminToken } from './api'
import { WorkflowDetails } from './components/WorkflowDetails'
import { WorkflowList } from './components/WorkflowList'
import { WorkflowEditor } from './editor/WorkflowEditor'
import { useAsync } from './useAsync'

/** What the page shows; kept in the URL so links can be shared and Back works. */
interface Selection {
  workflow: string | null
  unit: string | null
  /** Editing `workflow`. */
  edit: boolean
  /** Creating a new workflow. */
  create: boolean
}

const NONE: Selection = { workflow: null, unit: null, edit: false, create: false }

const loadWorkflows = (_key: string, signal: AbortSignal) => listWorkflows(signal)
const loadUnitTypes = (_key: string, signal: AbortSignal) => listUnitTypes(signal)

function readUrl(): Selection {
  const p = new URLSearchParams(window.location.search)
  const create = p.get('new') === '1'
  return {
    workflow: create ? null : p.get('workflow'),
    unit: p.get('unit'),
    edit: !create && p.get('edit') === '1' && !!p.get('workflow'),
    create,
  }
}

function writeUrl(sel: Selection) {
  const p = new URLSearchParams()
  if (sel.create) p.set('new', '1')
  if (sel.workflow) p.set('workflow', sel.workflow)
  if (sel.workflow && sel.edit) p.set('edit', '1')
  if (sel.workflow && !sel.edit && sel.unit) p.set('unit', sel.unit)
  const query = p.toString()
  const url = `${window.location.pathname}${query ? `?${query}` : ''}`
  if (url !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, '', url)
}

export default function App() {
  const [selection, setSelection] = useState<Selection>(readUrl)
  const [workflows, reloadWorkflows] = useAsync('workflows', loadWorkflows)
  const editable = workflows?.status === 'ok' && workflows.data.editable
  const editing = selection.edit || selection.create
  const [unitTypes] = useAsync(editing ? 'unit-types' : null, loadUnitTypes)
  const dirty = useRef(false)
  const selectionRef = useRef(selection)
  useEffect(() => {
    selectionRef.current = selection
  }, [selection])

  useEffect(() => {
    const onPop = () => {
      if (dirty.current && !window.confirm('Leave the editor? Your unsaved changes will be lost.')) {
        writeUrl(selectionRef.current)
        return
      }
      setSelection(readUrl())
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const select = useCallback((sel: Selection, { force = false } = {}) => {
    if (!force && dirty.current && !window.confirm('Leave the editor? Your unsaved changes will be lost.')) return
    dirty.current = false
    setSelection(sel)
    writeUrl(sel)
  }, [])
  const onDirtyChange = useCallback((d: boolean) => {
    dirty.current = d
  }, [])

  return (
    <div className="app">
      <header className="topbar">
        <h1>Workflow engine</h1>
        <span className="muted small" title="Set VITE_ENGINE_URL to change">
          {ENGINE_URL}
          {workflows?.status === 'ok' && workflows.data.source && ` · ${workflows.data.source}`}
        </span>
        <TokenButton />
      </header>
      <div className="layout">
        <WorkflowList
          state={workflows?.status === 'ok' ? { status: 'ok', data: workflows.data.workflows } : workflows}
          selected={selection.workflow}
          editable={editable}
          onSelect={(workflow) => select({ ...NONE, workflow })}
          onCreate={() => select({ ...NONE, create: true })}
          onReload={reloadWorkflows}
        />
        <main className="main">
          {editing ? (
            unitTypes?.status === 'ok' ? (
              <WorkflowEditor
                key={selection.create ? '\u0000new' : selection.workflow}
                name={selection.create ? null : selection.workflow}
                unitTypes={unitTypes.data}
                onDirtyChange={onDirtyChange}
                onSaved={(name, created) => {
                  reloadWorkflows()
                  if (created) select({ ...NONE, workflow: name, edit: true }, { force: true })
                }}
                onDeleted={() => {
                  reloadWorkflows()
                  select(NONE, { force: true })
                }}
                onClose={() =>
                  select(selection.create ? NONE : { ...NONE, workflow: selection.workflow }, { force: true })
                }
              />
            ) : unitTypes?.status === 'error' ? (
              <div className="details">
                <div className="notice notice--error" role="alert">
                  <p>Could not load the unit types: {unitTypes.error.message}</p>
                </div>
              </div>
            ) : (
              <div className="details muted">Loading the editor…</div>
            )
          ) : selection.workflow ? (
            <WorkflowDetails
              key={selection.workflow}
              name={selection.workflow}
              selectedUnit={selection.unit}
              editable={editable}
              onEdit={() => select({ ...NONE, workflow: selection.workflow, edit: true })}
              onSelectUnit={(unit) => select({ ...NONE, workflow: selection.workflow, unit })}
            />
          ) : (
            <div className="empty">
              <p>Select a workflow to see its flow.</p>
              {editable && (
                <button type="button" className="button button--primary" onClick={() => select({ ...NONE, create: true })}>
                  Create a workflow
                </button>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

/** Sets the engine's ADMIN_TOKEN for this tab, for saving and deleting workflows. */
function TokenButton() {
  const [has, setHas] = useState(() => !!getAdminToken())
  return (
    <button
      type="button"
      className="button button--small topbar__token"
      onClick={() => {
        const value = window.prompt(
          has
            ? 'Admin token for saving workflows (leave empty to forget it):'
            : 'Admin token for saving workflows (the engine’s ADMIN_TOKEN). Kept for this tab only.',
          '',
        )
        if (value === null) return
        setAdminToken(value.trim())
        setHas(!!value.trim())
      }}
    >
      {has ? 'Admin token set' : 'Set admin token'}
    </button>
  )
}
