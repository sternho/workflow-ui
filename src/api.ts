// Client for the workflow-engine HTTP API. Types mirror the engine's OpenAPI
// document (GET /api-docs/openapi.json).

export interface WorkflowInfo {
  name: string
  start: string
  timeout_ms: number
  units: string[]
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

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${ENGINE_URL}${path}`, { signal, headers: { accept: 'application/json' } })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(`Cannot reach the workflow engine at ${ENGINE_URL}`)
  }
  const body: unknown = await res.json().catch(() => undefined)
  if (!res.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : `${res.status} ${res.statusText}`.trim()
    throw new ApiError(message, res.status)
  }
  if (body === undefined) throw new ApiError(`Invalid JSON from ${path}`, res.status)
  return body as T
}

export async function listWorkflows(signal?: AbortSignal): Promise<WorkflowInfo[]> {
  const body = await getJson<{ workflows: WorkflowInfo[] }>('/workflows', signal)
  return body.workflows
}

export function getWorkflow(name: string, signal?: AbortSignal): Promise<WorkflowDefinition> {
  return getJson<WorkflowDefinition>(`/workflows/${encodeURIComponent(name)}`, signal)
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  const s = ms / 1000
  if (s < 60) return `${Number.isInteger(s) ? s : s.toFixed(1)} s`
  const m = Math.floor(s / 60)
  const rest = Math.round(s % 60)
  return rest ? `${m} min ${rest} s` : `${m} min`
}
