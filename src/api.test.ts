import { describe, expect, it } from 'vitest'
import { formatDuration } from './api'

describe('formatDuration', () => {
  it.each([
    [250, '250 ms'],
    [1000, '1 s'],
    [1500, '1.5 s'],
    [30000, '30 s'],
    [60000, '1 min'],
    [90000, '1 min 30 s'],
  ])('%i ms -> %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text)
  })
})
