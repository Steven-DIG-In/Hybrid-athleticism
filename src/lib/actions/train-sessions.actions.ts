'use server'

/**
 * Train: the home page, and starting, logging, finishing, correcting and discarding a session.
 *
 * The client sends what was lifted or rowed, never state: results and the state after them are
 * worked out here, from the prescription and state stored when the session started. Starting and
 * saving a result go only through the database functions train_start_session and train_save_result.
 *
 * This file deliberately never imports completeWorkout, advanceBlockPointer or
 * recalibrateFromTopSet: a Train session must not touch block progress or a training max.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult, WorkoutWithSets } from '@/lib/types/training.types'
import type { ExerciseSet, Json } from '@/lib/types/database.types'
import { getProgram } from '@/lib/train/catalogue'
import { programStateSchema, type Prescription, type ProgramDefinition } from '@/lib/train/format'
import { roundToLoadable } from '@/lib/train/loading'
import { advance, nextSessionKey, prescribe } from '@/lib/train/runner'
import { formatPace } from '@/lib/train/runner-rower'
import { applyTimeOff, dropOffers, restartOffer } from '@/lib/train/time-off'
import { computeBlankCompletion } from './blank-session.helpers'
import { isWeightPR, judgeWeightPR } from './pr-detection.helpers'
import {
    DOMAINS,
    UNIQUE_VIOLATION,
    dbFail,
    fail,
    hasOpenSession,
    isRealDate,
    loadEnrolment,
    loadEnrolments,
    loadSettings,
    loadingFrom,
    runSignedIn,
    withDefinitions,
    type Ctx,
    type EnrolmentRow,
} from './train-programs.helpers'
import {
    NOTHING_LOGGED,
    SESSION_FINISHED,
    inPlanOrder,
    isLifting,
    knownDuration,
    outcomeFrom,
    plannedSets,
    rowInputFrom,
    sameJson,
    validateSet,
    type EnrolmentPage,
    type RowInput,
    type TrainHome,
    type TrainSessionInput,
    type TrainSessionView,
} from './train-sessions.helpers'

const BAD_DATE = 'Invalid date'
const HISTORY_LIMIT = 50
const PAST_LIMIT = 10

const run = <T>(action: (ctx: Ctx) => Promise<ActionResult<T>>) => runSignedIn(createClient, action)

function refreshAfterResult() {
    revalidatePath('/train')
    revalidatePath('/data')
    revalidatePath('/dashboard')
}

/** The one Train session this user has open, whichever program it belongs to. */
async function openWorkoutId(ctx: Ctx): Promise<string | null> {
    const { data, error } = await ctx.supabase
        .from('workouts')
        .select('id')
        .eq('user_id', ctx.userId)
        .eq('source', 'train')
        .eq('is_completed', false)
        .limit(1)
        .maybeSingle()
    if (error) throw new Error(error.message)
    return data?.id ?? null
}

async function enrolmentOf(ctx: Ctx, workoutId: string): Promise<string | null> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('enrolment_id')
        .eq('workout_id', workoutId)
        .eq('user_id', ctx.userId)
        .maybeSingle()
    if (error) throw new Error(error.message)
    return data?.enrolment_id ?? null
}

