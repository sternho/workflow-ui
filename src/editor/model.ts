// Pure edits of a workflow config, for the editor. Every function returns a
// new config and leaves its input untouched.

import type { Position, UnitConfig, WorkflowConfig, WorkflowDefinition, WorkflowEdge, EdgeKind } from '../api'
import { layoutWorkflow } from '../layout'

export const ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/

export function emptyWorkflow(): WorkflowConfig {
  return { start: '', units: {}, layout: {} }
}

/** The edges the engine would report for this config. */
export function edgesOf(cfg: WorkflowConfig): WorkflowEdge[] {
  const edges: WorkflowEdge[] = []
  for (const [from, unit] of Object.entries(cfg.units)) {
    for (const [label, to] of Object.entries(unit.routes ?? {})) edges.push({ from, to, via: 'route', label })
    if (unit.next) edges.push({ from, to: unit.next, via: 'next' })
  }
  return edges
}

/** A definition like `GET /workflows/{name}` returns, computed locally for drawing. */
export function definitionOf(name: string, cfg: WorkflowConfig, timeoutMs = 0): WorkflowDefinition {
  const edges = edgesOf(cfg)
  const order: string[] = cfg.start in cfg.units ? [cfg.start] : []
  for (let i = 0; i < order.length; i++) {
    for (const e of edges) if (e.from === order[i] && e.to in cfg.units && !order.includes(e.to)) order.push(e.to)
  }
  const unreachable = Object.keys(cfg.units).filter((id) => !order.includes(id))
  return {
    name,
    start: cfg.start,
    max_steps: cfg.max_steps ?? 100,
    timeout_ms: cfg.timeout_ms ?? timeoutMs,
    order: [...order, ...unreachable],
    unreachable: cfg.start in cfg.units ? unreachable : [],
    units: cfg.units,
    edges,
    layout: cfg.layout,
  }
}

export function uniqueId(cfg: WorkflowConfig, base: string): string {
  const clean = base.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 60) || 'unit'
  if (!(clean in cfg.units)) return clean
  for (let n = 2; ; n++) if (!(`${clean}_${n}` in cfg.units)) return `${clean}_${n}`
}

/**
 * Adds a unit. A start unit (`isStart`) becomes the workflow's start;
 * otherwise the first unit added does, until a start unit is added.
 */
export function addUnit(
  cfg: WorkflowConfig,
  type: string,
  params: Record<string, unknown>,
  position: Position,
  isStart = false,
): { config: WorkflowConfig; id: string } {
  const id = uniqueId(cfg, type)
  return {
    id,
    config: {
      ...cfg,
      start: isStart ? id : cfg.start || id,
      units: { ...cfg.units, [id]: { type, params: structuredClone(params) } },
      layout: { ...cfg.layout, [id]: position },
    },
  }
}

/** Removes units and every route or `next` that leads to them. */
export function removeUnits(cfg: WorkflowConfig, ids: string[]): WorkflowConfig {
  const gone = new Set(ids)
  const units: Record<string, UnitConfig> = {}
  for (const [id, unit] of Object.entries(cfg.units)) {
    if (gone.has(id)) continue
    const routes = Object.fromEntries(Object.entries(unit.routes ?? {}).filter(([, to]) => !gone.has(to)))
    units[id] = withRoutes({ ...unit, next: unit.next && gone.has(unit.next) ? undefined : unit.next }, routes)
  }
  const layout = Object.fromEntries(Object.entries(cfg.layout ?? {}).filter(([id]) => !gone.has(id)))
  const start = gone.has(cfg.start) ? (Object.keys(units)[0] ?? '') : cfg.start
  return { ...cfg, start, units, layout }
}

/** Renames a unit and every reference to it. Throws with a message the user can read. */
export function renameUnit(cfg: WorkflowConfig, from: string, to: string): WorkflowConfig {
  if (from === to) return cfg
  if (!ID_PATTERN.test(to)) throw new Error('Use 1-64 letters, digits, _ - or .')
  if (to in cfg.units) throw new Error(`A unit named ${to} already exists`)
  const rename = (id: string) => (id === from ? to : id)
  const units: Record<string, UnitConfig> = {}
  for (const [id, unit] of Object.entries(cfg.units)) {
    const routes = Object.fromEntries(Object.entries(unit.routes ?? {}).map(([l, t]) => [l, rename(t)]))
    units[rename(id)] = withRoutes({ ...unit, next: unit.next && rename(unit.next) }, routes)
  }
  const layout = Object.fromEntries(Object.entries(cfg.layout ?? {}).map(([id, p]) => [rename(id), p]))
  return { ...cfg, start: rename(cfg.start), units, layout }
}

