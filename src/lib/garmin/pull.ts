import type { SupabaseClient } from '@supabase/supabase-js'
import { getProgram } from '@/lib/train/catalogue'
import { addDays } from '@/lib/train/dates'
import { fetchWindow, getToken, GarminHttpError, GarminNetworkError } from './client'
import { GarminShapeError, mapActivity, mapDailyRows } from './map'
import type { GarminActivityRow } from './types'
import { matchActivities, type MatchActivity, type MatchSession } from './match'

export type PullResult = {
  status: 'ok' | 'failed' | 'rate_limited'
  failedStep?: string
  httpStatus?: number
  daysWritten: number
  activitiesWritten: number
  matched: number
  /** Activities whose shape was refused; only printed and returned, never stored. */
  activitiesSkipped: number
}

type RunOpts = {
  supabase: SupabaseClient
  fetchFn: typeof fetch
  key: string
  userId: string
  runner: 'mac' | 'vercel'
  now: Date
  days: number
  /** Wait before the single retry of a network failure at the token step; tests pass 0. */
  retryDelayMs?: number
}

const DAY_MS = 86_400_000

/** A failed Supabase call; carries no message because errors may echo row values. */
class SaveError extends Error {}

function check(error: unknown): void {
  if (error) throw new SaveError('save')
}

/** One row per activityId, the last one wins: the upsert would otherwise refuse two rows for the same key. */
function dedupeActivities(activities: unknown[]): unknown[] {
  const lastIndex = new Map<unknown, number>()
  activities.forEach((a, i) => {
    const id = (a as { activityId?: unknown } | null)?.activityId
    if (typeof id === 'number') lastIndex.set(id, i)
  })
  return activities.filter((a, i) => {
    const id = (a as { activityId?: unknown } | null)?.activityId
    return typeof id !== 'number' || lastIndex.get(id) === i
  })
}

export function pullDays(lastOk: Date | null, now: Date): number {
  return lastOk && now.getTime() - lastOk.getTime() <= 7 * DAY_MS ? 7 : 30
}

export async function runPull(opts: RunOpts): Promise<PullResult> {
  const { supabase, userId } = opts
  const counts = { daysWritten: 0, activitiesWritten: 0, matched: 0, activitiesSkipped: 0 }
  let result: PullResult

  const started = await supabase
    .from('garmin_pull_runs')
    .insert({ user_id: userId, runner: opts.runner, started_at: opts.now.toISOString() })
    .select('id')
    .single()
  const runId: string | null = started.data?.id ?? null

  try {
    if (!runId) throw new SaveError('save')
    await pull(opts, counts)
    result = { status: 'ok', ...counts }
  } catch (e) {
    if (e instanceof GarminHttpError) {
      result = {
        status: e.status === 429 ? 'rate_limited' : 'failed',
        failedStep: e.step,
        httpStatus: e.status,
        ...counts,
      }
    } else if (e instanceof GarminShapeError) {
      result = { status: 'failed', failedStep: e.endpoint, ...counts }
    } else if (e instanceof GarminNetworkError) {
      result = { status: 'failed', failedStep: 'network', ...counts }
    } else {
      // Supabase errors, and anything unforeseen such as a dropped connection.
      result = { status: 'failed', failedStep: e instanceof SaveError ? 'save' : 'unknown', ...counts }
    }
  }

  if (runId) {
    try {
      const { error } = await supabase
        .from('garmin_pull_runs')
        .update({
          finished_at: new Date().toISOString(),
          status: result.status,
          failed_step: result.failedStep ?? null,
          http_status: result.httpStatus ?? null,
          days_written: result.daysWritten,
          activities_written: result.activitiesWritten,
          matched: result.matched,
        })
        .eq('id', runId)
      if (error) throw new SaveError('save')
    } catch {
      console.error('garmin pull: could not finish the run row')
    }
  }
  return result
}

