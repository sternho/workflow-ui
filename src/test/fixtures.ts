import type { UnitTypeInfo, WorkflowDefinition, WorkflowInfo } from '../api'

// Matches what the engine returns for its sample config/workflows.yaml.
export const orderApproval: WorkflowDefinition = {
  name: 'order_approval',
  start: 'validate',
  max_steps: 100,
  timeout_ms: 5000,
  order: ['validate', 'check_amount', 'reject', 'manual_review', 'approve', 'respond'],
  units: {
    validate: {
      type: 'require_fields',
      params: { fields: ['customer_id', 'amount'] },
      routes: { ok: 'check_amount', missing: 'reject' },
    },
    check_amount: {
      type: 'threshold',
      params: { field: 'amount', threshold: 1000 },
      routes: { high: 'manual_review', low: 'approve' },
    },
    manual_review: { type: 'set_values', params: { values: { status: 'pending_review' } }, next: 'respond' },
    approve: { type: 'set_values', params: { values: { status: 'approved' } }, next: 'respond' },
    reject: { type: 'respond', params: { body: { status: 'rejected' }, include_data: true } },
    respond: { type: 'respond', params: {} },
  },
  edges: [
    { from: 'validate', to: 'check_amount', via: 'route', label: 'ok' },
    { from: 'validate', to: 'reject', via: 'route', label: 'missing' },
    { from: 'check_amount', to: 'manual_review', via: 'route', label: 'high' },
    { from: 'check_amount', to: 'approve', via: 'route', label: 'low' },
    { from: 'manual_review', to: 'respond', via: 'next' },
    { from: 'approve', to: 'respond', via: 'next' },
  ],
}

export const auditLog: WorkflowDefinition = {
  name: 'audit_log',
  start: 'mark',
  max_steps: 100,
  timeout_ms: 30000,
  order: ['mark', 'done'],
  units: {
    mark: { type: 'set_values', params: { values: { logged: true } }, next: 'done' },
    done: { type: 'end', params: {} },
  },
  edges: [{ from: 'mark', to: 'done', via: 'next' }],
}

export const workflowList: WorkflowInfo[] = [
  {
    name: 'order_approval',
    start: 'validate',
    trigger: { type: 'http' },
    timeout_ms: 5000,
    units: Object.keys(orderApproval.units),
  },
  { name: 'audit_log', start: 'mark', trigger: { type: 'kafka', topic: 'audit' }, timeout_ms: 30000, units: ['mark', 'done'] },
]

export const unitTypes: UnitTypeInfo[] = [
  {
    name: 'end',
    description: 'Ends the workflow without output.',
    category: 'end',
    routes: [],
    ends: true,
    params_example: {},
  },
  {
    name: 'http_trigger',
    description: 'Runs the workflow when it is called with POST /run.',
    category: 'start',
    routes: [],
    ends: false,
    params_example: {},
  },
  {
    name: 'respond',
    description: 'Ends the workflow with an output.',
    category: 'end',
    routes: [],
    ends: true,
    params_example: { body: { status: 'ok' } },
  },
  {
    name: 'threshold',
    description: 'Compares a number field with a threshold.',
    category: 'process',
    routes: ['high', 'low'],
    ends: false,
    params_example: { field: 'amount', threshold: 1000 },
  },
]
