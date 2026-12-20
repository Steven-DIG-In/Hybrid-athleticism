import { describe, expect, it } from 'vitest'
import { fetchWindow, getToken, GarminHttpError, GarminNetworkError } from '../client'
import { GarminShapeError } from '../map'

const reply = (status: number, body: string) => new Response(body, { status })

describe('getToken', () => {
  const tokenFetch = (status: number, body: string) => (async () => reply(status, body)) as unknown as typeof fetch

  it('reads a plain-text token', async () => {
    expect(await getToken('k', tokenFetch(200, '  abc.def \n'))).toBe('abc.def')
  })
  it('strips quotes', async () => {
    expect(await getToken('k', tokenFetch(200, '"abc.def"'))).toBe('abc.def')
  })
  it('reads access_token from JSON', async () => {
    expect(await getToken('k', tokenFetch(200, '{"access_token":"abc.def"}'))).toBe('abc.def')
  })
  it('sends the key as ApiKey and POSTs', async () => {
    let seen: RequestInit | undefined
    await getToken('secret', (async (_u: unknown, init?: RequestInit) => {
      seen = init
      return reply(200, 't')
    }) as unknown as typeof fetch)
    expect(seen?.method).toBe('POST')
    expect((seen?.headers as Record<string, string>).Authorization).toBe('ApiKey secret')
  })
  it('treats a 200 with an empty body as a refusal, not an empty token', async () => {
    await expect(getToken('k', tokenFetch(200, '  \n'))).rejects.toMatchObject({ name: 'GarminHttpError', step: 'token', status: 200 })
  })
  it('gives every request a timeout signal and counts a failed fetch as network', async () => {
    let signal: AbortSignal | null | undefined
    await getToken('k', (async (_u: unknown, init?: RequestInit) => {
      signal = init?.signal
      return reply(200, 't')
    }) as unknown as typeof fetch)
    expect(signal).toBeInstanceOf(AbortSignal)
    const dropped = (async () => { throw new TypeError('fetch failed') }) as unknown as typeof fetch
    const err = await getToken('k', dropped).catch((e) => e)
    expect(err).toBeInstanceOf(GarminNetworkError)
    expect(err).toMatchObject({ step: 'token' })
    expect(err.message).not.toContain('fetch failed')
  })
  it('throws GarminHttpError("token", status) on a refusal', async () => {
    await expect(getToken('k', tokenFetch(500, 'no'))).rejects.toMatchObject({
      name: 'GarminHttpError',
      step: 'token',
      status: 500,
    })
  })
})

function router(opts: { activityPages?: unknown[][]; failOn?: [string, number] } = {}) {
  const urls: string[] = []
  const pages = [...(opts.activityPages ?? [[]])]
  const fn = (async (url: string) => {
    urls.push(url)
    if (opts.failOn && url.includes(opts.failOn[0])) return reply(opts.failOn[1], '')
    if (url.includes('dailysummaries')) return reply(200, JSON.stringify({ data: [{ calendarDate: url.match(/startDate=([\d-]+)/)![1] }] }))
    if (url.includes('dailySleepSummariesByDate')) return reply(200, JSON.stringify([{ calendarDate: 's' }]))
    if (url.includes('/hrv/')) return reply(200, JSON.stringify({ hrvSummaries: [{ calendarDate: 'h' }] }))
    if (url.includes('/stress/')) return reply(200, JSON.stringify([{ calendarDate: 'x' }]))
    if (url.includes('activities/search')) return reply(200, JSON.stringify(pages.shift() ?? []))
    return reply(404, '')
  }) as unknown as typeof fetch
  return { fn, urls }
}

