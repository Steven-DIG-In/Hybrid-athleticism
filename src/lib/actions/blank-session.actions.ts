'use server'

/**
 * Blank sessions: off-programme lifting built set by set.
 *
 * A blank workout has source='blank', no microcycle and no session_inventory row.
 * This file deliberately never imports completeWorkout, advanceBlockPointer or
 * recalibrateFromTopSet: finishing a blank session must not touch block progress,
 * pending sessions or a training max.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult, WorkoutWithSets } from '@/lib/types/training.types'
import type { ExerciseSet } from '@/lib/types/database.types'
import type { CurrentMaxes } from '@/lib/training/max-suggestion'
import { setTrainingMax, type TrainingMaxEntry } from './training-maxes.actions'
import { isWeightPR } from './pr-detection.helpers'
import {
    computeBlankCompletion,
    escapeIlike,
    isLocalDate,
    normalizeMovementName,
    validateSetInput,
    type AddBlankSetInput,
    type MovementSuggestion,
} from './blank-session.helpers'

type Supabase = Awaited<ReturnType<typeof createClient>>

const UNIQUE_VIOLATION = '23505'

async function getAuthed(): Promise<{ supabase: Supabase; userId: string } | null> {
    const supabase = await createClient()
    const { data: { user }, error } = await supabase.auth.getUser()
    if (error || !user) return null
    return { supabase, userId: user.id }
}

/** Loads a workout only if it is this user's open blank session. */
async function loadOpenBlank(
    supabase: Supabase,
    userId: string,
    workoutId: string,
): Promise<{ ok: true; scheduledDate: string } | { ok: false; error: string }> {
    const { data, error } = await supabase
        .from('workouts')
        .select('id, source, is_completed, scheduled_date')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (error) return { ok: false, error: error.message }
    if (!data || data.source !== 'blank') return { ok: false, error: 'Blank session not found' }
    if (data.is_completed) return { ok: false, error: 'This session has already ended' }
    return { ok: true, scheduledDate: data.scheduled_date }
}

/**
 * A session can sit open and empty for days, so its day is the day of its first set.
 * Runs before that set's insert: a failure leaves it unsaved with nothing half-done,
 * and its retry finds the session still empty. Once a set exists the day is fixed.
 */
async function dateEmptySession(
    supabase: Supabase,
    userId: string,
    workoutId: string,
    localDate: string,
): Promise<string | null> {
    const { data: anySet, error: readErr } = await supabase
        .from('exercise_sets')
        .select('id')
        .eq('workout_id', workoutId)
        .eq('user_id', userId)
        .limit(1)
        .maybeSingle()
    if (readErr) return readErr.message
    if (anySet) return null

    const { error } = await supabase
        .from('workouts')
        .update({ scheduled_date: localDate })
        .eq('id', workoutId)
        .eq('user_id', userId)
        .eq('source', 'blank')
        .eq('is_completed', false)
    return error?.message ?? null
}

export async function getOpenBlankSession(): Promise<ActionResult<WorkoutWithSets | null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }

    const { data, error } = await auth.supabase
        .from('workouts')
        .select('*, exercise_sets (*)')
        .eq('user_id', auth.userId)
        .eq('source', 'blank')
        .eq('modality', 'LIFTING')
        .eq('is_completed', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) return { success: false, error: error.message }
    return { success: true, data: data as WorkoutWithSets | null }
}

/**
 * Opens a blank lifting session, or returns the one already open: a second tap,
 * or a stale tab, must resume rather than strand a session.
 * `localDate` comes from the client, which knows the athlete's timezone.
 */
export async function startBlankSession(
    localDate: string,
): Promise<ActionResult<{ workoutId: string }>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    if (!isLocalDate(localDate)) return { success: false, error: 'Invalid session date' }

    const open = await getOpenBlankSession()
    if (!open.success) return open
    if (open.data) return { success: true, data: { workoutId: open.data.id } }

    const { data, error } = await auth.supabase
        .from('workouts')
        .insert({
            user_id: auth.userId,
            source: 'blank',
            microcycle_id: null,
            session_inventory_id: null,
            modality: 'LIFTING',
            name: 'Blank session',
            scheduled_date: localDate,
            is_allocated: true,
            is_completed: false,
        })
        .select('id')
        .single()

    if (error || !data) {
        return { success: false, error: error?.message ?? 'Could not start the session' }
    }

    revalidatePath('/dashboard')
    return { success: true, data: { workoutId: data.id } }
}

