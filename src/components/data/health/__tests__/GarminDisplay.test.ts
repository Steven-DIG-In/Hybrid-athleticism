import { describe, expect, it } from 'vitest'
import { lastPullLine } from '../GarminDisplay'

const run = { finished_at: '2026-12-20T09:31:00', status: 'ok', runner: 'mac', failed_step: null }

describe('lastPullLine', () => {
  it('says ok and your Mac', () => {
    expect(lastPullLine(run)).toBe('Last pull: Sun 20 Dec, 09:31, ok, from your Mac')
  })
  it('names the step that failed', () => {
    expect(lastPullLine({ ...run, status: 'failed', failed_step: 'sleep', runner: 'vercel' }))
      .toBe('Last pull: Sun 20 Dec, 09:31, failed at sleep, from Vercel')
  })
  it('says rate limited', () => {
    expect(lastPullLine({ ...run, status: 'rate_limited' })).toContain(', rate limited, ')
  })
})