describe('fetchWindow', () => {
  it('takes a 204 (no readings for that range) as an empty answer, not a failure', async () => {
    const noContent = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch
    const out = await fetchWindow('t', '2026-12-01', '2026-12-10', noContent)
    expect(out.endpoints).toEqual({ summaries: { data: [] }, sleep: [], hrv: { hrvSummaries: [] }, stress: [] })
    expect(out.activities).toEqual([])
  })
  it('cuts a 10-day window into two ranges per daily endpoint and concatenates them', async () => {
    const { fn, urls } = router()
    const { endpoints } = await fetchWindow('t', '2026-12-01', '2026-12-10', fn)
    expect(urls.filter((u) => u.includes('dailysummaries'))).toHaveLength(2)
    expect(urls.some((u) => u.includes('startDate=2026-12-01&endDate=2026-12-07'))).toBe(true)
    expect(urls.some((u) => u.includes('startDate=2026-12-08&endDate=2026-12-10'))).toBe(true)
    expect(urls.some((u) => u.includes('/hrv/daily/2026-12-08/2026-12-10'))).toBe(true)
    expect((endpoints.summaries as { data: unknown[] }).data).toHaveLength(2)
    expect(endpoints.sleep).toHaveLength(2)
    expect((endpoints.hrv as { hrvSummaries: unknown[] }).hrvSummaries).toHaveLength(2)
    expect(endpoints.stress).toHaveLength(2)
  })

  it('uses one range for a 7-day window', async () => {
    const { fn, urls } = router()
    await fetchWindow('t', '2026-12-01', '2026-12-07', fn)
    expect(urls.filter((u) => u.includes('dailysummaries'))).toHaveLength(1)
  })

  it('pages activities while a page is full', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ activityId: i }))
    const { fn, urls } = router({ activityPages: [full, [{ activityId: 100 }]] })
    const { activities } = await fetchWindow('t', '2026-12-01', '2026-12-07', fn)
    const searches = urls.filter((u) => u.includes('activities/search'))
    expect(searches).toHaveLength(2)
    expect(searches[0]).toContain('start=0&limit=100')
    expect(searches[1]).toContain('start=100&limit=100')
    expect(activities).toHaveLength(101)
  })

  it('sends the bearer token', async () => {
    let auth = ''
    const { fn } = router()
    const spy = ((u: string, init?: RequestInit) => {
      auth = (init?.headers as Record<string, string>).Authorization
      return (fn as unknown as (u: string) => Promise<Response>)(u)
    }) as unknown as typeof fetch
    await fetchWindow('tok', '2026-12-01', '2026-12-01', spy)
    expect(auth).toBe('Bearer tok')
  })

  it.each([
    ['dailysummaries', 'summaries'],
    ['dailySleepSummariesByDate', 'sleep'],
    ['/hrv/', 'hrv'],
    ['/stress/', 'stress'],
    ['activities/search', 'activities'],
  ])('names the failing endpoint: %s', async (fragment, step) => {
    const { fn } = router({ failOn: [fragment, 503] })
    const err = await fetchWindow('t', '2026-12-01', '2026-12-01', fn).catch((e) => e)
    expect(err).toBeInstanceOf(GarminHttpError)
    expect(err).toMatchObject({ step, status: 503 })
  })

  it('sends a timeout signal on data requests and names a network failure by step', async () => {
    const signals: unknown[] = []
    const spy = (async (_u: string, init?: RequestInit) => {
      signals.push(init?.signal)
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const err = await fetchWindow('t', '2026-12-01', '2026-12-01', spy).catch((e) => e)
    expect(err).toBeInstanceOf(GarminNetworkError)
    expect(err).toMatchObject({ step: 'summaries' })
    expect(signals[0]).toBeInstanceOf(AbortSignal)
  })

  it('a 200 whose body is not JSON is a shape error naming the step', async () => {
    const fn = (async () => reply(200, '<html>maintenance</html>')) as unknown as typeof fetch
    const err = await fetchWindow('t', '2026-12-01', '2026-12-01', fn).catch((e) => e)
    expect(err).toBeInstanceOf(GarminShapeError)
    expect(err).toMatchObject({ endpoint: 'summaries' })
  })

  it('an activities page that is not a list fails the run', async () => {
    const { fn } = router({ activityPages: [{ nope: 1 } as unknown as unknown[]] })
    const err = await fetchWindow('t', '2026-12-01', '2026-12-01', fn).catch((e) => e)
    expect(err).toMatchObject({ name: 'GarminShapeError', endpoint: 'activities' })
  })
})
