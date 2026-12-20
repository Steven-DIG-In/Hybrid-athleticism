import { addDays, utcDay } from '@/lib/train/dates'
import { GarminShapeError } from './map'
import type { Endpoints } from './types'

const BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_URL = `${BASE}/personalapitoken-service/personal-api/personal-api-key/token`
const RANGE_DAYS = 7
const PAGE = 100
const TIMEOUT_MS = 30_000

/** `step` names the endpoint, never carries a key, token or value. */
export class GarminHttpError extends Error {
  constructor(
    public readonly step: string,
    public readonly status: number,
  ) {
    super(`Garmin ${step} answered ${status}`)
    this.name = 'GarminHttpError'
  }
}

/** The request never got an answer: offline, DNS, or the 30 s timeout. Carries no cause, which could echo a URL. */
export class GarminNetworkError extends Error {
  constructor(public readonly step: string) {
    super(`Garmin ${step} could not be reached`)
    this.name = 'GarminNetworkError'
  }
}

async function send(step: string, fetchFn: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw new GarminNetworkError(step)
  }
}

export async function getToken(key: string, fetchFn: typeof fetch): Promise<string> {
  const res = await send('token', fetchFn, TOKEN_URL, { method: 'POST', headers: { Authorization: `ApiKey ${key}` } })
  if (res.status !== 200) throw new GarminHttpError('token', res.status)
  const text = (await res.text()).trim()
  // A 200 with nothing in it is no token; do not hand an empty bearer on.
  if (text === '') throw new GarminHttpError('token', 200)
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'string') return parsed
    const token = (parsed as { access_token?: unknown } | null)?.access_token
    if (typeof token === 'string') return token
  } catch {
    // Not JSON: the plain-text form.
  }
  return text.replace(/^"|"$/g, '')
}

/** Inclusive date ranges of at most RANGE_DAYS days covering start..end. */
function ranges(start: string, end: string): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = []
  for (let from = start; utcDay(from) <= utcDay(end); from = addDays(from, RANGE_DAYS)) {
    const to = addDays(from, RANGE_DAYS - 1)
    out.push({ start: from, end: utcDay(to) < utcDay(end) ? to : end })
  }
  return out
}

export async function fetchWindow(
  token: string,
  start: string,
  end: string,
  fetchFn: typeof fetch,
): Promise<{ endpoints: Endpoints; activities: unknown[] }> {
  // Garmin answers 204 when a range holds no readings (seen live for HRV): that is an empty answer, not a failure.
  const get = async (step: string, path: string, empty: unknown): Promise<unknown> => {
    const res = await send(step, fetchFn, `${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } })
    if (res.status === 204) return empty
    if (res.status !== 200) throw new GarminHttpError(step, res.status)
    try {
      return await res.json()
    } catch {
      throw new GarminShapeError(step)
    }
  }

  const parts: Record<keyof Endpoints, unknown[]> = { summaries: [], sleep: [], hrv: [], stress: [] }
  for (const r of ranges(start, end)) {
    const q = `startDate=${r.start}&endDate=${r.end}`
    parts.summaries.push(await get('summaries', `/usersummary-service/v2/dailysummaries?${q}`, { data: [] }))
    parts.sleep.push(await get('sleep', `/sleep-service/sleep/dailySleepSummariesByDate?${q}`, []))
    parts.hrv.push(await get('hrv', `/hrv-service/hrv/daily/${r.start}/${r.end}`, { hrvSummaries: [] }))
    parts.stress.push(await get('stress', `/usersummary-service/stats/stress/daily/${r.start}/${r.end}`, []))
  }

  const activities: unknown[] = []
  for (let offset = 0; ; offset += PAGE) {
    const page = await get(
      'activities',
      `/activitylist-service/activities/search/activities?start=${offset}&limit=${PAGE}&startDate=${start}&endDate=${end}`,
      [],
    )
    // A page that is not a list fails the whole run; only a single bad activity is skipped later.
    if (!Array.isArray(page)) throw new GarminShapeError('activities')
    activities.push(...page)
    if (page.length < PAGE) break
  }

  return { endpoints: join(parts), activities }
}

/** Joins per-range bodies into the shape the mapper expects; a malformed body is passed through so the mapper names it. */
function join(parts: Record<keyof Endpoints, unknown[]>): Endpoints {
  const pick = (key: string) => (body: unknown): unknown[] | null => {
    const list = key === '' ? body : (body as Record<string, unknown> | null)?.[key]
    return Array.isArray(list) ? list : null
  }
  const concat = (bodies: unknown[], key: string, wrap: (all: unknown[]) => unknown): unknown => {
    const lists = bodies.map(pick(key))
    const bad = bodies.find((_, i) => lists[i] === null)
    return lists.every((l) => l !== null) ? wrap(lists.flat() as unknown[]) : bad
  }
  return {
    summaries: concat(parts.summaries, 'data', (data) => ({ data })),
    sleep: concat(parts.sleep, '', (all) => all),
    hrv: concat(parts.hrv, 'hrvSummaries', (hrvSummaries) => ({ hrvSummaries })),
    stress: concat(parts.stress, '', (all) => all),
  }
}
