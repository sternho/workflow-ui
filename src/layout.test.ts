import { describe, expect, it } from 'vitest'
import { layoutWorkflow, NODE_HEIGHT } from './layout'
import { orderApproval } from './test/fixtures'

describe('layoutWorkflow', () => {
  const { nodes, edges } = layoutWorkflow(orderApproval)
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))

  it('makes one node per unit, with its type and flags', () => {
    expect(nodes.map((n) => n.id).sort()).toEqual(Object.keys(orderApproval.units).sort())
    expect(byId.validate.data).toMatchObject({ type: 'require_fields', isStart: true, isTerminal: false })
    expect(byId.reject.data).toMatchObject({ isStart: false, isTerminal: true })
    expect(byId.respond.data.isTerminal).toBe(true)
  })

  it('places units top to bottom in flow order', () => {
    const y = (id: string) => byId[id].position.y
    expect(y('validate')).toBeLessThan(y('check_amount'))
    expect(y('check_amount')).toBeLessThan(y('approve'))
    expect(y('approve')).toBeLessThan(y('respond'))
    // Units on the same rank do not overlap.
    const sameRank = nodes.filter((n) => n.position.y === y('approve'))
    const xs = sameRank.map((n) => n.position.x).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(220)
    expect(NODE_HEIGHT).toBeGreaterThan(0)
  })

  it('labels route edges and marks next edges', () => {
    expect(edges).toHaveLength(orderApproval.edges.length)
    const high = edges.find((e) => e.source === 'check_amount' && e.target === 'manual_review')!
    expect(high.label).toBe('high')
    expect(high.className).toContain('flow-edge--route')
    const next = edges.find((e) => e.source === 'approve')!
    expect(next.label).toBe('next')
    expect(next.className).toContain('flow-edge--next')
    expect(new Set(edges.map((e) => e.id)).size).toBe(edges.length)
  })

  it('keeps parallel edges between the same units apart and handles loops', () => {
    const { edges, nodes } = layoutWorkflow({
      name: 'w',
      start: 'a',
      max_steps: 10,
      timeout_ms: 1000,
      order: ['a', 'b', 'orphan'],
      unreachable: ['orphan'],
      units: {
        a: { type: 'pick', params: {}, routes: { yes: 'b', also: 'b' } },
        b: { type: 'noop', params: {}, next: 'a' },
        orphan: { type: 'noop', params: {} },
      },
      edges: [
        { from: 'a', to: 'b', via: 'route', label: 'yes' },
        { from: 'a', to: 'b', via: 'route', label: 'also' },
        { from: 'b', to: 'a', via: 'next' },
      ],
    })
    expect(edges.map((e) => e.id)).toEqual(['a->b:route:yes', 'a->b:route:also', 'b->a:next'])
    expect(nodes.find((n) => n.id === 'orphan')!.data.unreachable).toBe(true)
  })
})
