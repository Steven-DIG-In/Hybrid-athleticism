import type { Endpoints } from './types'

const BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_URL = `${BASE}/personalapitoken-service/personal-api/personal-api-key/token`
const RANGE_DAYS = 7
const PAGE = 100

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

export async function getToken(key: string, fetchFn: typeof fetch): Promise<string> {
  const res = await fetchFn(TOKEN_URL, { method: 'POST', headers: { Authorization: `ApiKey ${key}` } })
  if (res.status !== 200) throw new GarminHttpError('token', res.status)
  const text = (await res.text()).trim()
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

const DAY_MS = 86_400_000
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Inclusive date ranges of at most RANGE_DAYS days covering start..end. */
function ranges(start: string, end: string): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = []
  const last = Date.parse(end)
  for (let from = Date.parse(start); from <= last; from += RANGE_DAYS * DAY_MS) {
    out.push({ start: isoDay(from), end: isoDay(Math.min(from + (RANGE_DAYS - 1) * DAY_MS, last)) })
  }
  return out
}

export async function fetchWindow(
  token: string,
  start: string,
  end: string,
  fetchFn: typeof fetch,
): Promise<{ endpoints: Endpoints; activities: unknown[] }> {
  const get = async (step: string, path: string): Promise<unknown> => {
    const res = await fetchFn(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } })
    if (res.status !== 200) throw new GarminHttpError(step, res.status)
    return res.json()
  }

  const parts: Record<keyof Endpoints, unknown[]> = { summaries: [], sleep: [], hrv: [], stress: [] }
  for (const r of ranges(start, end)) {
    const q = `startDate=${r.start}&endDate=${r.end}`
    parts.summaries.push(await get('summaries', `/usersummary-service/v2/dailysummaries?${q}`))
    parts.sleep.push(await get('sleep', `/sleep-service/sleep/dailySleepSummariesByDate?${q}`))
    parts.hrv.push(await get('hrv', `/hrv-service/hrv/daily/${r.start}/${r.end}`))
    parts.stress.push(await get('stress', `/usersummary-service/stats/stress/daily/${r.start}/${r.end}`))
  }

  const activities: unknown[] = []
  for (let offset = 0; ; offset += PAGE) {
    const page = await get(
      'activities',
      `/activitylist-service/activities/search/activities?start=${offset}&limit=${PAGE}&startDate=${start}&endDate=${end}`,
    )
    // A non-array page is passed through whole so the mapper rejects it by name.
    if (!Array.isArray(page)) return { endpoints: join(parts), activities: [page] }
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