async function pull(
  { supabase, fetchFn, key, userId, now, days, retryDelayMs = 15_000 }: RunOpts,
  counts: { daysWritten: number; activitiesWritten: number; matched: number; activitiesSkipped: number },
): Promise<void> {
  const end = now.toISOString().slice(0, 10)
  const start = addDays(end, -(days - 1))
  const pulledAt = now.toISOString()

  // One retry: a Mac that has just woken often has no network for a few seconds.
  const token = await getToken(key, fetchFn).catch(async (e) => {
    if (!(e instanceof GarminNetworkError)) throw e
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
    return getToken(key, fetchFn)
  })
  const { endpoints, activities } = await fetchWindow(token, start, end, fetchFn)

  // Mapping runs after every fetch, so a bad shape or a refusal writes nothing.
  const dailyRows = mapDailyRows(userId, endpoints, pulledAt)
  // One malformed activity is skipped and counted; it must not block the rest of the run.
  const activityRows: GarminActivityRow[] = []
  for (const a of dedupeActivities(activities)) {
    try {
      activityRows.push(mapActivity(userId, a, pulledAt))
    } catch (e) {
      if (!(e instanceof GarminShapeError)) throw e
      counts.activitiesSkipped++
    }
  }

  if (dailyRows.length > 0) {
    check((await supabase.from('garmin_daily').upsert(dailyRows, { onConflict: 'user_id,date' })).error)
  }
  counts.daysWritten = dailyRows.length
  if (activityRows.length > 0) {
    // workout_id is left out on purpose, so an existing match survives the upsert.
    check((await supabase.from('garmin_activities').upsert(activityRows, { onConflict: 'user_id,garmin_id' })).error)
  }
  counts.activitiesWritten = activityRows.length

  counts.matched = await matchWindow(supabase, userId, `${start}T00:00:00Z`)
}

async function matchWindow(supabase: SupabaseClient, userId: string, windowStart: string): Promise<number> {
  // Read from a day before the window. An activity that took a session in the window started a lead time
  // before it at most, or earlier on the session's own day, so the margin sees every taken session.
  // Matched ones go to the matcher too: an activity already on a session keeps its twin from another.
  const from = `${addDays(windowStart.slice(0, 10), -1)}T00:00:00Z`
  const acts = await supabase
    .from('garmin_activities')
    .select('id, start_gmt, start_local, type_key, distance_m, workout_id')
    .eq('user_id', userId)
    .gte('start_gmt', from)
  check(acts.error)
  const rows = acts.data ?? []
  if (rows.every((a) => a.workout_id != null)) return 0
  const activities: MatchActivity[] = rows.map((a) => ({
    id: a.id,
    startGmt: a.start_gmt,
    startLocal: a.start_local,
    typeKey: a.type_key,
    distanceM: a.distance_m,
    taken: a.workout_id != null,
  }))
  const takenIds = new Set(rows.flatMap((a) => (a.workout_id ? [a.workout_id as string] : [])))

  const sess = await supabase
    .from('program_sessions')
    .select('workout_id, enrolment_id, created_at, finished_at')
    .eq('user_id', userId)
    .not('finished_at', 'is', null)
    .gte('created_at', windowStart)
  check(sess.error)
  const open = (sess.data ?? []).filter((s) => s.workout_id && !takenIds.has(s.workout_id))
  if (open.length === 0) return 0

  const enrolIds = [...new Set(open.map((s) => s.enrolment_id as string))]
  const [enr, days] = await Promise.all([
    supabase.from('program_enrolments').select('id, program_key, program_version').in('id', enrolIds),
    supabase.from('workouts').select('id, completed_date, scheduled_date').in('id', open.map((s) => s.workout_id as string)),
  ])
  check(enr.error)
  check(days.error)
  // The day he says he did it: what lets a session logged after the workout find its activity.
  const dayOf = new Map<string, string | null>()
  for (const w of days.data ?? []) dayOf.set(w.id, w.completed_date ?? w.scheduled_date ?? null)
  const domainOf = new Map<string, MatchSession['domain']>()
  for (const e of enr.data ?? []) {
    const domain = getProgram(e.program_key, e.program_version)?.domain
    if (domain) domainOf.set(e.id, domain)
  }

  const sessions: MatchSession[] = open.flatMap((s) => {
    const domain = domainOf.get(s.enrolment_id)
    return domain
      ? [{ workoutId: s.workout_id, startedAt: s.created_at, finishedAt: s.finished_at, domain, day: dayOf.get(s.workout_id) }]
      : []
  })

  const matches = matchActivities(activities, sessions)
  const writes = await Promise.all(
    matches.map((m) => supabase.from('garmin_activities').update({ workout_id: m.workoutId }).eq('id', m.activityId)),
  )
  for (const w of writes) check(w.error)
  return matches.length
}

/** Reads the last ok run to size the window, then pulls. Shared by the Mac script and the Vercel cron. */
export async function pullNow(opts: Omit<RunOpts, 'days'>): Promise<PullResult> {
  const last = await opts.supabase
    .from('garmin_pull_runs')
    .select('finished_at')
    .eq('user_id', opts.userId)
    .eq('status', 'ok')
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const lastOk = last.data?.finished_at ? new Date(last.data.finished_at) : null
  return runPull({ ...opts, days: pullDays(lastOk, opts.now) })
}