type LoadedSession = {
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
async function loadSession(ctx: Ctx, workoutId: string): Promise<LoadedSession | null> {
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

const asReasons = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

/** The same conditions train_save_result enforces on a correction. */
async function isCorrectable(ctx: Ctx, { row, enrolment }: LoadedSession): Promise<boolean> {
    if (!row.finished_at || enrolment.status !== 'active' || !sameJson(enrolment.state, row.state_after)) return false
    if (await hasOpenSession(ctx, enrolment.id)) return false
    const { data: latest, error } = await ctx.supabase
        .from('program_sessions')
        .select('id')
        .eq('enrolment_id', enrolment.id)
        .eq('user_id', ctx.userId)
        .not('finished_at', 'is', null)
        .order('finished_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    if (error) throw new Error(error.message)
    return latest?.id === row.id
}

export async function getTrainHome(today: string): Promise<ActionResult<TrainHome>> {
    return run(async ctx => {
        if (!isRealDate(today)) return fail(BAD_DATE)
        const [{ settings, saved }, rows, open] = await Promise.all([
            loadSettings(ctx),
            loadEnrolments(ctx),
            openWorkoutId(ctx),
        ])
        const openEnrolmentId = open ? await enrolmentOf(ctx, open) : null
        const loading = loadingFrom(settings)
        const withStatus = (status: string) => {
            const known = withDefinitions(rows.filter(r => r.status === status))
            return DOMAINS.flatMap(domain => known.filter(k => k.def.domain === domain))
        }

        const programs = withStatus('active').map(({ row, def }) => {
            const stored = programStateSchema.parse(row.state)
            // For display only. Saving it here would charge the time off twice.
            const { state, reason } = applyTimeOff(def, stored, today)
            const restart = restartOffer(def, stored, today)
            return {
                enrolmentId: row.id,
                name: def.name,
                domain: def.domain,
                spacing: def.spacing,
                lastSessionOn: stored.lastSessionOn,
                full: prescribe(def, state, { variant: 'full', loading }),
                short: prescribe(def, state, { variant: 'short', loading }),
                optional: def.optional.map(s => prescribe(def, state, { sessionKey: s.key, variant: 'full', loading })),
                timeOffNote: reason,
                restart: restart && { days: restart.days },
                drops: dropOffers(def, stored).map(d => ({
                    lift: d.lift,
                    name: def.lifts[d.lift].name,
                    from: roundToLoadable(d.from, loading),
                    to: roundToLoadable(d.to, loading),
                    misses: stored.lifts[d.lift].misses,
                })).filter(d => d.from !== d.to), // near the empty bar both can round to the same weight
            }
        })
        const paused = withStatus('paused').map(({ row, def }) => ({ enrolmentId: row.id, name: def.name }))
        const ended = rows
            .filter(r => r.status === 'stopped' || r.status === 'finished')
            .sort((a, b) => (b.ended_at ?? '').localeCompare(a.ended_at ?? ''))
        const past = withDefinitions(ended).slice(0, PAST_LIMIT).map(({ row, def }) => ({
            enrolmentId: row.id,
            name: def.name,
            startedOn: row.started_on,
            endedOn: row.ended_at?.slice(0, 10) ?? null,
        }))
        return {
            success: true,
            data: { openWorkoutId: open, openEnrolmentId, settingsSaved: saved, programs, paused, past },
        }
    })
}

/** Starts a session, or returns the one already open: a second tap must resume, not strand. */
export async function startTrainSession(input: {
    enrolmentId: string
    sessionKey: string
    variant: 'full' | 'short'
    today: string
}): Promise<ActionResult<{ workoutId: string }>> {
    return run(async ctx => {
        const { enrolmentId, sessionKey, variant, today } = input
        if (!isRealDate(today)) return fail(BAD_DATE)
        if (variant !== 'full' && variant !== 'short') return fail('Choose the full or the short session.')

        const open = await openWorkoutId(ctx)
        if (open) return { success: true, data: { workoutId: open } }

        const [enrolment, { settings }] = await Promise.all([loadEnrolment(ctx, enrolmentId), loadSettings(ctx)])
        if (!enrolment) return dbFail('enrolment not found')
        if (enrolment.status !== 'active') return dbFail('enrolment not active')
        const def = getProgram(enrolment.program_key, enrolment.program_version)
        if (!def) return dbFail('enrolment not found')

        const { state } = applyTimeOff(def, programStateSchema.parse(enrolment.state), today)
        if (sessionKey !== nextSessionKey(def, state) && !def.optional.some(s => s.key === sessionKey)) {
            return fail('That session is not next in this program.')
        }
        const rx = prescribe(def, state, { sessionKey, variant, loading: loadingFrom(settings) })

        const { data: workoutId, error } = await ctx.supabase.rpc('train_start_session', {
            p_enrolment_id: enrolment.id,
            p_expected_revision: enrolment.revision,
            p_session: {
                session_key: rx.sessionKey,
                cycle: rx.cycle,
                variant: rx.variant,
                optional: rx.optional,
                prescription: rx,
                state_before: state,
            } as unknown as Json,
            p_workout: {
                name: `${def.name}: ${rx.name}${variant === 'short' ? ' (short)' : ''}`,
                modality: isLifting(rx) ? 'LIFTING' : 'CARDIO',
                scheduled_date: today,
            },
            p_sets: plannedSets(rx).map(s => ({
                exercise_name: s.exerciseName,
                muscle_group: def.lifts[s.lift].muscleGroup,
                set_number: s.setNumber,
                target_reps: s.reps,
                target_weight_kg: s.weight,
            })),
        })
        if (error || !workoutId) {
            const message = error?.message ?? 'no id returned'
            // Two starts at the same moment: the other one won, so open what it made.
            if (error?.code === UNIQUE_VIOLATION || message.includes('enrolment changed')) {
                const winner = await openWorkoutId(ctx)
                if (winner) return { success: true, data: { workoutId: winner } }
            }
            return dbFail(message)
        }
        revalidatePath('/train')
        return { success: true, data: { workoutId } }
    })
}

/** What was rowed in a finished session. Nothing stops a workout having two logs, so it reads the first. */
async function loadRowInput(ctx: Ctx, { row, rx, workout }: LoadedSession): Promise<RowInput | null> {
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

export async function getTrainSession(workoutId: string): Promise<ActionResult<TrainSessionView>> {
    return run(async ctx => {
        const session = await loadSession(ctx, workoutId)
        if (!session) return dbFail('session not found')
        const { row, rx, workout, enrolment } = session
        const [correctable, cardio] = await Promise.all([isCorrectable(ctx, session), loadRowInput(ctx, session)])
        return {
            success: true,
            data: {
                workout: { ...workout, exercise_sets: inPlanOrder(rx, workout.exercise_sets) },
                rx,
                programName:
                    getProgram(enrolment.program_key, enrolment.program_version)?.name ?? enrolment.program_key,
                enrolmentId: enrolment.id,
                finished: row.finished_at !== null,
                correctable,
                reasons: asReasons(row.reasons),
                cardio,
            },
        }
    })
}

export async function saveTrainSet(input: {
    workoutId: string
    setId: string
    reps: number
    weightKg: number
    today: string
}): Promise<ActionResult<{ isPr: boolean }>> {
    return run(async ctx => {
        const { workoutId, setId, reps, weightKg, today } = input
        if (!isRealDate(today)) return fail(BAD_DATE)
        const problem = validateSet(reps, weightKg)
        if (problem) return fail(problem)

        const { data: workout, error: workoutError } = await ctx.supabase
            .from('workouts')
            .select('is_completed, scheduled_date')
            .eq('id', workoutId)
            .eq('user_id', ctx.userId)
            .eq('source', 'train')
            .maybeSingle()
        if (workoutError) throw new Error(workoutError.message)
        if (!workout) return dbFail('session not found')
        if (workout.is_completed) return fail(SESSION_FINISHED)

        const { data: sets, error: setsError } = await ctx.supabase
            .from('exercise_sets')
            .select('id, exercise_name, logged_at')
            .eq('workout_id', workoutId)
            .eq('user_id', ctx.userId)
        if (setsError) throw new Error(setsError.message)
        const set = sets?.find(s => s.id === setId)
        if (!set) return dbFail('set not found')

        // A session can sit open for days, so its day is the day of its first set. Dated before
        // the set is saved: if that fails, a retry still finds nothing logged and dates it again.
        if (workout.scheduled_date !== today && sets.every(s => s.logged_at === null)) {
            const { error } = await ctx.supabase
                .from('workouts')
                .update({ scheduled_date: today })
                .eq('id', workoutId)
                .eq('user_id', ctx.userId)
                .eq('source', 'train')
                .eq('is_completed', false)
            if (error) return dbFail(error.message)
        }

        // A set saved again is judged as of the moment it was first logged.
        const isPr =
            reps > 0 &&
            (await isWeightPR(
                ctx.supabase, ctx.userId, set.exercise_name, weightKg, setId, set.logged_at ?? undefined,
            ))
        const { data: saved, error } = await ctx.supabase
            .from('exercise_sets')
            .update({
                actual_reps: reps,
                actual_weight_kg: weightKg,
                is_pr: isPr,
                logged_at: set.logged_at ?? new Date().toISOString(),
            })
            .eq('id', setId)
            .eq('workout_id', workoutId)
            .eq('user_id', ctx.userId)
            .select('id')
        if (error) return dbFail(error.message)
        if (!saved || saved.length === 0) return dbFail('set not found')
        return { success: true, data: { isPr } }
    })
}

type Completion = { completed_at: string; completed_date: string; duration_minutes: number | null }

/**
 * Works out what the session did to the program and saves it in one step. `on` is the day the
 * program counts it on. The answer to show is storedReasons, not anything worked out here.
 */
async function saveResult(
    ctx: Ctx,
    session: LoadedSession,
    args: {
        input: TrainSessionInput
        /** The sets as they count, saved or about to be. */
        sets: ExerciseSet[]
        changes: { id: string; reps: number; weight_kg: number }[]
        on: string
        /** Given when finishing; a correction keeps when the session was done. */
        completion: Completion | null
    },
): Promise<ActionResult<null>> {
    const { row, rx, workout, enrolment } = session
    const def = getProgram(enrolment.program_key, enrolment.program_version)
    if (!def) return dbFail('enrolment not found')
    const outcome = outcomeFrom(rx, args.input, args.sets)
    if (!outcome.ok) return fail(outcome.error)
    const after = advance(def, programStateSchema.parse(row.state_before), rx, outcome.result, args.on)

    const { error } = await ctx.supabase.rpc('train_save_result', {
        p_workout_id: workout.id,
        p_mode: args.completion ? 'finish' : 'correct',
        p_sets: args.changes,
        p_cardio: outcome.cardio,
        p_outcome: outcome.result as unknown as Json,
        p_state_after: after.state as unknown as Json,
        p_reasons: after.reasons,
        p_completion: args.completion,
    })
    if (error) return dbFail(error.message)
    refreshAfterResult()
    return { success: true, data: null }
}

/** Read back after a save, because one that another tab beat changes nothing. */
async function storedReasons(ctx: Ctx, { row }: LoadedSession): Promise<ActionResult<{ reasons: string[] }>> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('reasons')
        .eq('id', row.id)
        .eq('user_id', ctx.userId)
        .single()
    if (error) throw new Error(error.message)
    return { success: true, data: { reasons: asReasons(data.reasons) } }
}

export async function finishTrainSession(
    workoutId: string,
    input: TrainSessionInput,
    today: string,
): Promise<ActionResult<{ reasons: string[] }>> {
    return run(async ctx => {
        if (!isRealDate(today)) return fail(BAD_DATE)
        const session = await loadSession(ctx, workoutId)
        if (!session) return dbFail('session not found')
        // A second tap, or a retry after a lost reply.
        if (session.row.finished_at) {
            refreshAfterResult()
            return { success: true, data: { reasons: asReasons(session.row.reasons) } }
        }

        const { workout, rx } = session
        const completed_at = new Date().toISOString()
        let completion: Completion
        if (!isLifting(rx)) {
            const duration_minutes = input.kind === 'row' ? input.minutes : 0 // the wrong kind is refused below
            completion = { completed_at, completed_date: today, duration_minutes }
        } else {
            const setLoggedAts = workout.exercise_sets.flatMap(s => (s.logged_at ? [s.logged_at] : []))
            if (setLoggedAts.length === 0) return fail(NOTHING_LOGGED)
            const { completedDate, durationMinutes } = computeBlankCompletion({
                scheduledDate: workout.scheduled_date,
                setLoggedAts,
            })
            completion = { completed_at, completed_date: completedDate, duration_minutes: knownDuration(setLoggedAts, durationMinutes) }
        }
        // The sets were saved one by one as they were logged.
        const saved = await saveResult(ctx, session, {
            input, sets: workout.exercise_sets, changes: [], on: completion.completed_date, completion,
        })
        return saved.success ? storedReasons(ctx, session) : saved
    })
}

export async function correctTrainSession(
    workoutId: string,
    input: TrainSessionInput,
    sets: { id: string; reps: number; weightKg: number }[],
): Promise<ActionResult<{ reasons: string[] }>> {
    return run(async ctx => {
        const session = await loadSession(ctx, workoutId)
        if (!session) return dbFail('session not found')
        const { workout } = session

        const given = new Map(sets.map(s => [s.id, s]))
        const known = new Set(workout.exercise_sets.map(s => s.id))
        if (given.size !== sets.length || sets.some(s => !known.has(s.id))) return dbFail('set not found')
        for (const s of sets) {
            const problem = validateSet(s.reps, s.weightKg)
            if (problem) return fail(problem)
        }
        if (!(await isCorrectable(ctx, session))) return dbFail('session not correctable')

        const before = inPlanOrder(session.rx, workout.exercise_sets)
        const merged = before.map(s => {
            const fix = given.get(s.id)
            return fix ? { ...s, actual_reps: fix.reps, actual_weight_kg: fix.weightKg } : s
        })
        const changed = merged.filter((s, i) => {
            const old = before[i]
            return old.actual_reps !== s.actual_reps || old.actual_weight_kg !== s.actual_weight_kg
        })
        const saved = await saveResult(ctx, session, {
            input,
            sets: merged,
            changes: sets.map(s => ({ id: s.id, reps: s.reps, weight_kg: s.weightKg })),
            on: workout.completed_date ?? workout.scheduled_date,
            completion: null,
        })
        if (!saved.success) return saved
        // Before anything else can fail: a retry would find nothing changed and skip this.
        await rejudgeBests(ctx, workoutId, changed)
        return storedReasons(ctx, session)
    })
}

/**
 * Judges corrected sets again, against what had been lifted by then. Sets first logged in the
 * correction all got the same time, so each leaves out the new ones after it in the session.
 * `changed` is in plan order and carries `logged_at` as it was before the correction.
 * The badge is not worth an error: a failure is logged and the badge stays as it was.
 */
async function rejudgeBests(ctx: Ctx, workoutId: string, changed: ExerciseSet[]): Promise<void> {
    for (const [i, set] of changed.entries()) {
        try {
            const notYet = changed.slice(i + 1).filter(s => s.logged_at === null).map(s => s.id)
            const isPr =
                (set.actual_reps ?? 0) > 0 &&
                (await judgeWeightPR(
                    ctx.supabase, ctx.userId, set.exercise_name, set.actual_weight_kg,
                    [set.id, ...notYet], set.logged_at ?? undefined,
                ))
            if (isPr === null) continue // the read failed, and was logged
            const { error } = await ctx.supabase
                .from('exercise_sets')
                .update({ is_pr: isPr })
                .eq('id', set.id)
                .eq('workout_id', workoutId)
                .eq('user_id', ctx.userId)
            if (error) throw new Error(error.message)
        } catch (e) {
            console.error(`Train: could not update the best on set ${set.id}:`, e)
        }
    }
}

/**
 * Deletes an open session. The database removes its sets and program session with it.
 * One that is already gone was discarded by an earlier tap, so that succeeds too.
 */
export async function discardTrainSession(workoutId: string): Promise<ActionResult<null>> {
    return run(async ctx => {
        const { data, error } = await ctx.supabase
            .from('workouts')
            .delete()
            .eq('id', workoutId)
            .eq('user_id', ctx.userId)
            .eq('source', 'train')
            .eq('is_completed', false)
            .select('id')
        if (error) return dbFail(error.message)
        if (!data || data.length === 0) {
            const { data: kept, error: readError } = await ctx.supabase
                .from('workouts')
                .select('source')
                .eq('id', workoutId)
                .eq('user_id', ctx.userId)
                .maybeSingle()
            if (readError) throw new Error(readError.message)
            if (kept) return kept.source === 'train' ? fail(SESSION_FINISHED) : dbFail('session not found')
        }
        revalidatePath('/train')
        return { success: true, data: null }
    })
}

type Best = EnrolmentPage['bests'][number]

/** The day of a joined workout. It arrives as one object, though the untyped client calls it a list. */
const dayOf = (workout: unknown) => (workout as { completed_date: string | null }).completed_date ?? ''

/** The heaviest set of each lift in this enrolment: one small read per lift, however long it runs. */
async function liftBests(ctx: Ctx, enrolmentId: string, def: ProgramDefinition): Promise<Best[]> {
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
async function rowBests(ctx: Ctx, enrolmentId: string, def: ProgramDefinition): Promise<Best[]> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('session_key, outcome, workouts!inner(completed_date)')
        .eq('enrolment_id', enrolmentId)
        .eq('user_id', ctx.userId)
        .not('finished_at', 'is', null)
        .order('finished_at', { ascending: true })
    if (error) throw new Error(error.message)

    const fastest = new Map<string, { pace: number; date: string }>()
    for (const row of data ?? []) {
        const outcome = row.outcome as { kind?: string; avgPace?: number | null; finished?: boolean } | null
        if (outcome?.kind !== 'intervals' || !outcome.finished || outcome.avgPace == null) continue
        const best = fastest.get(row.session_key)
        if (!best || outcome.avgPace < best.pace) {
            fastest.set(row.session_key, { pace: outcome.avgPace, date: dayOf(row.workouts) })
        }
    }
    return [...def.sessions, ...def.optional].flatMap(s => {
        const best = fastest.get(s.key)
        return best ? [{ label: s.name, value: formatPace(best.pace), date: best.date }] : []
    })
}

export async function getEnrolmentPage(id: string): Promise<ActionResult<EnrolmentPage>> {
    return run(async ctx => {
        const enrolment = await loadEnrolment(ctx, id)
        const def = enrolment && getProgram(enrolment.program_key, enrolment.program_version)
        if (!enrolment || !def) return dbFail('enrolment not found')

        const [sessions, bests, { settings }] = await Promise.all([
            ctx.supabase
                .from('program_sessions')
                .select('workout_id, variant, prescription, reasons, workouts!inner(completed_date)')
                .eq('enrolment_id', id)
                .eq('user_id', ctx.userId)
                .not('finished_at', 'is', null)
                .order('finished_at', { ascending: false })
                .limit(HISTORY_LIMIT),
            def.domain === 'rower' ? rowBests(ctx, id, def) : liftBests(ctx, id, def),
            loadSettings(ctx),
        ])
        if (sessions.error) throw new Error(sessions.error.message)

        return {
            success: true,
            data: {
                def,
                state: programStateSchema.parse(enrolment.state),
                loading: loadingFrom(settings),
                status: enrolment.status,
                history: (sessions.data ?? []).map(s => ({
                    workoutId: s.workout_id,
                    date: dayOf(s.workouts),
                    name: (s.prescription as unknown as Prescription).name,
                    variant: s.variant,
                    reasons: asReasons(s.reasons),
                })),
                bests,
            },
        }
    })
}
