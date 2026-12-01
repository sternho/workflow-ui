import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { auditLog, orderApproval, workflowList } from './test/fixtures'

type Handler = (path: string) => { status: number; body: unknown } | 'network-error'

let handler: Handler
const calls: string[] = []

function json(status: number, body: unknown) {
  return { status, body }
}

const engine: Handler = (path) => {
  if (path === '/api/workflows') return json(200, { workflows: workflowList, editable: false, source: 'file config/workflows.yaml' })
  if (path === '/api/workflows/order_approval') return json(200, orderApproval)
  if (path === '/api/workflows/audit_log') return json(200, auditLog)
  return json(404, { error: `unknown workflow \`${decodeURIComponent(path.split('/').pop()!)}\`` })
}

beforeEach(() => {
  handler = engine
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      const res = handler(url)
      if (res === 'network-error') throw new TypeError('Failed to fetch')
      return new Response(JSON.stringify(res.body), {
        status: res.status,
        headers: { 'content-type': 'application/json' },
      })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App', () => {
  it('lists the workflows from the engine', async () => {
    render(<App />)
    const nav = screen.getByRole('navigation', { name: 'Workflows' })
    expect(await within(nav).findByRole('button', { name: /order_approval/ })).toBeInTheDocument()
    expect(within(nav).getByRole('button', { name: /audit_log/ })).toHaveTextContent('2 units · timeout 30 s')
    expect(within(nav).getByRole('button', { name: /order_approval/ })).toHaveTextContent('6 units · timeout 5 s')
    // How each workflow starts.
    expect(within(nav).getByRole('button', { name: /order_approval/ })).toHaveTextContent('HTTP')
    expect(within(nav).getByRole('button', { name: /audit_log/ })).toHaveTextContent('Kafka · audit')
    expect(screen.getByText('Select a workflow to see its flow.')).toBeInTheDocument()
  })

  it('filters the list', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: /order_approval/ })
    await user.type(screen.getByRole('searchbox', { name: 'Filter workflows' }), 'audit')
    expect(screen.queryByRole('button', { name: /order_approval/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /audit_log/ })).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox'), 'zzz')
    expect(screen.getByText('No workflow matches “auditzzz”.')).toBeInTheDocument()
  })

  it('shows the selected workflow with its flow and summary', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /order_approval/ }))

    const details = await screen.findByRole('region', { name: 'Workflow order_approval' })
    expect(within(details).getByRole('heading', { name: 'order_approval' })).toBeInTheDocument()
    expect(details).toHaveTextContent('Units6')
    expect(details).toHaveTextContent('Timeout5 s')
    expect(details).toHaveTextContent('Max steps100')
    expect(window.location.search).toBe('?workflow=order_approval')
    expect(screen.getByRole('button', { name: /order_approval/ })).toHaveAttribute('aria-current', 'page')

    // One graph node per unit.
    for (const id of Object.keys(orderApproval.units)) {
      expect(await screen.findByTestId(`unit-node-${id}`)).toBeInTheDocument()
    }
    expect(screen.getByTestId('unit-node-validate')).toHaveTextContent(/start/i)
    expect(screen.getByTestId('unit-node-respond')).toHaveTextContent(/end/i)

    // With no unit selected the panel lists the units in flow order.
    const units = screen.getByRole('complementary', { name: 'Units' })
    expect(within(units).getAllByRole('button').map((b) => b.textContent)).toEqual(orderApproval.order)
  })

  it('shows unit details and follows routes', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/?workflow=order_approval')
    render(<App />)

    // fireEvent, not user-event: React Flow's zoom handler reads `view` from
    // mousedown, which user-event leaves empty under jsdom.
    fireEvent.click(await screen.findByTestId('unit-node-check_amount'))
    let panel = screen.getByRole('complementary', { name: 'Unit check_amount' })
    expect(panel).toHaveTextContent('threshold')
    expect(panel).toHaveTextContent('"threshold": 1000')
    expect(within(panel).getByRole('row', { name: /goto\("high"\) manual_review/ })).toBeInTheDocument()
    expect(within(panel).getByRole('row', { name: /goto\("low"\) approve/ })).toBeInTheDocument()
    expect(panel).toHaveTextContent('validate on "ok"')
    expect(window.location.search).toBe('?workflow=order_approval&unit=check_amount')

    await user.click(within(panel).getByRole('button', { name: 'approve' }))
    panel = screen.getByRole('complementary', { name: 'Unit approve' })
    expect(within(panel).getByRole('row', { name: /Default respond/ })).toBeInTheDocument()

    await user.click(within(panel).getByRole('button', { name: 'respond' }))
    panel = screen.getByRole('complementary', { name: 'Unit respond' })
    expect(panel).toHaveTextContent('Nothing: the workflow ends after this unit')
    expect(panel).toHaveTextContent('Params')
    expect(panel).toHaveTextContent('None.')

    await user.click(within(panel).getByRole('button', { name: 'Close unit details' }))
    expect(screen.getByRole('complementary', { name: 'Units' })).toBeInTheDocument()
    expect(window.location.search).toBe('?workflow=order_approval')
  })

  it('opens the workflow and unit from the URL and follows Back', async () => {
    window.history.replaceState(null, '', '/?workflow=audit_log&unit=done')
    render(<App />)
    expect(await screen.findByRole('complementary', { name: 'Unit done' })).toHaveTextContent('end')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /order_approval/ }))
    await screen.findByRole('region', { name: 'Workflow order_approval' })
    window.history.back()
    expect(await screen.findByRole('region', { name: 'Workflow audit_log' })).toBeInTheDocument()
  })

  it('shows the raw definition as JSON', async () => {
    const user = userEvent.setup()
    window.history.replaceState(null, '', '/?workflow=audit_log')
    render(<App />)
    await user.click(await screen.findByRole('tab', { name: 'JSON' }))
    const pre = screen.getByLabelText('Workflow definition JSON')
    expect(JSON.parse(pre.textContent!)).toEqual(auditLog)
  })

  it('warns about unreachable units', async () => {
    handler = (path) =>
      path === '/api/workflows/odd'
        ? json(200, { ...auditLog, name: 'odd', unreachable: ['orphan'], units: { ...auditLog.units, orphan: { type: 'end', params: {} } } })
        : engine(path)
    window.history.replaceState(null, '', '/?workflow=odd')
    render(<App />)
    expect(await screen.findByRole('status')).toHaveTextContent('No path from mark reaches: orphan.')
    expect(await screen.findByTestId('unit-node-orphan')).toHaveTextContent(/unreachable/i)
  })

  it('reports an unknown workflow from the URL', async () => {
    window.history.replaceState(null, '', '/?workflow=nope')
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load nope: unknown workflow `nope`')
  })

  it('reports an unreachable engine and retries', async () => {
    handler = () => 'network-error'
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reach the workflow engine at /api')

    handler = engine
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: /order_approval/ })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('escapes workflow names in URLs', async () => {
    window.history.replaceState(null, '', '/?workflow=a%2Fb')
    render(<App />)
    await screen.findByRole('alert')
    expect(calls).toContain('/api/workflows/a%2Fb')
  })
})
