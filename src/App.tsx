import { useCallback, useEffect, useState } from 'react'
import { ENGINE_URL, listWorkflows } from './api'
import { WorkflowDetails } from './components/WorkflowDetails'
import { WorkflowList } from './components/WorkflowList'
import { useAsync } from './useAsync'

interface Selection {
  workflow: string | null
  unit: string | null
}

const loadWorkflows = (_key: string, signal: AbortSignal) => listWorkflows(signal)

function readUrl(): Selection {
  const params = new URLSearchParams(window.location.search)
  return { workflow: params.get('workflow'), unit: params.get('unit') }
}

function writeUrl(sel: Selection) {
  const params = new URLSearchParams()
  if (sel.workflow) params.set('workflow', sel.workflow)
  if (sel.workflow && sel.unit) params.set('unit', sel.unit)
  const query = params.toString()
  const url = `${window.location.pathname}${query ? `?${query}` : ''}`
  if (url !== `${window.location.pathname}${window.location.search}`) {
    window.history.pushState(null, '', url)
  }
}

export default function App() {
  const [selection, setSelection] = useState<Selection>(readUrl)
  const [workflows, reloadWorkflows] = useAsync('workflows', loadWorkflows)

  // The selection lives in the URL, so links can be shared and Back works.
  useEffect(() => {
    const onPop = () => setSelection(readUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const select = useCallback((sel: Selection) => {
    setSelection(sel)
    writeUrl(sel)
  }, [])

  return (
    <div className="app">
      <header className="topbar">
        <h1>Workflow engine</h1>
        <span className="muted small" title="Set VITE_ENGINE_URL to change">
          {ENGINE_URL}
        </span>
      </header>
      <div className="layout">
        <WorkflowList
          state={workflows}
          selected={selection.workflow}
          onSelect={(workflow) => select({ workflow, unit: null })}
          onReload={reloadWorkflows}
        />
        <main className="main">
          {selection.workflow ? (
            <WorkflowDetails
              // Fresh state (tab, loading) for each workflow.
              key={selection.workflow}
              name={selection.workflow}
              selectedUnit={selection.unit}
              onSelectUnit={(unit) => select({ workflow: selection.workflow, unit })}
            />
          ) : (
            <div className="empty">
              <p>Select a workflow to see its flow.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
