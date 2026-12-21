/**
 * What the Train session actions read: the open session, one session with its program, whether
 * it can be corrected, what was rowed, the finished sessions, the dated plan, and the bests of a
 * program. Server code: no component may import it.
 */

import type { ActionResult, WorkoutWithSets } from '@/lib/types/training.types'
import { getProgram } from '@/lib/train/catalogue'
import { sessionLines } from '@/lib/garmin/text'
import { metres } from '@/lib/train/numbers'
import { addDays, mondayOf } from '@/lib/train/dates'
import { domainSchema, programStateSchema, type Domain, type Prescription, type ProgramDefinition } from '@/lib/train/format'
import { formatPace } from '@/lib/train/runner-rower'
import { planSessions } from '@/lib/train/schedule'
import { hasOpenSession, loadEnrolment, type Ctx, type EnrolmentRow, type StoredMove } from './train-db.helpers'
import { SESSION_PART, feelingFromRow, type Feeling, type Feelings } from './train-feelings.helpers'
import { dbFail, fail } from './train-programs.helpers'
import {
    PLAN_DAYS,
    SESSION_FINISHED,
    isLifting,
    rowInputFrom,
    sameJson,
    type EnrolmentPage,
    type RowInput,
    type TrainFinishedItem,
    type TrainPlanItem,
} from './train-sessions.helpers'

/** The one Train session this user has open, and the program it belongs to. */
export async function loadOpenSession(ctx: Ctx): Promise<{ workoutId: string; enrolmentId: string | null } | null> {
    const { data, error } = await ctx.supabase
        .from('workouts')
        .select('id, program_sessions(enrolment_id)')
        .eq('user_id', ctx.userId)
        .eq('source', 'train')
        .eq('is_completed', false)
        .limit(1)
        .maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return null
    // A workout has one program session, so it arrives as one object; the untyped client calls it a list.
    const [session] = [data.program_sessions].flat()
    return { workoutId: data.id, enrolmentId: session?.enrolment_id ?? null }
}

type OpenSet = { id: string; exercise_name: string; logged_at: string | null; is_pr: boolean | null }

/** One set of an open Train session, with the session's other sets, or why it cannot be changed. */
export async function loadOpenSet(
    ctx: Ctx,
    workoutId: string,
    setId: string,
): Promise<ActionResult<{ workout: { scheduled_date: string }; sets: OpenSet[]; set: OpenSet }>> {
    const [{ data: workout, error: workoutError }, { data: sets, error: setsError }] = await Promise.all([
        ctx.supabase
            .from('workouts')
            .select('is_completed, scheduled_date')
            .eq('id', workoutId)
            .eq('user_id', ctx.userId)
            .eq('source', 'train')
            .maybeSingle(),
        ctx.supabase
            .from('exercise_sets')
            .select('id, exercise_name, logged_at, is_pr')
            .eq('workout_id', workoutId)
            .eq('user_id', ctx.userId),
    ])
    if (workoutError) throw new Error(workoutError.message)
    if (!workout) return dbFail('session not found')
    if (workout.is_completed) return fail(SESSION_FINISHED)
    if (setsError) throw new Error(setsError.message)
    const set = sets?.find(s => s.id === setId)
    if (!sets || !set) return dbFail('set not found')
    return { success: true, data: { workout, sets, set } }
}

export type LoadedSession = {
    row: {
        id: string
        prescription: unknown
        state_before: unknown
        state_after: unknown
        outcome: unknown
        reasons: unknown
        finished_at: string | null
    }
    rx: Prescription
    workout: WorkoutWithSets
    enrolment: EnrolmentRow
}