export function updateUnit(cfg: WorkflowConfig, id: string, patch: Partial<UnitConfig>): WorkflowConfig {
  const merged = { ...cfg.units[id], ...patch }
  return { ...cfg, units: { ...cfg.units, [id]: withRoutes(merged, merged.routes ?? {}) } }
}

/**
 * Adds a move from `from` to `to`: a route with `label`, or the default
 * `next` when `label` is null. Replaces an existing route with that label.
 */
export function connect(cfg: WorkflowConfig, from: string, to: string, label: string | null): WorkflowConfig {
  const unit = cfg.units[from]
  if (label === null) return updateUnit(cfg, from, { next: to })
  return updateUnit(cfg, from, { routes: { ...unit.routes, [label]: to } })
}

export function disconnect(cfg: WorkflowConfig, from: string, via: EdgeKind, label?: string): WorkflowConfig {
  const unit = cfg.units[from]
  if (!unit) return cfg
  if (via === 'next') return updateUnit(cfg, from, { next: undefined })
  const routes = { ...unit.routes }
  delete routes[label ?? '']
  return updateUnit(cfg, from, { routes })
}

/** Renames a route label of one unit, keeping its place in the order. */
export function renameRoute(cfg: WorkflowConfig, unitId: string, from: string, to: string): WorkflowConfig {
  if (from === to) return cfg
  const routes = cfg.units[unitId].routes ?? {}
  if (!to.trim()) throw new Error('A route needs a label')
  if (to in routes) throw new Error(`Route ${to} already exists`)
  const renamed = Object.fromEntries(Object.entries(routes).map(([l, t]) => [l === from ? to : l, t]))
  return updateUnit(cfg, unitId, { routes: renamed })
}

export function setStart(cfg: WorkflowConfig, id: string): WorkflowConfig {
  return { ...cfg, start: id }
}

export function moveUnit(cfg: WorkflowConfig, id: string, position: Position): WorkflowConfig {
  return { ...cfg, layout: { ...cfg.layout, [id]: { x: Math.round(position.x), y: Math.round(position.y) } } }
}

/** Gives every unit a position: saved ones are kept, missing ones laid out automatically. */
export function withLayout(cfg: WorkflowConfig, name = 'draft'): WorkflowConfig {
  const missing = Object.keys(cfg.units).filter((id) => !cfg.layout?.[id])
  if (missing.length === 0) return cfg.layout ? cfg : { ...cfg, layout: {} }
  const { nodes } = layoutWorkflow(definitionOf(name, { ...cfg, layout: undefined }))
  const auto = Object.fromEntries(nodes.map((n) => [n.id, n.position]))
  const layout = { ...cfg.layout }
  for (const id of missing) layout[id] = auto[id]
  return { ...cfg, layout }
}

/** Lays out every unit automatically, top to bottom. */
export function tidyLayout(cfg: WorkflowConfig): WorkflowConfig {
  return withLayout({ ...cfg, layout: {} })
}

/** Drops empty `routes`, `next` and `layout` so saved configs stay tidy. */
export function normalize(cfg: WorkflowConfig): WorkflowConfig {
  const units = Object.fromEntries(
    Object.entries(cfg.units).map(([id, u]) => [id, withRoutes({ ...u }, u.routes ?? {})]),
  )
  const out: WorkflowConfig = { ...cfg, units }
  if (out.max_steps === undefined) delete out.max_steps
  if (out.timeout_ms === undefined) delete out.timeout_ms
  return out
}

function withRoutes(unit: UnitConfig, routes: Record<string, string>): UnitConfig {
  const out: UnitConfig = { type: unit.type, params: unit.params ?? {} }
  if (Object.keys(routes).length > 0) out.routes = routes
  if (unit.next) out.next = unit.next
  return out
}