/**
 * Finds the spelling this athlete already uses, so "bench press" joins the
 * "Bench Press" history (PRs key on exact name), and the muscle group of its most
 * recent logged use. A failed lookup keeps the set with the name as typed.
 */
async function lookupMovement(
    supabase: Supabase,
    userId: string,
    name: string,
): Promise<{ name: string; muscleGroup: string | null }> {
    const { data, error } = await supabase
        .from('exercise_sets')
        .select('exercise_name, muscle_group')
        .eq('user_id', userId)
        .ilike('exercise_name', escapeIlike(name))
        .not('logged_at', 'is', null)
        .order('logged_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) {
        console.error('[addBlankSet] movement lookup failed', error)
        return { name, muscleGroup: null }
    }
    return { name: data?.exercise_name ?? name, muscleGroup: data?.muscle_group ?? null }
}

export async function addBlankSet(input: AddBlankSetInput): Promise<ActionResult<ExerciseSet>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const invalid = validateSetInput(input)
    if (invalid) return { success: false, error: invalid }

    const open = await loadOpenBlank(supabase, userId, input.workoutId)
    if (!open.ok) return { success: false, error: open.error }

    if (open.scheduledDate !== input.localDate) {
        const dateErr = await dateEmptySession(supabase, userId, input.workoutId, input.localDate)
        if (dateErr) return { success: false, error: dateErr }
    }

    const movement = await lookupMovement(supabase, userId, normalizeMovementName(input.exerciseName))

    const { data: lastSet, error: lastErr } = await supabase
        .from('exercise_sets')
        .select('set_number')
        .eq('workout_id', input.workoutId)
        .eq('user_id', userId)
        .eq('exercise_name', movement.name)
        .order('set_number', { ascending: false })
        .limit(1)
        .maybeSingle()
    if (lastErr) return { success: false, error: lastErr.message }

    const isPr = await isWeightPR(supabase, userId, movement.name, input.actualWeightKg)

    const { data: inserted, error: insertErr } = await supabase
        .from('exercise_sets')
        .insert({
            id: input.clientSetId,
            workout_id: input.workoutId,
            user_id: userId,
            exercise_name: movement.name,
            muscle_group: movement.muscleGroup,
            set_number: (lastSet?.set_number ?? 0) + 1,
            actual_reps: input.actualReps,
            actual_weight_kg: input.actualWeightKg,
            rir_actual: input.rirActual,
            is_pr: isPr,
            logged_at: new Date().toISOString(),
        })
        .select()
        .single()

    if (insertErr?.code === UNIQUE_VIOLATION) {
        // The earlier attempt reached the database and only its response was lost.
        const { data: existing, error: readErr } = await supabase
            .from('exercise_sets')
            .select('*')
            .eq('id', input.clientSetId)
            .eq('user_id', userId)
            .single()
        if (readErr || !existing) {
            return { success: false, error: readErr?.message ?? 'Could not confirm the set' }
        }
        return { success: true, data: existing }
    }
    if (insertErr || !inserted) {
        return { success: false, error: insertErr?.message ?? 'Could not save the set' }
    }
    return { success: true, data: inserted }
}

export async function deleteBlankSet(
    workoutId: string,
    setId: string,
): Promise<ActionResult<null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const open = await loadOpenBlank(supabase, userId, workoutId)
    if (!open.ok) return { success: false, error: open.error }

    const { error } = await supabase
        .from('exercise_sets')
        .delete()
        .eq('id', setId)
        .eq('workout_id', workoutId)
        .eq('user_id', userId)

    if (error) return { success: false, error: error.message }
    return { success: true, data: null }
}

/**
 * Saves the session as complete. A second call (double tap, retry) changes nothing.
 * The summary and any max prompt belong to /session/[id]; see blank-session.view.ts.
 */
