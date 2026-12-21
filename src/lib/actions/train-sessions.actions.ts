'use server'

/**
 * Train: the home page, and moving, starting, logging, finishing, correcting and discarding a session.
 *
 * The client sends what was lifted or rowed, never state: results and the state after them are
 * worked out here, from the prescription and state stored when the session started. Starting and
 * saving a result go only through the database functions train_start_session and train_save_result.
 *
 * The reads are in train-session-reads.helpers.ts and saving a result in
 * train-session-save.helpers.ts. All three deliberately never import completeWorkout,
 * advanceBlockPointer or recalibrateFromTopSet: a Train session must not touch block
 * progress or a training max.
 */

import type { ActionResult } from '@/lib/types/training.types'
import type { Json } from '@/lib/types/database.types'
import { programShortName } from '@/components/train/program-text'
import { getProgram, liftNames } from '@/lib/train/catalogue'
import { isRealDate } from '@/lib/train/dates'
import { guidanceOf, isTestSession, programStateSchema, type Prescription } from '@/lib/train/format'
import { roundToLoadable } from '@/lib/train/loading'
import { nextSessionKey, optionalNow, prescribe } from '@/lib/train/runner'
import { applyTimeOff, dropOffers, restartOffer } from '@/lib/train/time-off'
import { computeBlankCompletion } from './blank-session.helpers'
import { isWeightPR } from './pr-detection.helpers'
import {
    UNIQUE_VIOLATION,
    daysBy,
    loadEnrolment,
    loadEnrolments,
    loadSettings,
    loadTrainDays,
    loadTrainMoves,
    readOrNull,
    refreshTrain,
    runSignedIn,
    withDefinitions,
    writeTrainMove,
} from './train-db.helpers'
import { DOMAINS, LOAD_FAILED, SAVE_FAILED, STAYS_FINISHED, dbFail, fail, loadingFrom } from './train-programs.helpers'
import {
    asReasons,
    dayOf,
    describeFinished,
    endsProgram,
    isCorrectable,
    liftBests,
    loadFeelings,
    loadGarminLines,
    loadFinished,
    loadOpenSession,
    loadOpenSet,
    loadRowInput,
    loadSession,
    loadSessionFeelings,
    planEnrolment,
    rowBests,
    storedReasons,
} from './train-session-reads.helpers'
import { refreshAfterResult, rejudgeBests, saveResult, type Completion } from './train-session-save.helpers'
import {
    NOTHING_LOGGED,
    SESSION_FINISHED,
    inPlanOrder,
    isLifting,
    knownDuration,
    plannedSets,
    sameRow,
    validateSet,
    type EnrolmentPage,
    type TrainHome,
    type TrainSessionInput,
    type TrainSessionView,
} from './train-sessions.helpers'

const BAD_DATE = 'Invalid date'
const NO_SUCH_SESSION = 'That session is no longer on that day. Reload and try again.'
const OUT_OF_ORDER = 'Choose a day after this program\'s session before it, and before its next one.'
const HISTORY_LIMIT = 50
const PAST_LIMIT = 10

