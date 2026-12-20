import { describe, it, expect, vi } from 'vitest'

let rows: Record<string, unknown>[] = []
vi.mock('@/lib/supabase/server', () => {
  type Chain = Record<string, unknown>
  const chain: Chain = {
    select: () => chain, eq: () => chain, gte: () => chain, order: () => chain,
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(res, rej),
  }
  return { createClient: async () => ({ from: () => chain }) }
})

import { garminSevenDayTrends } from '../garmin-trends'

const days = (hrv: (number | null)[]) =>
  hrv.map((v, i) => ({ date: `2026-12-${10 + i}`, sleep_total_min: null, hrv_overnight_avg: v, resting_hr: null }))

describe('garminSevenDayTrends', () => {
  it('skips nights without a reading instead of counting them as 0', async () => {
    rows = days([60, 62, null, null, null, 64, 66])
    expect((await garminSevenDayTrends('u')).hrv_trend).toBe('up')
  })

  it('stays flat when fewer than 4 readings exist', async () => {
    rows = days([60, null, null, null, 64, null, 66])
    expect((await garminSevenDayTrends('u')).hrv_trend).toBe('flat')
  })

  it('reports the last synced date', async () => {
    rows = days([60, 61, 62, 63])
    expect((await garminSevenDayTrends('u')).last_synced).toBe('2026-12-13')
  })
})
