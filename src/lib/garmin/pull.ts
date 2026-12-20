import type { SupabaseClient } from '@supabase/supabase-js'
import { getProgram } from '@/lib/train/catalogue'
import { fetchWindow, getToken, GarminHttpError } from './client'
import { GarminShapeError, mapActivity, mapDailyRows } from './map'
import { matchActivities, type MatchActivity, type MatchSession } from './match'

export type PullResult = {
  status: 'ok' | 'failed' | 'rate_limited'
  failedStep?: string
  httpStatus?: number
  daysWritten: number
  activitiesWritten: number
  matched: number
}

type RunOpts = {
  supabase: SupabaseClient
  fetchFn: typeof fetch
  key: string
  userId: string
  runner: 'mac' | 'vercel'
  now: Date
  days: number
}

const DAY_MS = 86_400_000

/** A failed Supabase call; carries no message because errors may echo row values. */
class SaveError extends Error {}

function ok(error: unknown): void {
  if (error) throw new SaveError('save')
}

export function pullDays(lastOk: Date | null, now: Date): number {
  return lastOk && now.getTime() - lastOk.getTime() <= 7 * DAY_MS ? 7 : 30
}

export async function runPull(opts: RunOpts): Promise<PullResult> {
  const { supabase, userId } = opts
  const counts = { daysWritten: 0, activitiesWritten: 0, matched: 0 }
  let result: PullResult

  const started = await supabase
    .from('garmin_pull_runs')
    .insert({ user_id: userId, runner: opts.runner, started_at: opts.now.toISOString() })
    .select('id')
    .single()
  const runId: string | null = started.error ? null : (started.data?.id ?? null)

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
      if (error) console.error('garmin pull: could not finish the run row')
    } catch {
      console.error('garmin pull: could not finish the run row')
    }
  }
  return result
}

async function pull(
  { supabase, fetchFn, key, userId, now, days }: RunOpts,
  counts: { daysWritten: number; activitiesWritten: number; matched: number },
): Promise<void> {
  const end = now.toISOString().slice(0, 10)
  const start = new Date(Date.parse(end) - (days - 1) * DAY_MS).toISOString().slice(0, 10)
  const pulledAt = now.toISOString()

  const token = await getToken(key, fetchFn)
  const { endpoints, activities } = await fetchWindow(token, start, end, fetchFn)

  // Mapping runs after every fetch, so a bad shape or a refusal writes nothing.
  const dailyRows = mapDailyRows(userId, endpoints, pulledAt)
  const activityRows = activities.map((a) => mapActivity(userId, a, pulledAt))

  if (dailyRows.length > 0) {
    ok((await supabase.from('garmin_daily').upsert(dailyRows, { onConflict: 'user_id,date' })).error)
  }
  counts.daysWritten = dailyRows.length
  if (activityRows.length > 0) {
    // workout_id is left out on purpose, so an existing match survives the upsert.
    ok((await supabase.from('garmin_activities').upsert(activityRows, { onConflict: 'user_id,garmin_id' })).error)
  }
  counts.activitiesWritten = activityRows.length

  counts.matched = await matchWindow(supabase, userId, `${start}T00:00:00Z`)
}

async function matchWindow(supabase: SupabaseClient, userId: string, windowStart: string): Promise<number> {
  const acts = await supabase
    .from('garmin_activities')
    .select('id, start_gmt, type_key')
    .eq('user_id', userId)
    .is('workout_id', null)
    .gte('start_gmt', windowStart)
  ok(acts.error)
  const activities: MatchActivity[] = (acts.data ?? []).map((a) => ({
    id: a.id,
    startGmt: a.start_gmt,
    typeKey: a.type_key,
  }))
  if (activities.length === 0) return 0

  const taken = await supabase.from('garmin_activities').select('workout_id').eq('user_id', userId).not('workout_id', 'is', null)
  ok(taken.error)
  const takenIds = new Set((taken.data ?? []).map((r) => r.workout_id as string))

  const sess = await supabase
    .from('program_sessions')
    .select('workout_id, enrolment_id, created_at, finished_at')
    .eq('user_id', userId)
    .not('finished_at', 'is', null)
    .gte('created_at', windowStart)
  ok(sess.error)
  const open = (sess.data ?? []).filter((s) => s.workout_id && !takenIds.has(s.workout_id))
  if (open.length === 0) return 0

  const enrolIds = [...new Set(open.map((s) => s.enrolment_id as string))]
  const enr = await supabase.from('program_enrolments').select('id, program_key, program_version').in('id', enrolIds)
  ok(enr.error)
  const domainOf = new Map<string, MatchSession['domain']>()
  for (const e of enr.data ?? []) {
    const domain = getProgram(e.program_key, e.program_version)?.domain
    if (domain) domainOf.set(e.id, domain)
  }

  const sessions: MatchSession[] = open.flatMap((s) => {
    const domain = domainOf.get(s.enrolment_id)
    return domain ? [{ workoutId: s.workout_id, startedAt: s.created_at, finishedAt: s.finished_at, domain }] : []
  })

  const matches = matchActivities(activities, sessions)
  for (const m of matches) {
    ok((await supabase.from('garmin_activities').update({ workout_id: m.workoutId }).eq('id', m.activityId)).error)
  }
  return matches.length
}
