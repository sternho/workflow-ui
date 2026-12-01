import { describe, expect, it } from 'vitest'
import { orderApproval } from '../test/fixtures'
import type { WorkflowConfig } from '../api'
import {
  addUnit,
  connect,
  definitionOf,
  disconnect,
  edgesOf,
  emptyWorkflow,
  normalize,
  removeUnits,
  renameRoute,
  renameUnit,
  tidyLayout,
  uniqueId,
  updateUnit,
  withLayout,
} from './model'

const sample: WorkflowConfig = {
  start: orderApproval.start,
  max_steps: 100,
  timeout_ms: 5000,
  units: orderApproval.units,
}

describe('editor model', () => {
  it('computes the same edges and order as the engine', () => {
    expect(edgesOf(sample)).toEqual(orderApproval.edges)
    const def = definitionOf('order_approval', sample)
    expect(def.order).toEqual(orderApproval.order)
    expect(def.unreachable).toEqual([])
  })

  it('adds units with unique ids; the first becomes the start', () => {
    let cfg = emptyWorkflow()
    const a = addUnit(cfg, 'threshold', { field: 'amount' }, { x: 1, y: 2 })
    cfg = a.config
    expect(a.id).toBe('threshold')
    expect(cfg.start).toBe('threshold')
    expect(cfg.layout).toEqual({ threshold: { x: 1, y: 2 } })
    const b = addUnit(cfg, 'threshold', {}, { x: 0, y: 0 })
    expect(b.id).toBe('threshold_2')
    expect(b.config.start).toBe('threshold')
    expect(uniqueId(b.config, 'my unit!')).toBe('my_unit_')
  })

  it('connects with a route label or as next, and disconnects', () => {
    let cfg = addUnit(emptyWorkflow(), 'validate', {}, { x: 0, y: 0 }).config
    cfg = addUnit(cfg, 'end', {}, { x: 0, y: 0 }).config
    cfg = connect(cfg, 'validate', 'end', 'ok')
    cfg = connect(cfg, 'validate', 'end', null)
    expect(cfg.units.validate).toEqual({ type: 'validate', params: {}, routes: { ok: 'end' }, next: 'end' })
    cfg = disconnect(cfg, 'validate', 'route', 'ok')
    expect(cfg.units.validate.routes).toBeUndefined()
    cfg = disconnect(cfg, 'validate', 'next')
    expect(cfg.units.validate).toEqual({ type: 'validate', params: {} })
  })

  it('makes an added start unit the start', () => {
    let cfg = addUnit(emptyWorkflow(), 'threshold', {}, { x: 0, y: 0 }).config
    expect(cfg.start).toBe('threshold')
    cfg = addUnit(cfg, 'http_trigger', {}, { x: 0, y: 0 }, true).config
    expect(cfg.start).toBe('http_trigger')
    cfg = addUnit(cfg, 'respond', {}, { x: 0, y: 0 }).config
    expect(cfg.start).toBe('http_trigger')
  })

  it('removes units together with the moves into them, and moves the start', () => {
    const cfg = removeUnits({ ...sample, layout: { approve: { x: 0, y: 0 } } }, ['approve', 'validate'])
    expect(cfg.units.approve).toBeUndefined()
    expect(cfg.units.check_amount.routes).toEqual({ high: 'manual_review' })
    expect(cfg.start).toBe('check_amount')
    expect(cfg.layout).toEqual({})
  })

  it('renames a unit everywhere and refuses bad or taken names', () => {
    const cfg = renameUnit({ ...sample, layout: { respond: { x: 5, y: 6 } } }, 'respond', 'reply')
    expect(cfg.units.reply).toBeDefined()
    expect(cfg.units.respond).toBeUndefined()
    expect(cfg.units.approve.next).toBe('reply')
    expect(cfg.layout).toEqual({ reply: { x: 5, y: 6 } })
    expect(Object.keys(cfg.units)).toEqual(Object.keys(sample.units).map((k) => (k === 'respond' ? 'reply' : k)))
    expect(renameUnit(sample, 'validate', 'start_here').start).toBe('start_here')
    expect(() => renameUnit(sample, 'approve', 'reject')).toThrow('already exists')
    expect(() => renameUnit(sample, 'approve', 'has space')).toThrow('letters, digits')
  })

  it('renames route labels in place', () => {
    const cfg = renameRoute(sample, 'check_amount', 'high', 'big')
    expect(Object.entries(cfg.units.check_amount.routes!)).toEqual([
      ['big', 'manual_review'],
      ['low', 'approve'],
    ])
    expect(() => renameRoute(sample, 'check_amount', 'high', 'low')).toThrow('already exists')
    expect(() => renameRoute(sample, 'check_amount', 'high', ' ')).toThrow('needs a label')
  })

  it('fills in missing positions and keeps saved ones', () => {
    const cfg = withLayout({ ...sample, layout: { validate: { x: 999, y: 999 } } })
    expect(cfg.layout!.validate).toEqual({ x: 999, y: 999 })
    expect(Object.keys(cfg.layout!).sort()).toEqual(Object.keys(sample.units).sort())
    const tidy = tidyLayout(cfg)
    expect(tidy.layout!.validate.y).toBeLessThan(tidy.layout!.respond.y)
    expect(tidy.layout!.validate).not.toEqual({ x: 999, y: 999 })
  })

  it('normalizes empty routes away', () => {
    const cfg = updateUnit(sample, 'approve', { routes: {}, next: undefined })
    expect(normalize(cfg).units.approve).toEqual({ type: 'set_values', params: { values: { status: 'approved' } } })
  })
})