/** A Train session of this user with its workout, sets and program, or null. */
export async function loadSession(ctx: Ctx, workoutId: string): Promise<LoadedSession | null> {
    const [session, workout] = await Promise.all([
        ctx.supabase
            .from('program_sessions')
            .select('id, enrolment_id, prescription, state_before, state_after, outcome, reasons, finished_at')
            .eq('workout_id', workoutId)
            .eq('user_id', ctx.userId)
            .maybeSingle(),
        ctx.supabase
            .from('workouts')
            .select('*, exercise_sets (*)')
            .eq('id', workoutId)
            .eq('user_id', ctx.userId)
            .eq('source', 'train')
            .maybeSingle(),
    ])
    if (session.error) throw new Error(session.error.message)
    if (workout.error) throw new Error(workout.error.message)
    if (!session.data || !workout.data) return null

    const enrolment = await loadEnrolment(ctx, session.data.enrolment_id)
    if (!enrolment) return null
    return {
        row: session.data,
        rx: session.data.prescription as unknown as Prescription,
        workout: workout.data as WorkoutWithSets,
        enrolment,
    }
}

export const asReasons = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

/** Whether this session's state says it finished the program. */
export const finishedProgram = (stateAfter: unknown): boolean =>
    typeof stateAfter === 'object' && stateAfter !== null && (stateAfter as { finished?: unknown }).finished === true

/** A finished program, when this is the session that finished it. */
export const endsProgram = (status: string, stateAfter: unknown): boolean =>
    status === 'finished' && finishedProgram(stateAfter)

/** An active program, or a finished one when this is the session that finished it. */
const correctableStatus = (status: string, stateAfter: unknown): boolean =>
    status === 'active' || endsProgram(status, stateAfter)

/** The same conditions train_save_result enforces on a correction. */
export async function isCorrectable(ctx: Ctx, { row, enrolment }: LoadedSession): Promise<boolean> {
    if (!row.finished_at || !correctableStatus(enrolment.status, row.state_after) || !sameJson(enrolment.state, row.state_after)) {
        return false
    }
    const [open, { data: latest, error }] = await Promise.all([
        hasOpenSession(ctx, enrolment.id),
        ctx.supabase
            .from('program_sessions')
            .select('id')
            .eq('enrolment_id', enrolment.id)
            .eq('user_id', ctx.userId)
            .not('finished_at', 'is', null)
            .order('finished_at', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
    ])
    if (open) return false
    if (error) throw new Error(error.message)
    return latest?.id === row.id
}

/** What was rowed in a finished session. Nothing stops a workout having two logs, so it reads the first. */
export async function loadRowInput(ctx: Ctx, { row, rx, workout }: LoadedSession): Promise<RowInput | null> {
    if (!row.finished_at || isLifting(rx)) return null
    const { data, error } = await ctx.supabase
        .from('cardio_logs')
        .select('duration_minutes, distance_km, avg_pace_sec_per_km, avg_heart_rate_bpm, perceived_effort_rpe')
        .eq('workout_id', workout.id)
        .eq('user_id', ctx.userId)
        .order('created_at', { ascending: true })
        .limit(1)
    if (error) throw new Error(error.message)
    return data?.[0] ? rowInputFrom(rx, row.outcome, data[0]) : null
}

/** How the lifts and the whole of one session felt. */
export async function loadFeelings(ctx: Ctx, workoutId: string): Promise<Feelings> {
    const { data, error } = await ctx.supabase
        .from('train_feelings')
        .select('part, face, note')
        .eq('workout_id', workoutId)
        .eq('user_id', ctx.userId)
    if (error) throw new Error(error.message)
    return Object.fromEntries((data ?? []).map(row => [row.part, feelingFromRow(row)]))
}

/** The lines of the Garmin activity matched to this session, or null when none was. */
export async function loadGarminLines(ctx: Ctx, workoutId: string): Promise<string[] | null> {
    const { data, error } = await ctx.supabase
        .from('garmin_activities')
        .select('duration_s, avg_hr, max_hr, calories, training_load, aerobic_effect, anaerobic_effect, active_sets')
        .eq('workout_id', workoutId)
        .eq('user_id', ctx.userId)
        .limit(1)
    if (error) throw new Error(error.message)
    return data?.[0] ? sessionLines(data[0]) : null
}

/** How whole sessions felt, by workout. */
export async function loadSessionFeelings(ctx: Ctx, workoutIds: string[]): Promise<Record<string, Feeling>> {
    if (workoutIds.length === 0) return {}
    const { data, error } = await ctx.supabase
        .from('train_feelings')
        .select('workout_id, face, note')
        .eq('user_id', ctx.userId)
        .eq('part', SESSION_PART)
        .in('workout_id', workoutIds)
    if (error) throw new Error(error.message)
    return Object.fromEntries((data ?? []).map(row => [row.workout_id, feelingFromRow(row)]))
}

/** Read back after a save, because one that another tab beat changes nothing. */
export async function storedReasons(ctx: Ctx, { row }: LoadedSession): Promise<ActionResult<{ reasons: string[] }>> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('reasons')
        .eq('id', row.id)
        .eq('user_id', ctx.userId)
        .single()
    if (error) throw new Error(error.message)
    return { success: true, data: { reasons: asReasons(data.reasons) } }
}