export async function endBlankSession(
    workoutId: string,
): Promise<ActionResult<null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const { data: workout, error: readErr } = await supabase
        .from('workouts')
        .select('*, exercise_sets (*)')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (readErr) return { success: false, error: readErr.message }
    if (!workout || workout.source !== 'blank') {
        return { success: false, error: 'Blank session not found' }
    }
    if (workout.is_completed) return { success: true, data: null }

    const sets = (workout.exercise_sets ?? []) as ExerciseSet[]
    const logged = sets.filter(s => s.actual_reps != null && s.logged_at != null)
    if (logged.length === 0) {
        return { success: false, error: 'No sets logged. Add a set, or discard this session.' }
    }

    const completion = computeBlankCompletion({
        scheduledDate: workout.scheduled_date,
        setLoggedAts: logged.map(s => s.logged_at as string),
    })

    const { error: updateErr } = await supabase
        .from('workouts')
        .update({
            is_completed: true,
            completed_at: completion.completedAtIso,
            completed_date: completion.completedDate,
            actual_duration_minutes: completion.durationMinutes,
        })
        .eq('id', workoutId)
        .eq('user_id', userId)
        .eq('source', 'blank')
        .eq('is_completed', false)
    if (updateErr) return { success: false, error: updateErr.message }

    revalidatePath('/dashboard')
    revalidatePath('/data')
    return { success: true, data: null }
}

/**
 * Deletes an open blank session. A finished one is history and cannot be discarded.
 * No revalidatePath: it would re-render the current page, now a deleted workout, in the
 * response. The client navigates away, and /dashboard is dynamic so that fetch is fresh.
 */
export async function discardBlankSession(workoutId: string): Promise<ActionResult<null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const open = await loadOpenBlank(supabase, userId, workoutId)
    if (!open.ok) return { success: false, error: open.error }

    const { error: setsErr } = await supabase
        .from('exercise_sets')
        .delete()
        .eq('workout_id', workoutId)
        .eq('user_id', userId)
    if (setsErr) return { success: false, error: setsErr.message }

    const { error } = await supabase
        .from('workouts')
        .delete()
        .eq('id', workoutId)
        .eq('user_id', userId)
        .eq('source', 'blank')
        .eq('is_completed', false)
    if (error) return { success: false, error: error.message }
    return { success: true, data: null }
}

/** The athlete's distinct movements, most recent first. Case variants collapse to one. */
export async function getMovementSuggestions(): Promise<ActionResult<MovementSuggestion[]>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }

    // 1000 is PostgREST's default row cap; roughly the last 50 sessions of sets.
    const { data, error } = await auth.supabase
        .from('exercise_sets')
        .select('exercise_name, muscle_group')
        .eq('user_id', auth.userId)
        .not('actual_reps', 'is', null)
        .not('logged_at', 'is', null)
        .order('logged_at', { ascending: false })
        .limit(1000)

    if (error) return { success: false, error: error.message }

    const seen = new Set<string>()
    const suggestions: MovementSuggestion[] = []
    for (const row of data ?? []) {
        const key = row.exercise_name.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        suggestions.push({ name: row.exercise_name, muscleGroup: row.muscle_group })
    }
    return { success: true, data: suggestions }
}

/** Current maxes, for the prompt on a finished session. */
export async function getCurrentMaxes(): Promise<ActionResult<CurrentMaxes>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }

    const { data, error } = await auth.supabase
        .from('profiles')
        .select('training_maxes')
        .eq('id', auth.userId)
        .maybeSingle()

    if (error) return { success: false, error: error.message }
    return { success: true, data: (data?.training_maxes ?? {}) as CurrentMaxes }
}

/**
 * The only path from a blank session to a training max, reached only when the
 * athlete taps accept. `intervention_response` is the existing source for an
 * athlete-confirmed change.
 */
export async function acceptMaxChange(
    exercise: string,
    trainingMaxKg: number,
): Promise<ActionResult<TrainingMaxEntry>> {
    if (!Number.isFinite(trainingMaxKg) || trainingMaxKg <= 0) {
        return { success: false, error: 'Invalid training max' }
    }
    try {
        const entry = await setTrainingMax({ exercise, trainingMaxKg, source: 'intervention_response' })
        if (!entry) return { success: false, error: `${exercise} does not carry a training max` }
        revalidatePath('/dashboard')
        return { success: true, data: entry }
    } catch (err) {
        console.error('[acceptMaxChange]', err)
        return { success: false, error: 'Could not update the training max' }
    }
}
