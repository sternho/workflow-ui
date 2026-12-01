import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { WorkflowConfig } from '../api'
import { auditLog, orderApproval, unitTypes } from '../test/fixtures'
import { ConnectDialog } from './ConnectDialog'

// ----- A small in-memory engine with a MongoDB-like store -----

interface Stored {
  config: WorkflowConfig
  version: number
}

let store: Record<string, Stored>
let requiredToken: string | null
let editable: boolean
let requests: { method: string; url: string; body?: unknown; auth?: string | null }[]

const auditConfig: WorkflowConfig = { start: 'mark', units: auditLog.units }

function definition(name: string, cfg: WorkflowConfig) {
  return { ...auditLog, name, start: cfg.start, units: cfg.units, edges: [], order: Object.keys(cfg.units) }
}

function reply(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

async function engine(url: string, init: RequestInit = {}): Promise<Response> {
  const method = init.method ?? 'GET'
  const body = init.body ? JSON.parse(init.body as string) : undefined
  const auth = new Headers(init.headers).get('authorization')
  requests.push({ method, url, body, auth })
  const u = new URL(url, 'http://ui.test')
  const path = u.pathname.replace(/^\/api/, '')
  const name = decodeURIComponent(path.split('/')[2] ?? '')

  if (path === '/workflows' && method === 'GET') {
    const workflows = Object.entries(store).map(([n, s]) => ({
      name: n,
      start: s.config.start,
      timeout_ms: 30000,
      units: Object.keys(s.config.units),
    }))
    return reply(200, { workflows, editable, source: editable ? 'mongodb test.workflows' : 'file x.yaml' })
  }
  if (path === '/unit-types') return reply(200, { unit_types: unitTypes })
  if (path.endsWith('/config')) {
    const s = store[name]
    return s ? reply(200, { name, version: editable ? s.version : undefined, config: s.config }) : reply(404, { error: 'nope' })
  }
  if (method === 'GET' && path.startsWith('/workflows/')) {
    const s = store[name]
    return s ? reply(200, definition(name, s.config)) : reply(404, { error: `unknown workflow \`${name}\`` })
  }
  if (method === 'PUT') {
    const cfg: WorkflowConfig = body.config
    if (!(cfg.start in cfg.units)) return reply(422, { error: `workflow \`${name}\`: start unit \`${cfg.start}\` is not defined` })
    if (u.searchParams.get('dry_run') === 'true') return reply(200, { valid: true, definition: definition(name, cfg) })
    if (requiredToken && auth !== `Bearer ${requiredToken}`) return reply(401, { error: 'missing or wrong admin token' })
    const existing = store[name]
    if (body.version === undefined && existing) return reply(409, { error: `workflow \`${name}\` already exists` })
    if (body.version !== undefined && (!existing || existing.version !== body.version)) {
      return reply(409, { error: `workflow \`${name}\` was changed or deleted by someone else` })
    }
    const version = (existing?.version ?? 0) + 1
    store[name] = { config: cfg, version }
    return reply(existing ? 200 : 201, { name, version, created: !existing, definition: definition(name, cfg) })
  }
  if (method === 'DELETE') {
    const version = Number(u.searchParams.get('version'))
    if (store[name]?.version !== version) return reply(409, { error: 'changed' })
    delete store[name]
    return reply(204)
  }
  return reply(404, { error: 'not found' })
}

beforeEach(() => {
  store = {
    audit_log: { config: structuredClone(auditConfig), version: 3 },
    order_approval: {
      config: { start: orderApproval.start, timeout_ms: 5000, units: structuredClone(orderApproval.units) },
      version: 1,
    },
  }
  requiredToken = null
  editable = true
  requests = []
  sessionStorage.clear()
  vi.stubGlobal('fetch', vi.fn(engine))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const puts = () => requests.filter((r) => r.method === 'PUT' && !r.url.includes('dry_run'))
const checks = () => requests.filter((r) => r.url.includes('dry_run'))

async function openEditor(name: string) {
  window.history.replaceState(null, '', `/?workflow=${name}&edit=1`)
  render(<App />)
  return screen.findByRole('region', { name: `Editing ${name}` })
}

describe('workflow editor', () => {
  it('offers Edit and New only when the engine can save', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /order_approval/ }))
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('region', { name: 'Editing order_approval' })).toBeInTheDocument()
    expect(window.location.search).toBe('?workflow=order_approval&edit=1')
    expect(screen.getByRole('button', { name: '+ New' })).toBeInTheDocument()
  })

  it('edits a unit, checks the draft, and saves with the version it read', async () => {
    const user = userEvent.setup()
    await openEditor('audit_log')
    expect(screen.getByText('version 3')).toBeInTheDocument()

    fireEvent.click(await screen.findByTestId('unit-node-mark'))
    const panel = screen.getByRole('complementary', { name: 'Unit mark' })
    const params = within(panel).getByRole('textbox', { name: /Params/ })
    fireEvent.change(params, { target: { value: '{ "values": { "logged": false } }' } })

    expect(await screen.findByText('✓ Valid')).toBeInTheDocument()
    expect(checks().at(-1)!.body).toMatchObject({ config: { units: { mark: { params: { values: { logged: false } } } } } })
    // Typed formatting is kept while it matches the stored params.
    expect(params).toHaveValue('{ "values": { "logged": false } }')
    expect(screen.getByText(/unsaved changes/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Saved\. The engine uses it now/)).toBeInTheDocument()
    expect(puts()).toHaveLength(1)
    expect(puts()[0].url).toBe('/api/workflows/audit_log')
    expect(puts()[0].body).toMatchObject({ version: 3, config: { start: 'mark' } })
    expect(store.audit_log.version).toBe(4)
    expect(store.audit_log.config.units.mark.params).toEqual({ values: { logged: false } })
    // Positions are saved for every unit.
    expect(Object.keys(store.audit_log.config.layout!).sort()).toEqual(['done', 'mark'])
    expect(screen.getByText('version 4')).toBeInTheDocument()
  })

  it('shows an invalid params box without changing the workflow', async () => {
    await openEditor('audit_log')
    fireEvent.click(await screen.findByTestId('unit-node-mark'))
    const params = screen.getByRole('textbox', { name: /Params/ })
    fireEvent.change(params, { target: { value: '{ "values": ' } })
    expect(params).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(/Unexpected end of JSON input|JSON/, { selector: '.field__error' })).toBeInTheDocument()
    fireEvent.change(params, { target: { value: '[1]' } })
    expect(screen.getByText('Params must be a JSON object')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument() // still not dirty
  })

  it('renames a unit and every reference to it', async () => {
    const user = userEvent.setup()
    await openEditor('audit_log')
    fireEvent.click(await screen.findByTestId('unit-node-done'))
    const id = within(screen.getByRole('complementary', { name: 'Unit done' })).getByRole('textbox', { name: 'Id' })
    await user.clear(id)
    await user.type(id, 'finish{Enter}')
    expect(await screen.findByRole('complementary', { name: 'Unit finish' })).toBeInTheDocument()
    expect(screen.getByTestId('unit-node-finish')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('unit-node-mark'))
    expect(screen.getByRole('combobox', { name: /Next/ })).toHaveValue('finish')

    // A taken name is refused with the reason.
    const markId = screen.getByRole('textbox', { name: 'Id' })
    await user.clear(markId)
    await user.type(markId, 'finish{Enter}')
    expect(screen.getByText('A unit named finish already exists')).toBeInTheDocument()
  })

  it('creates a workflow from the palette and opens it after saving', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: '+ New' }))
    const editor = await screen.findByRole('region', { name: 'New workflow' })
    expect(within(editor).getByText(/Drag a start unit/)).toBeInTheDocument()
    // The palette is grouped by category.
    for (const group of ['Start units', 'Process units', 'End units']) {
      expect(within(editor).getByRole('region', { name: group })).toBeInTheDocument()
    }

    // The start unit becomes the start; a second one cannot be added.
    await user.click(screen.getByRole('button', { name: 'Add http_trigger' }))
    expect(await screen.findByTestId('unit-node-http_trigger')).toHaveTextContent(/start/i)
    expect(screen.getByRole('button', { name: 'Add http_trigger' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Add threshold' }))
    await user.click(screen.getByRole('button', { name: 'Add respond' }))
    expect(screen.getByTestId('unit-node-threshold')).not.toHaveTextContent(/start/i)
    expect(screen.getByTestId('unit-node-respond')).toHaveTextContent(/end/i)

    // trigger -> threshold. The start unit is not offered as a target.
    fireEvent.click(screen.getByTestId('unit-node-http_trigger'))
    const next = screen.getByRole('combobox', { name: /Next/ })
    expect(within(next).queryByRole('option', { name: 'http_trigger' })).toBeNull()
    await user.selectOptions(next, 'threshold')

    // An end unit has no routes or next.
    fireEvent.click(screen.getByTestId('unit-node-respond'))
    expect(screen.getByText(/End unit: the run finishes here/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: /Next/ })).toBeNull()

    // Connect threshold -> respond on "high" from the inspector.
    fireEvent.click(screen.getByTestId('unit-node-threshold'))
    await user.click(screen.getByRole('button', { name: '+ Add route "high"' }))
    expect(screen.getByRole('combobox', { name: 'Route high goes to' })).toHaveValue('respond')

    const save = screen.getByRole('button', { name: 'Create' })
    expect(save).toBeDisabled() // no name yet
    fireEvent.click(screen.getByRole('button', { name: 'Close unit' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'bad name')
    expect(screen.getByText('Use 1-100 letters, digits, _ - or .')).toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', { name: 'Name' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'refund')
    await screen.findByText('✓ Valid')
    await user.click(save)

    expect(await screen.findByRole('region', { name: 'Editing refund' })).toBeInTheDocument()
    expect(window.location.search).toBe('?workflow=refund&edit=1')
    expect(puts()[0].body).toMatchObject({
      config: {
        start: 'http_trigger',
        units: {
          http_trigger: { type: 'http_trigger', params: {}, next: 'threshold' },
          threshold: { type: 'threshold', params: { field: 'amount', threshold: 1000 }, routes: { high: 'respond' } },
          respond: { type: 'respond', params: { body: { status: 'ok' } } },
        },
      },
    })
    expect(puts()[0].body).not.toHaveProperty('version')
    expect(store.refund.version).toBe(1)
    expect(await screen.findByRole('button', { name: /refund/ })).toBeInTheDocument()
  })

  it('adds a unit dropped from the palette where it is dropped', async () => {
    await openEditor('audit_log')
    const canvas = screen.getByTestId('editor-canvas')
    const data = new Map([['application/x-workflow-unit-type', 'end']])
    const dataTransfer = { types: [...data.keys()], getData: (k: string) => data.get(k) ?? '', dropEffect: 'none' }
    fireEvent.dragOver(canvas, { dataTransfer })
    fireEvent.drop(canvas, { dataTransfer, clientX: 300, clientY: 200 })
    expect(await screen.findByTestId('unit-node-end')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Unit end' })).toBeInTheDocument()
  })

  it('asks for the admin token when the engine wants one, then saves', async () => {
    requiredToken = 's3cret'
    const user = userEvent.setup()
    await openEditor('audit_log')
    await screen.findByTestId('unit-node-done')
    await user.type(screen.getByRole('spinbutton', { name: 'Max steps' }), '7')
    await screen.findByText('✓ Valid')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('missing or wrong admin token')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Admin token'), 's3cret')
    await user.click(screen.getByRole('button', { name: 'Use token and save' }))
    expect(await screen.findByText(/Saved/)).toBeInTheDocument()
    expect(puts().at(-1)!.auth).toBe('Bearer s3cret')
    expect(sessionStorage.getItem('workflow-ui.adminToken')).toBe('s3cret')
  })

  it('does not overwrite a newer version and offers to load it', async () => {
    const user = userEvent.setup()
    await openEditor('audit_log')
    await screen.findByTestId('unit-node-done')
    await user.type(screen.getByRole('spinbutton', { name: 'Max steps' }), '7')
    // Someone else saves in the meantime.
    store.audit_log = { config: { ...auditConfig, max_steps: 9 }, version: 4 }
    await screen.findByText('✓ Valid')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/changed or deleted by someone else/)).toBeInTheDocument()
    expect(store.audit_log.config.max_steps).toBe(9)

    await user.click(screen.getByRole('button', { name: 'Load the latest version' }))
    expect(await screen.findByText('version 4')).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Max steps' })).toHaveValue(9)
  })

  it('reports an invalid draft and will not save it', async () => {
    const user = userEvent.setup()
    await openEditor('audit_log')
    fireEvent.click(await screen.findByTestId('unit-node-mark'))
    await user.click(screen.getByRole('button', { name: 'Delete unit' }))
    // Deleting the start unit moves the start to a remaining unit.
    expect(screen.queryByTestId('unit-node-mark')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Start unit' })).toHaveValue('done')
    await screen.findByText('✓ Valid')

    // Make the engine reject the next check.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) =>
        url.includes('dry_run') ? reply(422, { error: 'workflow `audit_log`, unit `done`: invalid params' }) : engine(url, init),
      ),
    )
    fireEvent.click(screen.getByTestId('unit-node-done'))
    fireEvent.change(screen.getByRole('textbox', { name: /Params/ }), { target: { value: '{"x": 1}' } })
    expect(await screen.findByText(/✗ workflow `audit_log`, unit `done`: invalid params/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('deletes a workflow after confirmation', async () => {
    const user = userEvent.setup()
    await openEditor('audit_log')
    await user.click(await screen.findByRole('button', { name: 'Delete workflow' }))
    await waitFor(() => expect(store.audit_log).toBeUndefined())
    expect(requests.find((r) => r.method === 'DELETE')!.url).toBe('/api/workflows/audit_log?version=3')
    expect(await screen.findByText('Select a workflow to see its flow.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /audit_log/ })).not.toBeInTheDocument()
  })

  it('asks before leaving with unsaved changes', async () => {
    const user = userEvent.setup()
    await openEditor('audit_log')
    await screen.findByTestId('unit-node-done')
    await user.type(screen.getByRole('spinbutton', { name: 'Max steps' }), '7')

    vi.mocked(window.confirm).mockReturnValueOnce(false)
    await user.click(screen.getByRole('button', { name: /order_approval/ }))
    expect(screen.getByRole('region', { name: 'Editing audit_log' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(await screen.findByRole('region', { name: 'Workflow audit_log' })).toBeInTheDocument()
    expect(store.audit_log.config.start).toBe('mark')
  })

  it('is read-only when the engine reads its config from a file', async () => {
    editable = false
    await openEditor('audit_log')
    expect(screen.getByText(/workflows cannot be changed here/)).toBeInTheDocument()
    expect(screen.getByText('read-only')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Unit types' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add end' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '+ New' })).not.toBeInTheDocument()
  })
})

describe('ConnectDialog', () => {
  const unit = { type: 'threshold', params: {}, routes: { high: 'x' } }
  const type = unitTypes.find((t) => t.name === 'threshold')

  it('suggests the first free route of the unit type', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(<ConnectDialog from="a" to="b" unit={unit} type={type} onConfirm={onConfirm} onCancel={() => {}} />)
    expect(screen.getByRole('radio', { name: /On route low/ })).toBeChecked()
    expect(screen.getByText('(now goes to x)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(onConfirm).toHaveBeenCalledWith('low')
  })

  it('can connect as next or with a custom label, and warns about replacing', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(<ConnectDialog from="a" to="b" unit={unit} type={type} onConfirm={onConfirm} onCancel={() => {}} />)
    await user.click(screen.getByRole('radio', { name: /On route high/ }))
    expect(screen.getByText('This replaces the move to x.')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: /By default/ }))
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(onConfirm).toHaveBeenLastCalledWith(null)

    await user.type(screen.getByRole('textbox', { name: 'Route label' }), 'retry')
    expect(screen.getByRole('radio', { name: /another route/ })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(onConfirm).toHaveBeenLastCalledWith('retry')
  })

  it('closes on Escape', async () => {
    const onCancel = vi.fn()
    render(<ConnectDialog from="a" to="b" unit={unit} onConfirm={() => {}} onCancel={onCancel} />)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onCancel).toHaveBeenCalled()
  })
})