type Best = EnrolmentPage['bests'][number]

/** The day of a joined workout. It arrives as one object, though the untyped client calls it a list. */
export const dayOf = (workout: unknown) => (workout as { completed_date: string | null }).completed_date ?? ''

type FinishedRow = { date: string; enrolmentId: string; sessionKey: string; workoutId: string; completed: boolean }

/**
 * Whether a finished session counts as done. Stopping early is still done; only a stopped test (or race) is not,
 * because its time is the point and it stays next. Lifting and untimed results have no `finished` field.
 */
export function completedFrom(outcome: unknown, prescription: unknown): boolean {
    if ((outcome as { finished?: unknown } | null)?.finished !== false) return true
    const items = (prescription as { items?: unknown } | null)?.items
    return !(Array.isArray(items) && items.some(i => (i as { kind?: unknown } | null)?.kind === 'test'))
}

/** The sessions finished since the Monday 8 weeks ago, by the day they were done. */
export async function loadFinished(ctx: Ctx, today: string): Promise<FinishedRow[]> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('enrolment_id, session_key, workout_id, outcome, prescription, workouts!inner(completed_date)')
        .eq('user_id', ctx.userId)
        .not('finished_at', 'is', null)
        .gte('workouts.completed_date', addDays(mondayOf(today), -PLAN_DAYS))
        .order('finished_at', { ascending: true })
    if (error) throw new Error(error.message)
    return (data ?? [])
        .map(s => ({ date: dayOf(s.workouts), enrolmentId: s.enrolment_id, sessionKey: s.session_key, workoutId: s.workout_id, completed: completedFrom(s.outcome, s.prescription) }))
        .sort((a, b) => a.date.localeCompare(b.date))
}

/** Finished sessions with what their program says about them, from enrolments already read. */
export function describeFinished(finished: FinishedRow[], enrolments: EnrolmentRow[]): TrainFinishedItem[] {
    return finished.flatMap(session => {
        const row = enrolments.find(e => e.id === session.enrolmentId)
        const domain = domainSchema.safeParse(row?.domain)
        if (!row || !domain.success) return []
        const { program_key: programKey, program_version: programVersion } = row
        const def = getProgram(programKey, programVersion)
        const known = def && [...def.sessions, ...def.optional].find(s => s.key === session.sessionKey)
        return [{ ...session, domain: domain.data, programKey, programVersion, name: known?.name ?? session.sessionKey }]
    })
}

