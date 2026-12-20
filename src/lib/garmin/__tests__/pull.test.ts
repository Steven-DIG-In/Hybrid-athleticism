import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { createFakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'
import { pullDays, pullNow, runPull } from '../pull'

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8')
const NOW = new Date('2026-12-20T08:00:00Z')
const USER = 'user-1'

function garminFetch(opts: { tokenStatus?: number; failOn?: [string, number]; body?: Record<string, string>; throwOn?: string; throwTimes?: number } = {}) {
  const urls: string[] = []
  let thrown = 0
  const fn = (async (url: string) => {
    urls.push(url)
    if (opts.throwOn && url.includes(opts.throwOn) && thrown < (opts.throwTimes ?? Infinity)) {
      thrown++
      throw new TypeError('fetch failed')
    }
    if (url.includes('personal-api-key/token')) return new Response('tok', { status: opts.tokenStatus ?? 200 })
    if (opts.failOn && url.includes(opts.failOn[0])) return new Response('', { status: opts.failOn[1] })
    const body = (name: string) => opts.body?.[name] ?? fixture(name)
    if (url.includes('dailysummaries')) return new Response(body('dailysummaries.json'))
    if (url.includes('dailySleepSummariesByDate')) return new Response(body('sleep.json'))
    if (url.includes('/hrv/')) return new Response(body('hrv.json'))
    if (url.includes('/stress/')) return new Response(body('stress.json'))
    if (url.includes('activities/search')) return new Response(body('activities.json'))
    return new Response('', { status: 404 })
  }) as unknown as typeof fetch
  return { fn, urls }
}

const madcow = (over: Record<string, unknown> = {}) => ({
  user_id: USER,
  enrolment_id: 'enr-1',
  workout_id: 'w-1',
  created_at: '2026-12-17T19:21:50Z',
  finished_at: '2026-12-17T20:27:03Z',
  ...over,
})

function setup(tables: Record<string, Record<string, unknown>[]> = {}, fetchOpts = {}) {
  const fake = createFakeSupabase({
    tables: {
      program_enrolments: [{ id: 'enr-1', program_key: 'madcow-5x5', program_version: 1 }],
      program_sessions: [madcow()],
      ...tables,
    },
  })
  const { fn, urls } = garminFetch(fetchOpts)
  const run = (days = 7) =>
    runPull({ supabase: fake.client as unknown as SupabaseClient, fetchFn: fn, key: 'KEY', userId: USER, runner: 'mac', now: NOW, days, retryDelayMs: 0 })
  return { fake, urls, run }
}

describe('runPull — token refused', () => {
  it('finishes the run as failed/token/500 and writes nothing else', async () => {
    const { fake, run } = setup({}, { tokenStatus: 500 })
    const result = await run()
    expect(result).toMatchObject({ status: 'failed', failedStep: 'token', httpStatus: 500, daysWritten: 0 })
    expect(fake.rows('garmin_pull_runs')).toHaveLength(1)
    expect(fake.rows('garmin_pull_runs')[0]).toMatchObject({ status: 'failed', failed_step: 'token', http_status: 500 })
    expect(fake.rows('garmin_pull_runs')[0].finished_at).toBeTruthy()
    expect(fake.wrote('garmin_daily')).toBe(false)
    expect(fake.wrote('garmin_activities')).toBe(false)
  })
})

describe('runPull — rate limited at hrv', () => {
  it('writes no daily rows and records rate_limited/hrv', async () => {
    const { fake, run } = setup({}, { failOn: ['/hrv/', 429] })
    const result = await run()
    expect(result).toMatchObject({ status: 'rate_limited', failedStep: 'hrv', httpStatus: 429 })
    expect(fake.wrote('garmin_daily')).toBe(false)
    expect(fake.rows('garmin_pull_runs')[0]).toMatchObject({ status: 'rate_limited', failed_step: 'hrv' })
  })
})

describe('runPull — shape error', () => {
  it('fails with the endpoint as step and no status', async () => {
    const { fake, run } = setup({}, { body: { 'sleep.json': '{"nope":1}' } })
    const result = await run()
    expect(result).toMatchObject({ status: 'failed', failedStep: 'sleep' })
    expect(result.httpStatus).toBeUndefined()
    expect(fake.wrote('garmin_daily')).toBe(false)
  })
})

describe('runPull — happy path', () => {
  it('saves daily rows and activities, matches the Madcow session, records the run', async () => {
    const { fake, run } = setup()
    const result = await run()
    expect(result).toMatchObject({ status: 'ok', activitiesWritten: 3, matched: 1 })
    expect(result.daysWritten).toBeGreaterThan(0)

    expect(fake.rows('garmin_daily')).toHaveLength(result.daysWritten)
    expect(fake.rows('garmin_daily').every((r) => r.user_id === USER)).toBe(true)

    const upsert = fake.writes.find((w) => w.table === 'garmin_activities' && w.op === 'upsert')!
    for (const row of upsert.payload as Record<string, unknown>[]) expect(row).not.toHaveProperty('workout_id')

    const matched = fake.rows('garmin_activities').filter((a) => a.workout_id)
    expect(matched).toHaveLength(1)
    expect(matched[0]).toMatchObject({ garmin_id: 1001, workout_id: 'w-1' })

    expect(fake.rows('garmin_pull_runs')[0]).toMatchObject({
      status: 'ok',
      runner: 'mac',
      days_written: result.daysWritten,
      activities_written: 3,
      matched: 1,
    })
  })

  it('does not re-match a session already on an activity', async () => {
    const { fake, run } = setup({
      garmin_activities: [
        { id: 'old', user_id: USER, garmin_id: 999, type_key: 'strength_training', start_gmt: '2026-12-17T19:40:00Z', workout_id: 'w-1' },
      ],
    })
    const result = await run()
    expect(result.matched).toBe(0)
    expect(fake.rows('garmin_activities').filter((a) => a.workout_id === 'w-1')).toHaveLength(1)
  })

  it('keeps an existing match when the activity is pulled again', async () => {
    const { fake, run } = setup()
    await run()
    const again = await run()
    expect(again.matched).toBe(0)
    expect(fake.rows('garmin_activities').find((a) => a.garmin_id === 1001)?.workout_id).toBe('w-1')
  })

  it('skips a session whose program is unknown', async () => {
    const { run } = setup({ program_enrolments: [{ id: 'enr-1', program_key: 'nope', program_version: 1 }] })
    expect((await run()).matched).toBe(0)
  })
})

describe('runPull — save failure', () => {
  it('records failed/save and keeps the daily rows already written', async () => {
    const { fake, run } = setup()
    fake.failNext('garmin_activities', 'upsert')
    const result = await run()
    expect(result).toMatchObject({ status: 'failed', failedStep: 'save' })
    expect(fake.rows('garmin_daily').length).toBeGreaterThan(0)
    expect(fake.rows('garmin_pull_runs')[0]).toMatchObject({ status: 'failed', failed_step: 'save' })
  })
})

describe('pullDays', () => {
  it('is 30 when never pulled ok or last ok over 7 days ago, else 7', () => {
    expect(pullDays(null, NOW)).toBe(30)
    expect(pullDays(new Date('2026-12-12T07:00:00Z'), NOW)).toBe(30)
    expect(pullDays(new Date('2026-12-13T08:00:00Z'), NOW)).toBe(7)
    expect(pullDays(new Date('2026-12-20T07:00:00Z'), NOW)).toBe(7)
  })
})

describe('runPull — one bad activity', () => {
  const acts = JSON.parse(fixture('activities.json')) as Record<string, unknown>[]

  it('skips and counts it, and still saves and matches the rest', async () => {
    const bad = { ...acts[0], activityId: 2000, startTimeGMT: 'not a time' }
    const { fake, run } = setup({}, { body: { 'activities.json': JSON.stringify([...acts, bad]) } })
    const result = await run()
    expect(result).toMatchObject({ status: 'ok', activitiesWritten: 3, activitiesSkipped: 1, matched: 1 })
    expect(fake.rows('garmin_activities').map((a) => a.garmin_id).sort()).toEqual([1000, 1001, 1002])
  })

  it('keeps the last of two rows with the same activityId', async () => {
    const later = { ...acts[0], activityName: 'Second' }
    const { fake, run } = setup({}, { body: { 'activities.json': JSON.stringify([acts[0], later, acts[1], acts[2]]) } })
    const result = await run()
    expect(result.activitiesWritten).toBe(3)
    expect(fake.rows('garmin_activities').find((a) => a.garmin_id === 1000)?.name).toBe('Second')
  })

  it('an activities payload that is not a list still fails the run', async () => {
    const { run } = setup({}, { body: { 'activities.json': '{"nope":1}' } })
    expect(await run()).toMatchObject({ status: 'failed', failedStep: 'activities' })
  })
})

describe('runPull — network failures', () => {
  it('retries the token once after a network failure, then succeeds', async () => {
    const { run, urls } = setup({}, { throwOn: 'personal-api-key/token', throwTimes: 1 })
    expect(await run()).toMatchObject({ status: 'ok' })
    expect(urls.filter((u) => u.includes('personal-api-key/token'))).toHaveLength(2)
  })

  it('records network, not unknown, when the retry fails too, and never retries a refusal', async () => {
    const down = setup({}, { throwOn: 'personal-api-key/token' })
    expect(await down.run()).toMatchObject({ status: 'failed', failedStep: 'network' })
    expect(down.urls).toHaveLength(2)
    expect(down.fake.rows('garmin_pull_runs')[0]).toMatchObject({ failed_step: 'network', http_status: null })

    const refused = setup({}, { tokenStatus: 500 })
    await refused.run()
    expect(refused.urls).toHaveLength(1)
  })

  it('records network when a later endpoint cannot be reached', async () => {
    const { run } = setup({}, { throwOn: '/hrv/' })
    expect(await run()).toMatchObject({ status: 'failed', failedStep: 'network' })
  })

  it('a token reply with an empty body fails at token/200', async () => {
    const empty = (async () => new Response('', { status: 200 })) as unknown as typeof fetch
    const { fake } = setup()
    const r = await runPull({ supabase: fake.client as unknown as SupabaseClient, fetchFn: empty, key: 'K', userId: USER, runner: 'mac', now: NOW, days: 7 })
    expect(r).toMatchObject({ status: 'failed', failedStep: 'token', httpStatus: 200 })
  })
})

describe('pullNow', () => {
  const pull = (tables: Record<string, Record<string, unknown>[]>) => {
    const { fake } = setup(tables)
    const g = garminFetch()
    return pullNow({ supabase: fake.client as unknown as SupabaseClient, fetchFn: g.fn, key: 'K', userId: USER, runner: 'vercel', now: NOW, retryDelayMs: 0 }).then(() => g.urls)
  }
  const starts = (urls: string[]) => urls.filter((u) => u.includes('dailysummaries')).length

  it('pulls 30 days (5 ranges) when there is no ok run', async () => {
    expect(starts(await pull({}))).toBe(5)
  })
  it('pulls 7 days (1 range) after a recent ok run', async () => {
    const urls = await pull({ garmin_pull_runs: [{ id: 'r0', user_id: USER, status: 'ok', finished_at: '2026-12-20T05:00:00Z' }] })
    expect(starts(urls)).toBe(1)
  })
})