export async function getTrainHome(today: string): Promise<ActionResult<TrainHome>> {
    return runSignedIn(LOAD_FAILED, async ctx => {
        if (!isRealDate(today)) return fail(BAD_DATE)
        const [{ settings, saved }, rows, open, days, moves, finished] = await Promise.all([
            loadSettings(ctx),
            loadEnrolments(ctx),
            loadOpenSession(ctx),
            readOrNull('the days', loadTrainDays(ctx)),
            readOrNull('the moves', loadTrainMoves(ctx)),
            readOrNull('the finished sessions', loadFinished(ctx, today)),
        ])
        const loading = loadingFrom(settings)
        const withStatus = (status: string) => {
            const known = withDefinitions(rows.filter(r => r.status === status))
            return DOMAINS.flatMap(domain => known.filter(k => k.def.domain === domain))
        }

        const active = withStatus('active')
        const programs = active.map(({ row, def }) => {
            const stored = programStateSchema.parse(row.state)
            // For display only. Saving it here would charge the time off twice.
            const { state, reason } = applyTimeOff(def, stored, today)
            const restart = restartOffer(def, stored, today)
            return {
                enrolmentId: row.id,
                programKey: def.key,
                programVersion: def.version,
                name: def.name,
                shortName: programShortName(def.key),
                domain: def.domain,
                spacing: def.spacing,
                lastSessionOn: stored.lastSessionOn,
                full: prescribe(def, state, { variant: 'full', loading }),
                short: prescribe(def, state, { variant: 'short', loading }),
                optional: optionalNow(def, state).map(s => prescribe(def, state, { sessionKey: s.key, variant: 'full', loading })),
                weeks: def.weeks ?? null,
                timeOffNote: reason,
                restart: restart && { days: restart.days },
                drops: dropOffers(def, stored).map(d => ({
                    lift: d.lift,
                    name: def.lifts[d.lift].name,
                    from: roundToLoadable(d.from, loading, d.lift),
                    to: roundToLoadable(d.to, loading, d.lift),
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
        // Part of it would mislead: a session he has done or moved would show as still to do.
        const known = days && moves && finished ? { days, moves, finished: describeFinished(finished, rows) } : null
        const plan = known
            ? active.flatMap(p => planEnrolment(p, known, today)).sort((a, b) => a.date.localeCompare(b.date))
            : []
        return {
            success: true,
            data: {
                openWorkoutId: open?.workoutId ?? null,
                openEnrolmentId: open?.enrolmentId ?? null,
                settingsSaved: saved,
                programs,
                paused,
                past,
                days: known?.days ?? daysBy(() => []),
                plan,
                finished: known?.finished ?? [],
                daysKnown: known !== null,
            },
        }
    })
}

/**
 * Puts a planned session on another day. `from` is the date the picked days gave it, so moving it
 * there puts it back. The plan is worked out again here, and any read that fails is an error:
 * a session is never moved on a guess.
 */
export async function moveTrainSession(input: {
    enrolmentId: string
    from: string
    to: string
    today: string
}): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const { enrolmentId, from, to, today } = input
        if (![from, to, today].every(isRealDate)) return fail(BAD_DATE)
        const [rows, days, moves, finished] = await Promise.all([
            loadEnrolments(ctx),
            loadTrainDays(ctx),
            loadTrainMoves(ctx),
            loadFinished(ctx, today),
        ])
        const row = rows.find(r => r.id === enrolmentId)
        const def = row && getProgram(row.program_key, row.program_version)
        if (!row || !def) return dbFail('enrolment not found')
        if (row.status !== 'active') return dbFail('enrolment not active')

        const plan = planEnrolment({ row, def }, { days, moves, finished: describeFinished(finished, rows) }, today)
        const session = plan.find(s => s.from === from)
        if (!session) return fail(NO_SUCH_SESSION)
        if (to < session.earliest || to > session.latest) return fail(OUT_OF_ORDER)

        const problem = await writeTrainMove(ctx, def.domain, { from, to })
        if (problem) return dbFail(problem)
        refreshTrain()
        return { success: true, data: null }
    })
}

/** Starts a session, or returns the one already open: a second tap must resume, not strand. */
export async function startTrainSession(input: {
    enrolmentId: string
    sessionKey: string
    variant: 'full' | 'short'
    today: string
}): Promise<ActionResult<{ workoutId: string }>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const { enrolmentId, sessionKey, variant, today } = input
        if (!isRealDate(today)) return fail(BAD_DATE)
        if (variant !== 'full' && variant !== 'short') return fail('Choose the full or the short session.')

        const rest = Promise.all([loadEnrolment(ctx, enrolmentId), loadSettings(ctx)])
        // Read at the same time, but an open session is answered whatever becomes of these. A failure
        // still surfaces below; this only keeps an early one from counting as unhandled.
        rest.catch(() => {})
        const open = await loadOpenSession(ctx)
        if (open) return { success: true, data: { workoutId: open.workoutId } }

        const [enrolment, { settings }] = await rest
        if (!enrolment) return dbFail('enrolment not found')
        if (enrolment.status !== 'active') return dbFail('enrolment not active')
        const def = getProgram(enrolment.program_key, enrolment.program_version)
        if (!def) return dbFail('enrolment not found')

        const { state } = applyTimeOff(def, programStateSchema.parse(enrolment.state), today)
        if (sessionKey !== nextSessionKey(def, state) && !optionalNow(def, state).some(s => s.key === sessionKey)) {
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
                const winner = await loadOpenSession(ctx)
                if (winner) return { success: true, data: { workoutId: winner.workoutId } }
            }
            return dbFail(message)
        }
        refreshTrain()
        return { success: true, data: { workoutId } }
    })
}

export async function getTrainSession(workoutId: string): Promise<ActionResult<TrainSessionView>> {
    return runSignedIn(LOAD_FAILED, async ctx => {
        const session = await loadSession(ctx, workoutId)
        if (!session) return dbFail('session not found')
        const { row, rx, workout, enrolment } = session
        const def = getProgram(enrolment.program_key, enrolment.program_version)
        const [correctable, cardio, feelings, garmin] = await Promise.all([
            isCorrectable(ctx, session),
            loadRowInput(ctx, session),
            readOrNull('how it felt', loadFeelings(ctx, workoutId)),
            row.finished_at !== null ? readOrNull('garmin', loadGarminLines(ctx, workoutId)) : null,
        ])
        return {
            success: true,
            data: {
                workout: { ...workout, exercise_sets: inPlanOrder(rx, workout.exercise_sets) },
                rx,
                programName: def?.name ?? enrolment.program_key,
                guidance: def && row.finished_at === null ? guidanceOf(def) : null,
                enrolmentId: enrolment.id,
                finished: row.finished_at !== null,
                correctable,
                endsProgram: endsProgram(enrolment.status, row.state_after),
                reasons: asReasons(row.reasons),
                cardio,
                feelings,
                garmin,
            },
        }
    })
}

/** `badges` comes with a set saved again: those of every logged set of its exercise here, by set id. */
type SavedSet = { isPr: boolean; badges?: Record<string, boolean> }

