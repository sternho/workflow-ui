// Client for the workflow-engine HTTP API. Types mirror the engine's OpenAPI
// document (GET /api-docs/openapi.json).

export interface WorkflowInfo {
  name: string
  start: string
  /** How runs begin. Absent from engines without unit categories. */
  trigger?: TriggerInfo
  timeout_ms: number
  units: string[]
}

/** `http` (POST /run), `kafka` (a message on `topic`), or a custom start unit's type. */
export interface TriggerInfo {
  type: string
  topic?: string
}

/** Where a unit type can sit: one start unit begins a workflow, end units finish it. */
export type UnitCategory = 'start' | 'process' | 'end'

export interface Position {
  x: number
  y: number
}

export interface UnitConfig {
  type: string
  params: Record<string, unknown>
  routes?: Record<string, string>
  next?: string
}

export type EdgeKind = 'route' | 'next'

export interface WorkflowEdge {
  from: string
  to: string
  via: EdgeKind
  label?: string
}

export interface WorkflowDefinition {
  name: string
  start: string
  max_steps: number
  timeout_ms: number
  order: string[]
  unreachable?: string[]
  units: Record<string, UnitConfig>
  edges: WorkflowEdge[]
  /** Unit positions saved by the editor. */
  layout?: Record<string, Position>
}

/** A workflow as stored: the format of one entry in the engine's YAML file. */
export interface WorkflowConfig {
  start: string
  max_steps?: number
  timeout_ms?: number
  units: Record<string, UnitConfig>
  layout?: Record<string, Position>
}

export interface StoredWorkflow {
  name: string
  /** Absent when the engine's config source is read-only. */
  version?: number
  config: WorkflowConfig
}

export interface SaveReport {
  name: string
  version: number
  created: boolean
  definition: WorkflowDefinition
  reload_error?: string
}

export interface UnitTypeInfo {
  name: string
  description: string
  /** Absent from engines without unit categories. */
  category?: UnitCategory
  routes: string[]
  ends: boolean
  params_example: Record<string, unknown>
}

/** A unit type's category; engines that send none give `end` to types that end, else `process`. */
export function categoryOf(type: UnitTypeInfo | undefined): UnitCategory {
  return type?.category ?? (type?.ends ? 'end' : 'process')
}

/** Short text for how a workflow starts, e.g. `HTTP` or `Kafka · orders`. */
export function describeTrigger(trigger: TriggerInfo | undefined): string | null {
  if (!trigger) return null
  if (trigger.type === 'http') return 'HTTP'
  if (trigger.type === 'kafka') return trigger.topic ? `Kafka · ${trigger.topic}` : 'Kafka'
  return trigger.type
}

export interface WorkflowListResponse {
  workflows: WorkflowInfo[]
  /** Whether workflows can be created, changed and deleted (config in MongoDB). */
  editable: boolean
  source?: string
}

/** Where the engine is. In development `/api` is proxied by Vite (see vite.config.ts). */
export const ENGINE_URL: string = (import.meta.env.VITE_ENGINE_URL ?? '/api').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

const TOKEN_KEY = 'workflow-ui.adminToken'

/** The engine's ADMIN_TOKEN, kept for this browser tab only. */
export function getAdminToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setAdminToken(token: string) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token)
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // Storage blocked: the token only lasts until reload.
  }
}

async function request<T>(
  method: string,
  path: string,
  { signal, body, auth }: { signal?: AbortSignal; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' }
  if (body !== undefined) headers['content-type'] = 'application/json'
  const token = auth ? getAdminToken() : ''
  if (token) headers.authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetch(`${ENGINE_URL}${path}`, {
      method,
      signal,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(`Cannot reach the workflow engine at ${ENGINE_URL}`)
  }
  if (res.status === 204) return undefined as T
  const data: unknown = await res.json().catch(() => undefined)
  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `${res.status} ${res.statusText}`.trim()
    throw new ApiError(message, res.status)
  }
  if (data === undefined) throw new ApiError(`Invalid JSON from ${path}`, res.status)
  return data as T
}

const wf = (name: string) => `/workflows/${encodeURIComponent(name)}`

export function listWorkflows(signal?: AbortSignal): Promise<WorkflowListResponse> {
  return request<WorkflowListResponse>('GET', '/workflows', { signal })
}

export function getWorkflow(name: string, signal?: AbortSignal): Promise<WorkflowDefinition> {
  return request<WorkflowDefinition>('GET', wf(name), { signal })
}

export async function listUnitTypes(signal?: AbortSignal): Promise<UnitTypeInfo[]> {
  const body = await request<{ unit_types: UnitTypeInfo[] }>('GET', '/unit-types', { signal })
  return body.unit_types
}

export function getWorkflowConfig(name: string, signal?: AbortSignal): Promise<StoredWorkflow> {
  return request<StoredWorkflow>('GET', `${wf(name)}/config`, { signal })
}

/** Checks a workflow without saving it. Throws an ApiError (422) with the reason if invalid. */
export function checkWorkflow(
  name: string,
  config: WorkflowConfig,
  signal?: AbortSignal,
): Promise<{ valid: true; definition: WorkflowDefinition }> {
  return request('PUT', `${wf(name)}?dry_run=true`, { signal, body: { config } })
}

/** Creates (`version` undefined) or changes a workflow. 409 if it changed since `version`. */
export function saveWorkflow(name: string, config: WorkflowConfig, version?: number): Promise<SaveReport> {
  return request<SaveReport>('PUT', wf(name), { body: { config, version }, auth: true })
}

export function deleteWorkflow(name: string, version: number): Promise<void> {
  return request<void>('DELETE', `${wf(name)}?version=${version}`, { auth: true })
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${Number.isInteger(s) ? s : s.toFixed(1)} s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s % 60)
  return rest ? `${m} min ${rest} s` : `${m} min`
}
