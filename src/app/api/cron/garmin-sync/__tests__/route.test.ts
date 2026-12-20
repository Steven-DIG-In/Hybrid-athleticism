import { describe, it, expect, vi, beforeEach } from 'vitest'

const runPull = vi.fn()
const maybeSingle = vi.fn()

vi.mock('@/lib/garmin/pull', async () => {
  const actual = await vi.importActual<typeof import('@/lib/garmin/pull')>('@/lib/garmin/pull')
  return { ...actual, runPull: (...a: unknown[]) => runPull(...a) }
})
vi.mock('@/lib/supabase/admin', () => {
  const chain: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit']) chain[m] = () => chain
  chain.maybeSingle = () => maybeSingle()
  return { createClient: () => ({ from: () => chain }) }
})

import { GET } from '../route'

function req(secret = 'right') {
  return new Request('http://x/api/cron/garmin-sync', {
    headers: { authorization: `Bearer ${secret}` },
  }) as never
}

beforeEach(() => {
  runPull.mockReset()
  maybeSingle.mockReset()
  maybeSingle.mockResolvedValue({ data: null, error: null })
  vi.stubEnv('CRON_SECRET', 'right')
  vi.stubEnv('GARMIN_PERSONAL_API_KEY', 'k')
  vi.stubEnv('GARMIN_USER_ID', 'u1')
})

describe('garmin-sync cron', () => {
  it('rejects a wrong secret', async () => {
    const res = await GET(req('wrong'))
    expect(res.status).toBe(401)
    expect(runPull).not.toHaveBeenCalled()
  })

  it('skips when the key or user is not configured', async () => {
    vi.stubEnv('GARMIN_PERSONAL_API_KEY', '')
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skipped: 'not configured' })
    expect(runPull).not.toHaveBeenCalled()
  })

  it('reports a failed pull with 200, as the vercel runner, 30 days when there is no ok run', async () => {
    runPull.mockResolvedValue({ status: 'failed', failedStep: 'token', httpStatus: 500, daysWritten: 0, activitiesWritten: 0, matched: 0 })
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'failed', failedStep: 'token' })
    expect(runPull).toHaveBeenCalledWith(expect.objectContaining({ runner: 'vercel', userId: 'u1', key: 'k', days: 30 }))
  })

  it('pulls 7 days after a recent ok run', async () => {
    maybeSingle.mockResolvedValue({ data: { finished_at: new Date(Date.now() - 3600_000).toISOString() }, error: null })
    runPull.mockResolvedValue({ status: 'ok', daysWritten: 7, activitiesWritten: 1, matched: 0 })
    const res = await GET(req())
    expect(await res.json()).toEqual({ status: 'ok' })
    expect(runPull).toHaveBeenCalledWith(expect.objectContaining({ days: 7 }))
  })
})
