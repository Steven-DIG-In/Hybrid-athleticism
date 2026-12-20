// src/lib/reports/__tests__/doctor-report-builder.test.ts
import { describe, it, expect } from 'vitest'
import { presentSeries, resolveWindow } from '../doctor-report-builder'

describe('resolveWindow', () => {
  it('6mo default', () => {
    const w = resolveWindow({ preset: '6mo', now: new Date('2026-04-20') })
    expect(w.start).toBe('2025-10-20')
    expect(w.end).toBe('2026-04-20')
    expect(w.preset).toBe('6mo')
  })
  it('3mo', () => {
    const w = resolveWindow({ preset: '3mo', now: new Date('2026-04-20') })
    expect(w.start).toBe('2026-01-20')
  })
  it('12mo', () => {
    const w = resolveWindow({ preset: '12mo', now: new Date('2026-04-20') })
    expect(w.start).toBe('2025-04-20')
  })
  it('custom uses provided range', () => {
    const w = resolveWindow({ preset: 'custom', start: '2025-12-01', end: '2026-03-31' })
    expect(w.start).toBe('2025-12-01')
    expect(w.end).toBe('2026-03-31')
  })
})

describe('presentSeries', () => {
  const rows = [
    { date: '2026-12-18', sleep: 420 },
    { date: '2026-12-19', sleep: null },
    { date: '2026-12-20', sleep: 0 },
  ]
  it('skips a null night instead of writing 0', () => {
    expect(presentSeries(rows, r => r.sleep)).toEqual([
      { date: '2026-12-18', value: 420 },
      { date: '2026-12-20', value: 0 },
    ])
  })
  it('keeps order and is empty when nothing was read', () => {
    expect(presentSeries(rows.slice(1, 2), r => r.sleep)).toEqual([])
  })
})