export async function saveTrainSet(input: {
    workoutId: string
    setId: string
    reps: number
    weightKg: number
    today: string
}): Promise<ActionResult<SavedSet>> {
    return runSignedIn<SavedSet>(SAVE_FAILED, async ctx => {
        const { workoutId, setId, reps, weightKg, today } = input
        if (!isRealDate(today)) return fail(BAD_DATE)
        const problem = validateSet(reps, weightKg)
        if (problem) return fail(problem)

        const open = await loadOpenSet(ctx, workoutId, setId)
        if (!open.success) return open
        const { workout, sets, set } = open.data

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

        // When the history cannot be read the badge stays as it was: the set matters more.
        const first = set.logged_at === null
        const isPr = first
            ? reps > 0 && (await isWeightPR(ctx.supabase, ctx.userId, liftNames(set.exercise_name), weightKg, setId))
            : set.is_pr === true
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
        if (first) return { success: true, data: { isPr } }
        const badges = await rejudgeBests(ctx, workoutId, [set.exercise_name])
        return { success: true, data: { isPr: badges[setId] ?? isPr, badges } }
    })
}

/** Takes back a set logged by mistake: it is planned again. One that is not logged stays as it is. */
export async function clearTrainSet(input: {
    workoutId: string
    setId: string
}): Promise<ActionResult<{ badges: Record<string, boolean> }>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const { workoutId, setId } = input
        const open = await loadOpenSet(ctx, workoutId, setId)
        if (!open.success) return open

        const { data: cleared, error } = await ctx.supabase
            .from('exercise_sets')
            .update({ actual_reps: null, actual_weight_kg: null, is_pr: false, logged_at: null })
            .eq('id', setId)
            .eq('workout_id', workoutId)
            .eq('user_id', ctx.userId)
            .select('id')
        if (error) return dbFail(error.message)
        if (!cleared || cleared.length === 0) return dbFail('set not found')
        return { success: true, data: { badges: await rejudgeBests(ctx, workoutId, [open.data.set.exercise_name]) } }
    })
}

export async function finishTrainSession(
    workoutId: string,
    input: TrainSessionInput,
    today: string,
): Promise<ActionResult<{ reasons: string[]; numbersIgnored?: true }>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        if (!isRealDate(today)) return fail(BAD_DATE)
        const session = await loadSession(ctx, workoutId)
        if (!session) return dbFail('session not found')
        const { workout, rx } = session
        // A second tap, or a retry after a lost reply. Nothing is saved, so a row with other numbers
        // than the stored one (finished on another device, say) has to be told.
        if (session.row.finished_at) {
            refreshAfterResult()
            const reasons = asReasons(session.row.reasons)
            if (input.kind !== 'row' || isLifting(rx)) return { success: true, data: { reasons } }
            const stored = await loadRowInput(ctx, session)
            const same = stored !== null && sameRow(rx, input, stored)
            return { success: true, data: same ? { reasons } : { reasons, numbersIgnored: true } }
        }

        const completed_at = new Date().toISOString()
        let completion: Completion
        if (!isLifting(rx)) {
            completion = { completed_at, completed_date: today, duration_minutes: null }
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
    return runSignedIn(SAVE_FAILED, async ctx => {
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
        // The database refuses it too. This says so before anything is written.
        if (input.kind === 'row' && !input.finished && session.enrolment.status === 'finished' && isTestSession(session.rx)) return fail(STAYS_FINISHED)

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
        await rejudgeBests(ctx, workoutId, changed.map(s => s.exercise_name))
        return storedReasons(ctx, session)
    })
}

/**
 * Deletes an open session. The database removes its sets and program session with it.
 * One that is already gone was discarded by an earlier tap, so that succeeds too.
 */
export async function discardTrainSession(workoutId: string): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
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
        refreshTrain()
        return { success: true, data: null }
    })
}

export async function getEnrolmentPage(id: string): Promise<ActionResult<EnrolmentPage>> {
    return runSignedIn(LOAD_FAILED, async ctx => {
        const enrolment = await loadEnrolment(ctx, id)
        const def = enrolment && getProgram(enrolment.program_key, enrolment.program_version)
        if (!enrolment || !def) return dbFail('enrolment not found')

        const [sessions, bests, { settings }, days] = await Promise.all([
            ctx.supabase
                .from('program_sessions')
                .select('workout_id, variant, prescription, reasons, workouts!inner(completed_date)')
                .eq('enrolment_id', id)
                .eq('user_id', ctx.userId)
                .not('finished_at', 'is', null)
                .order('finished_at', { ascending: false })
                .limit(HISTORY_LIMIT),
            def.domain === 'strength' ? liftBests(ctx, id, def) : rowBests(ctx, id, def),
            loadSettings(ctx),
            readOrNull('the days', loadTrainDays(ctx)),
        ])
        if (sessions.error) throw new Error(sessions.error.message)
        const felt = await readOrNull('how it felt', loadSessionFeelings(ctx, (sessions.data ?? []).map(s => s.workout_id)))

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
                    feeling: felt?.[s.workout_id] ?? null,
                })),
                bests,
                days: days && days[def.domain],
            },
        }
    })
}
