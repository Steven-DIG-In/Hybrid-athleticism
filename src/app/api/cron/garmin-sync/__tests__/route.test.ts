import { describe, it, expect, vi, beforeEach } from 'vitest'

const pullNow = vi.fn()

vi.mock('@/lib/garmin/pull', () => ({ pullNow: (...a: unknown[]) => pullNow(...a) }))
vi.mock('@/lib/supabase/admin', () => ({ createClient: () => ({}) }))

import { GET } from '../route'

function req(secret = 'right') {
  return new Request('http://x/api/cron/garmin-sync', {
    headers: { authorization: `Bearer ${secret}` },
  }) as never
}

beforeEach(() => {
  pullNow.mockReset()
  vi.stubEnv('CRON_SECRET', 'right')
  vi.stubEnv('GARMIN_PERSONAL_API_KEY', 'k')
  vi.stubEnv('GARMIN_USER_ID', 'u1')
})

describe('garmin-sync cron', () => {
  it('rejects a wrong secret', async () => {
    const res = await GET(req('wrong'))
    expect(res.status).toBe(401)
    expect(pullNow).not.toHaveBeenCalled()
  })

  it('skips when the key or user is not configured', async () => {
    vi.stubEnv('GARMIN_PERSONAL_API_KEY', '')
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ skipped: 'not configured' })
    expect(pullNow).not.toHaveBeenCalled()
  })

  it('reports a failed pull with 200, as the vercel runner', async () => {
    pullNow.mockResolvedValue({ status: 'failed', failedStep: 'token', httpStatus: 500, daysWritten: 0, activitiesWritten: 0, matched: 0 })
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'failed', failedStep: 'token' })
    expect(pullNow).toHaveBeenCalledWith(expect.objectContaining({ runner: 'vercel', userId: 'u1', key: 'k', fetchFn: fetch }))
  })

  it.each([undefined, ''])('rejects every request when CRON_SECRET is %j', async (secret) => {
    vi.stubEnv('CRON_SECRET', secret as string)
    expect((await GET(req('undefined'))).status).toBe(401)
    expect((await GET(req(''))).status).toBe(401)
    expect(pullNow).not.toHaveBeenCalled()
  })
})
