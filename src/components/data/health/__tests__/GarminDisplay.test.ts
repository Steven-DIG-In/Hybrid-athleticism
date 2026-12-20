import { describe, expect, it } from 'vitest'
import { lastPullLine, pullLines } from '../GarminDisplay'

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

describe('pullLines', () => {
  const failed = { ...run, finished_at: '2026-12-20T11:00:00', status: 'failed', failed_step: 'hrv', runner: 'vercel' }
  it('last pull comes from the ok run; a newer failure adds a second line', () => {
    expect(pullLines(run, failed)).toEqual([
      'Last pull: Sun 20 Dec, 09:31, ok, from your Mac',
      'Last failed pull: Sun 20 Dec, 11:00, failed at hrv, from Vercel',
    ])
  })
  it('one line when the newest run is the ok one', () => {
    expect(pullLines(run, run)).toEqual(['Last pull: Sun 20 Dec, 09:31, ok, from your Mac'])
  })
  it('only the failure line when nothing has ever worked', () => {
    expect(pullLines(null, failed)).toEqual(['Last failed pull: Sun 20 Dec, 11:00, failed at hrv, from Vercel'])
  })
  it('a run still going is not shown as a failure', () => {
    expect(pullLines(run, { ...run, finished_at: null, status: null })).toHaveLength(1)
  })
})