/** The sessions of one active program on their dates, from today to 8 weeks on. */
export function planEnrolment(
    { row, def }: { row: EnrolmentRow; def: ProgramDefinition },
    { days, moves, finished }: { days: Record<Domain, number[]>; moves: StoredMove[]; finished: TrainFinishedItem[] },
    today: string,
): TrainPlanItem[] {
    const { domain } = def
    return planSessions({
        def,
        state: programStateSchema.parse(row.state),
        days: days[domain],
        moves: moves.filter(m => m.domain === domain),
        finishedOn: finished.filter(f => f.domain === domain).map(f => f.date),
        today,
        until: addDays(today, PLAN_DAYS),
    }).map(session => ({ ...session, enrolmentId: row.id, domain }))
}

/** The heaviest set of each lift in this enrolment: one small read per lift, however long it runs. */
export async function liftBests(ctx: Ctx, enrolmentId: string, def: ProgramDefinition): Promise<Best[]> {
    const found = await Promise.all(
        Object.values(def.lifts).map(async (lift): Promise<Best[]> => {
            const { data, error } = await ctx.supabase
                .from('exercise_sets')
                .select(
                    'actual_reps, actual_weight_kg, workouts!inner(completed_date, program_sessions!inner(enrolment_id, finished_at))',
                )
                .eq('user_id', ctx.userId)
                .eq('exercise_name', lift.name)
                .eq('workouts.program_sessions.enrolment_id', enrolmentId)
                .not('workouts.program_sessions.finished_at', 'is', null)
                .not('actual_weight_kg', 'is', null)
                .gte('actual_reps', 1)
                .order('actual_weight_kg', { ascending: false })
                .order('actual_reps', { ascending: false })
                .order('logged_at', { ascending: true })
                .limit(1)
                .maybeSingle()
            if (error) throw new Error(error.message)
            if (!data) return []
            return [{
                label: lift.name,
                value: `${data.actual_weight_kg} kg × ${data.actual_reps}`,
                date: dayOf(data.workouts),
            }]
        }),
    )
    return found.flat()
}

/** The fastest average of each interval session that was finished; the first time it was rowed, if equal. */
export async function rowBests(ctx: Ctx, enrolmentId: string, def: ProgramDefinition): Promise<Best[]> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('session_key, outcome, workouts!inner(completed_date)')
        .eq('enrolment_id', enrolmentId)
        .eq('user_id', ctx.userId)
        .not('finished_at', 'is', null)
        .order('finished_at', { ascending: true })
    if (error) throw new Error(error.message)

    const fastest = new Map<string, { pace: number; date: string }>()
    const testSlot = new Map(
        [...def.sessions, ...def.optional].flatMap(s => s.slots.flatMap(x => (x.kind === 'test' && x.label === 'test' ? [[s.key, x.meters] as const] : []))),
    )
    const fastestTest = new Map<number, { seconds: number; date: string }>()
    for (const row of data ?? []) {
        const outcome = row.outcome as {
            kind?: string; avgPace?: number | null; finished?: boolean; seconds?: number | null; meters?: number | null
        } | null
        const testMeters = testSlot.get(row.session_key)
        if (outcome?.kind === 'cardio' && testMeters !== undefined) {
            if (!outcome.finished || outcome.seconds == null || outcome.meters !== testMeters) continue
            const best = fastestTest.get(testMeters)
            if (!best || outcome.seconds < best.seconds) fastestTest.set(testMeters, { seconds: outcome.seconds, date: dayOf(row.workouts) })
            continue
        }
        if (outcome?.kind !== 'intervals' || !outcome.finished || outcome.avgPace == null) continue
        const best = fastest.get(row.session_key)
        if (!best || outcome.avgPace < best.pace) {
            fastest.set(row.session_key, { pace: outcome.avgPace, date: dayOf(row.workouts) })
        }
    }
    const tests = [...fastestTest].map(([meters, t]) => ({ label: `${metres(meters)} test`, value: formatPace(t.seconds), date: t.date }))
    const sessions = [...def.sessions, ...def.optional].flatMap(s => {
        const best = fastest.get(s.key)
        return best ? [{ label: s.name, value: formatPace(best.pace), date: best.date }] : []
    })
    return [...sessions, ...tests]
}
