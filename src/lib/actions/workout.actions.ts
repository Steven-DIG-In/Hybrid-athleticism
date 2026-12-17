'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import type {
    ActionResult,
    TodayViewData,
    DashboardData,
    WorkoutWithSets,
    WeekViewSession,
    WeekViewSessionStatus,
} from '@/lib/types/training.types'
import type { SessionInventory } from '@/lib/types/inventory.types'
import type { Workout } from '@/lib/types/database.types'
import { generatePerformanceDeltas } from '@/lib/actions/performance-deltas.actions'
import { advanceBlockPointer } from './block-pointer.actions'
import { recalibrateFromTopSet } from './recalibrate-from-top-set.actions'
import { selectStaleSessions, type StaleCandidate } from '@/lib/analytics/stale-sessions'
import type { RecalibrationSummaryEntry } from './recalibrate-from-top-set.actions'
import { fireBlockEndInterventions } from '@/lib/interventions/block-end-trigger'
import { evaluateAndFirePattern } from '@/lib/interventions/rolling-pattern-trigger'
import { trainRefusal } from './train-isolation.helpers'
import { modalityToCoachDomain } from '@/lib/analytics/shared/coach-domain'

/**
 * Get today's scheduled workout with all its sets/exercises.
 * Returns null if no workout is scheduled for today.
 */
export async function getTodaysWorkout(): Promise<ActionResult<TodayViewData>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    const today = new Date().toISOString().split('T')[0]  // YYYY-MM-DD

    // Fetch today's workout with its sets
    const { data: workout, error: workoutError } = await supabase
        .from('workouts')
        .select(`
      *,
      exercise_sets (
        *
      )
    `)
        .eq('user_id', user.id)
        .eq('scheduled_date', today)
        // A Train session scheduled today is not the old planner's session for today.
        .neq('source', 'train')
        .order('set_number', { referencedTable: 'exercise_sets', ascending: true })
        .maybeSingle()

    if (workoutError) {
        return { success: false, error: workoutError.message }
    }

    // Fetch the current microcycle (week) for context display
    const { data: currentWeek } = await supabase
        .from('microcycles')
        .select('*')
        .eq('user_id', user.id)
        .lte('start_date', today)
        .gte('end_date', today)
        .maybeSingle()

    // Fetch the active mesocycle
    const { data: currentMesocycle } = await supabase
        .from('mesocycles')
        .select('*')
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle()

    // Check for any unreviewed AI coach interventions
    const { count: interventionCount } = await supabase
        .from('ai_coach_interventions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('presented_to_user', false)

    return {
        success: true,
        data: {
            workout: workout as WorkoutWithSets | null,
            currentWeek: currentWeek ?? null,
            currentMesocycle: currentMesocycle ?? null,
            hasUnreviewedIntervention: (interventionCount ?? 0) > 0,
        },
    }
}

/**
 * Get a specific workout with all its sets, ordered by set_number.
 */
export async function getWorkoutById(workoutId: string): Promise<ActionResult<WorkoutWithSets>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    const { data: workout, error } = await supabase
        .from('workouts')
        .select(`
      *,
      exercise_sets (
        *
      )
    `)
        .eq('id', workoutId)
        .eq('user_id', user.id)
        .order('set_number', { referencedTable: 'exercise_sets', ascending: true })
        .single()

    if (error) {
        return { success: false, error: error.message }
    }

    return { success: true, data: workout as WorkoutWithSets }
}

/**
 * Mark a workout as complete and record the actual duration.
 */
export interface ConditioningResultInput {
    workoutFormat: string
    isRx: boolean
    resultTimeSeconds?: number
    resultRounds?: number
    resultPartialReps?: number
    resultCompleted?: boolean
    perceivedEffortRpe?: number
    modifications?: string
    athleteNotes?: string
}

export async function completeWorkout(
    workoutId: string,
    actualDurationMinutes: number,
    conditioningResult?: ConditioningResultInput,
    /**
     * When the athlete actually did the session, for logging a workout after
     * the fact. `iso` is the full timestamp; `localDate` is the athlete's
     * local calendar day for that moment (the client knows the timezone, the
     * server does not). Omitted = completed right now.
     */
    completedAt?: { iso: string; localDate: string }
): Promise<ActionResult<Workout>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    if (completedAt) {
        const picked = Date.parse(completedAt.iso)
        // 5-minute slack absorbs client/server clock skew
        if (Number.isNaN(picked) || picked > Date.now() + 5 * 60 * 1000) {
            return { success: false, error: 'Completion time cannot be in the future' }
        }
    }

    const completedAtIso = completedAt?.iso ?? new Date().toISOString()

    const refusal = await trainRefusal(supabase, user.id, workoutId)
    if (refusal) return { success: false, error: refusal }

    const { data: workout, error } = await supabase
        .from('workouts')
        .update({
            is_completed: true,
            completed_at: completedAtIso,
            actual_duration_minutes: actualDurationMinutes,
        })
        .eq('id', workoutId)
        .eq('user_id', user.id)
        .select()
        .single()

    if (error) {
        return { success: false, error: error.message }
    }

    // Persist conditioning result if provided
    if (conditioningResult) {
        const { error: condError } = await supabase
            .from('conditioning_logs')
            .insert({
                workout_id: workoutId,
                user_id: user.id,
                workout_format: conditioningResult.workoutFormat,
                is_rx: conditioningResult.isRx,
                result_time_seconds: conditioningResult.resultTimeSeconds ?? null,
                result_rounds: conditioningResult.resultRounds ?? null,
                result_partial_reps: conditioningResult.resultPartialReps ?? null,
                result_completed: conditioningResult.resultCompleted ?? null,
                perceived_effort_rpe: conditioningResult.perceivedEffortRpe ?? null,
                modifications: conditioningResult.modifications ?? null,
                athlete_notes: conditioningResult.athleteNotes ?? null,
                logged_at: completedAtIso,
            })

        if (condError) {
            console.error('[completeWorkout] conditioning log error:', condError)
            // Don't fail the whole completion — workout is already marked done
        }
    }

    // Performance delta generation is needed before the rolling-pattern trigger
    // can detect a pattern that includes this workout. Capture the promise here
    // and await it later in the pattern hook. The `.catch` keeps delta errors
    // from rejecting the promise, so the pattern hook's `await` never throws.
    const deltaPromise: Promise<unknown> = workout.session_inventory_id
        ? generatePerformanceDeltas(workout.session_inventory_id, user.id).catch((err) => {
            console.error('[completeWorkout] performance delta generation failed:', err)
        })
        : Promise.resolve()

    // Bug #4/#5 fix: set completed_date so load-scoring aggregates correctly.
    // Backdated completions use the athlete's local day for the picked moment.
    const completedDate = completedAt?.localDate ?? new Date().toISOString().slice(0, 10)
    await supabase
        .from('workouts')
        .update({ completed_date: completedDate })
        .eq('id', workoutId)
        .eq('user_id', user.id)

    // State transition: session_inventory → 'completed', then advance block_pointer.
    if (workout.session_inventory_id) {
        const { data: inventory, error: invReadErr } = await supabase
            .from('session_inventory')
            .select('id, mesocycle_id, week_number')
            .eq('id', workout.session_inventory_id)
            .eq('user_id', user.id)
            .maybeSingle()

        if (invReadErr) {
            console.error('[completeWorkout] failed to read session_inventory for state transition', invReadErr)
        } else if (inventory) {
            const { error: invUpdateErr } = await supabase
                .from('session_inventory')
                .update({ status: 'completed', completed_at: completedAtIso })
                .eq('id', inventory.id)
                .eq('user_id', user.id)
            if (invUpdateErr) {
                console.error('[completeWorkout] failed to transition session_inventory', invUpdateErr)
            }

            // Advance block pointer. Any error here is logged — athlete's workout
            // completion must not fail because of pointer math.
            try {
                await advanceBlockPointer(inventory.mesocycle_id, inventory.week_number)
            } catch (err) {
                console.error('[completeWorkout] failed to advance block_pointer', err)
            }

            // Block-end intervention hook: fires once when the last pending/active session
            // in this (mesocycle_id, week_number) transitions out of pending/active. Runs
            // after session_inventory update so the count reflects the just-completed row.
            try {
                const { count: remaining, error: countErr } = await supabase
                    .from('session_inventory')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', user.id)
                    .eq('mesocycle_id', inventory.mesocycle_id)
                    .eq('week_number', inventory.week_number)
                    .in('status', ['pending', 'active'])

                if (countErr) {
                    console.error('[completeWorkout] block-end: failed to count remaining sessions', countErr)
                } else if (remaining === 0) {
                    const { data: microcycle, error: mcErr } = await supabase
                        .from('microcycles')
                        .select('id')
                        .eq('user_id', user.id)
                        .eq('mesocycle_id', inventory.mesocycle_id)
                        .eq('week_number', inventory.week_number)
                        .maybeSingle()

                    if (mcErr) {
                        console.error('[completeWorkout] block-end: failed to fetch microcycle', mcErr)
                    } else if (microcycle) {
                        // Idempotency guard: suppress block-end if it already fired for this microcycle.
                        // Prevents duplicate interventions on workout re-completion (double-click, retry).
                        const { count: existingCount, error: existingErr } = await supabase
                            .from('ai_coach_interventions')
                            .select('id', { count: 'exact', head: true })
                            .eq('user_id', user.id)
                            .eq('microcycle_id', microcycle.id)
                            .eq('trigger_type', 'block_end')

                        if (existingErr) {
                            console.error('[completeWorkout] block-end: failed to check existing interventions', existingErr)
                        } else if (existingCount && existingCount > 0) {
                            // Already fired for this microcycle — skip silently.
                        } else {
                            await fireBlockEndInterventions(
                                user.id,
                                inventory.mesocycle_id,
                                inventory.week_number,
                                microcycle.id,
                            )
                        }
                    } else {
                        console.warn(
                            '[completeWorkout] block-end: microcycle row missing for',
                            { mesocycleId: inventory.mesocycle_id, weekNumber: inventory.week_number },
                        )
                    }
                    // If microcycle row not found for this (mesocycle, week), silently skip —
                    // likely a seed-data gap; the block still analytically "completes" without
                    // a matching microcycle row to persist the intervention against.
                }
            } catch (err) {
                console.error('[completeWorkout] block-end hook failed', err)
            }

            // Rolling-pattern intervention hook: evaluates the most recent 5 deltas for
            // this coach and may fire a `rolling_pattern` intervention if 3 consecutive
            // same-direction >10% deltas are detected and the 7-day cooldown has cleared.
            // Awaits the delta promise so the current workout's delta is visible to the
            // pattern detector. Any failure is logged and does not fail the completion.
            try {
                await deltaPromise
                const coach = modalityToCoachDomain(workout.modality)
                if (!coach) {
                    // Unknown modality — skip pattern evaluation. Unusual but non-fatal.
                    console.warn('[completeWorkout] rolling-pattern: unmapped modality', workout.modality)
                } else {
                    const { data: microcycleForPattern } = await supabase
                        .from('microcycles')
                        .select('id')
                        .eq('user_id', user.id)
                        .eq('mesocycle_id', inventory.mesocycle_id)
                        .eq('week_number', inventory.week_number)
                        .maybeSingle()
                    if (microcycleForPattern) {
                        await evaluateAndFirePattern(user.id, coach, microcycleForPattern.id)
                    }
                    // Missing microcycle — silently skip (block-end hook already logs this case).
                }
            } catch (err) {
                console.error('[completeWorkout] rolling-pattern hook failed', err)
            }
        }
    }

    // Awaited (was fire-and-forget) so the session-close summary can report the
    // new estimated 1RM. Still non-fatal: a recalibration failure must never
    // block the athlete from finishing a session.
    let recalibration: RecalibrationSummaryEntry[] = []
    try {
        recalibration = await recalibrateFromTopSet(workoutId)
    } catch (err) {
        console.error('[completeWorkout] recalibration failed:', err)
    }

    revalidatePath('/dashboard')
    revalidatePath('/workout')
    return { success: true, data: { ...workout, recalibration } }
}

/**
 * Swap an exercise within a workout (respects the user's equipment constraints on the UI side).
 * Updates all sets in the workout for the old exercise name.
 */
export async function swapExercise(
    workoutId: string,
    fromExerciseName: string,
    toExerciseName: string,
    muscleGroup?: string
): Promise<ActionResult<{ updatedCount: number }>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    const refusal = await trainRefusal(supabase, user.id, workoutId)
    if (refusal) return { success: false, error: refusal }

    const updatePayload: Record<string, unknown> = { exercise_name: toExerciseName }
    if (muscleGroup) updatePayload.muscle_group = muscleGroup

    const { data, error } = await supabase
        .from('exercise_sets')
        .update(updatePayload)
        .eq('workout_id', workoutId)
        .eq('user_id', user.id)
        .eq('exercise_name', fromExerciseName)
        .select('id')

    if (error) {
        return { success: false, error: error.message }
    }

    revalidatePath('/workout')
    return { success: true, data: { updatedCount: data.length } }
}

/**
 * Get workout history for a specific exercise (for the "historical data" panel during logging).
 */
export async function getExerciseHistory(
    exerciseName: string,
    limit = 5
): Promise<ActionResult<Workout[]>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    // Get the last N workouts that contained this exercise
    const { data, error } = await supabase
        .from('exercise_sets')
        .select(`
      actual_reps,
      actual_weight_kg,
      rir_actual,
      rpe_actual,
      is_pr,
      logged_at,
      workouts!inner (
        scheduled_date
      )
    `)
        .eq('user_id', user.id)
        .eq('exercise_name', exerciseName)
        .not('actual_reps', 'is', null)
        .order('logged_at', { ascending: false })
        .limit(limit * 5)  // Fetch extra to account for multiple sets per session

    if (error) {
        return { success: false, error: error.message }
    }

    return { success: true, data: data as unknown as Workout[] }
}

// ─── Dashboard Session Pool Data ────────────────────────────────────────────

/**
 * Fetch the full weekly session pool for the dashboard.
 * Returns all workouts for the current microcycle (week) with their sets,
 * plus mesocycle context and completion status.
 */
export async function getDashboardData(weekNumber?: number): Promise<ActionResult<DashboardData>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    const today = new Date().toISOString().split('T')[0]

    // Fetch profile for name, goal context, equipment, and preferences
    const { data: profile } = await supabase
        .from('profiles')
        .select('display_name, goal_archetype, equipment_list, endurance_modality_preferences, conditioning_style_preferences')
        .eq('id', user.id)
        .maybeSingle()

    // Fetch the active mesocycle
    const { data: currentMesocycle } = await supabase
        .from('mesocycles')
        .select('*')
        .eq('user_id', user.id)
        .eq('is_active', true)
        .maybeSingle()

    // Fetch the target microcycle (week)
    // If weekNumber is provided, show that specific week. Otherwise, find the nearest.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let currentWeek: any = null

    if (currentMesocycle) {
        if (weekNumber) {
            const { data: requestedWeek } = await supabase
                .from('microcycles')
                .select('*')
                .eq('mesocycle_id', currentMesocycle.id)
                .eq('user_id', user.id)
                .eq('week_number', weekNumber)
                .maybeSingle()

            currentWeek = requestedWeek
        }

        if (!currentWeek) {
            // Default: find the week containing today or the nearest upcoming one
            const { data: exactWeek } = await supabase
                .from('microcycles')
                .select('*')
                .eq('mesocycle_id', currentMesocycle.id)
                .eq('user_id', user.id)
                .lte('start_date', today)
                .gte('end_date', today)
                .maybeSingle()

            if (exactWeek) {
                currentWeek = exactWeek
            } else {
                // No week contains today — the athlete is between weeks or has
                // been away. `block_pointer` is the app's own record of where
                // they actually are, so trust it before falling back to calendar
                // guesses. Without this the dashboard lands on the last week of
                // the block after any extended break.
                const { data: pointer } = await supabase
                    .from('block_pointer')
                    .select('week_number')
                    .eq('user_id', user.id)
                    .eq('mesocycle_id', currentMesocycle.id)
                    .order('week_number', { ascending: false })
                    .limit(1)
                    .maybeSingle()

                if (pointer?.week_number) {
                    const { data: pointerWeek } = await supabase
                        .from('microcycles')
                        .select('*')
                        .eq('mesocycle_id', currentMesocycle.id)
                        .eq('user_id', user.id)
                        .eq('week_number', pointer.week_number)
                        .maybeSingle()
                    if (pointerWeek) currentWeek = pointerWeek
                }
            }

            if (!currentWeek) {
                const { data: nextWeek } = await supabase
                    .from('microcycles')
                    .select('*')
                    .eq('mesocycle_id', currentMesocycle.id)
                    .eq('user_id', user.id)
                    .gte('start_date', today)
                    .order('start_date', { ascending: true })
                    .limit(1)
                    .maybeSingle()

                if (nextWeek) {
                    currentWeek = nextWeek
                } else {
                    const { data: lastWeek } = await supabase
                        .from('microcycles')
                        .select('*')
                        .eq('mesocycle_id', currentMesocycle.id)
                        .eq('user_id', user.id)
                        .order('start_date', { ascending: false })
                        .limit(1)
                        .maybeSingle()

                    currentWeek = lastWeek
                }
            }
        }
    }

    // Counts driving the close-block CTA + nudge banner conditions.
    let completedSessionCount = 0
    let allSessionsResolved = false
    if (currentMesocycle) {
        const [{ count: completed }, { count: pendingActive }] = await Promise.all([
            supabase.from('session_inventory')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', user.id)
                .eq('mesocycle_id', currentMesocycle.id)
                .eq('status', 'completed'),
            supabase.from('session_inventory')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', user.id)
                .eq('mesocycle_id', currentMesocycle.id)
                .in('status', ['pending', 'active']),
        ])
        completedSessionCount = completed ?? 0
        allSessionsResolved = (pendingActive ?? 0) === 0
    }

    // Fetch all workouts for this microcycle with their exercise sets.
    // Filter out orphan workouts (no inventory link, not completed) — these are
    // leftovers from partial generations and would otherwise pollute the week
    // view with sessions that have placeholder scheduled_date = microcycle.start_date.
    let sessionPool: WorkoutWithSets[] = []
    if (currentWeek) {
        const { data: workouts } = await supabase
            .from('workouts')
            .select(`
                *,
                exercise_sets (*)
            `)
            .eq('microcycle_id', (currentWeek as { id: string }).id)
            .eq('user_id', user.id)
            .or('session_inventory_id.not.is.null,is_completed.eq.true')
            .order('scheduled_date', { ascending: true })

        sessionPool = (workouts ?? []) as WorkoutWithSets[]
        console.log('[getDashboardData] Fetched session pool:', sessionPool.length, 'workouts')
    }

    // Fetch ALL workouts across the entire mesocycle for the calendar view
    let allWorkouts: WorkoutWithSets[] = []
    let mesocycleStartDate: string | null = null
    let mesocycleEndDate: string | null = null
    if (currentMesocycle) {
        // Get all microcycles for date range
        const { data: allMicrocycles } = await supabase
            .from('microcycles')
            .select('id, start_date, end_date')
            .eq('mesocycle_id', currentMesocycle.id)
            .eq('user_id', user.id)
            .order('week_number', { ascending: true })

        if (allMicrocycles && allMicrocycles.length > 0) {
            mesocycleStartDate = allMicrocycles[0].start_date
            mesocycleEndDate = allMicrocycles[allMicrocycles.length - 1].end_date

            const microcycleIds = allMicrocycles.map(m => m.id)
            const { data: allWk } = await supabase
                .from('workouts')
                .select(`
                    *,
                    exercise_sets (*)
                `)
                .in('microcycle_id', microcycleIds)
                .eq('user_id', user.id)
                .or('session_inventory_id.not.is.null,is_completed.eq.true')
                .order('scheduled_date', { ascending: true })

            allWorkouts = (allWk ?? []) as WorkoutWithSets[]
        }
    }

    // Fetch allocated sessions for current week (training-day based)
    let trainingDays: DashboardData['trainingDays'] = []
    if (currentMesocycle && currentWeek) {
        const currentWeekNumber = (currentWeek as { week_number: number }).week_number
        const { data: inventorySessions } = await supabase
            .from('session_inventory')
            .select('*')
            .eq('mesocycle_id', currentMesocycle.id)
            .eq('week_number', currentWeekNumber)
            .not('training_day', 'is', null)
            .order('training_day', { ascending: true })
            .order('session_slot', { ascending: true })

        if (inventorySessions && inventorySessions.length > 0) {
            // Group by training_day
            const dayMap = new Map<number, SessionInventory[]>()
            for (const session of inventorySessions) {
                const day = session.training_day as number
                if (!dayMap.has(day)) dayMap.set(day, [])
                dayMap.get(day)!.push(session as SessionInventory)
            }

            trainingDays = Array.from(dayMap.entries())
                .sort(([a], [b]) => a - b)
                .map(([dayNumber, sessions]) => ({
                    dayNumber,
                    sessions,
                    // Keyed off canonical `status` — `completed_at` was not stamped
                    // before 2026-07-26, so older completed rows have it null.
                    isComplete: sessions.every(s => s.status === 'completed'),
                }))
        }
    }

    // Fetch flattened WeekView-shape rows for the active week (for <WeekViewClient />).
    // Only sessions with a scheduled_date are included — unscheduled rows live in the
    // inventory sidebar.
    let weekViewSessions: WeekViewSession[] = []
    if (currentMesocycle && currentWeek) {
        const currentWeekNumber = (currentWeek as { week_number: number }).week_number
        const { data: weekSessions } = await supabase
            .from('session_inventory')
            .select(`
                id, training_day, session_slot, scheduled_date, status, modality,
                name, estimated_duration_minutes,
                workouts (id)
            `)
            .eq('user_id', user.id)
            .eq('mesocycle_id', currentMesocycle.id)
            .eq('week_number', currentWeekNumber)
            .not('scheduled_date', 'is', null)

        weekViewSessions = ((weekSessions ?? []) as Array<{
            id: string
            training_day: number | null
            session_slot: number | null
            scheduled_date: string | null
            status: string | null
            modality: string | null
            name: string | null
            estimated_duration_minutes: number | null
            workouts: Array<{ id: string }> | null
        }>)
            .filter(row => row.training_day !== null)
            .map(row => ({
                id: row.id,
                training_day: row.training_day as number,
                session_slot: row.session_slot,
                scheduled_date: row.scheduled_date,
                status: (row.status ?? 'pending') as WeekViewSessionStatus,
                modality: row.modality ?? 'LIFTING',
                name: row.name ?? 'Session',
                workout_id: row.workouts?.[0]?.id ?? null,
                estimated_duration_minutes: row.estimated_duration_minutes,
            }))
    }

    // Sessions left behind in weeks the athlete has already moved past. Read
    // checked rather than `?? []`-defaulted: a failed query must not be
    // indistinguishable from a clear backlog, which is how this class of bug
    // stays invisible.
    let staleSessions: StaleCandidate[] = []
    if (currentMesocycle && currentWeek) {
        const currentWeekNumber = (currentWeek as { week_number: number }).week_number
        const { data: earlierSessions, error: staleErr } = await supabase
            .from('session_inventory')
            .select('id, name, modality, week_number, training_day, status')
            .eq('user_id', user.id)
            .eq('mesocycle_id', currentMesocycle.id)
            .lt('week_number', currentWeekNumber)
            .eq('status', 'pending')

        if (staleErr) {
            console.error('[getDashboardData] stale-session query failed', staleErr)
        } else {
            staleSessions = selectStaleSessions(
                (earlierSessions ?? []).map(r => ({
                    id: r.id,
                    name: r.name ?? 'Session',
                    modality: r.modality ?? 'LIFTING',
                    weekNumber: r.week_number,
                    trainingDay: r.training_day,
                    status: r.status ?? 'pending',
                })),
                currentWeekNumber,
            )
        }
    }

    const completedCount = sessionPool.filter(w => w.is_completed).length
    const totalCount = sessionPool.length

    // Check for unreviewed AI interventions
    const { count: interventionCount } = await supabase
        .from('ai_coach_interventions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('presented_to_user', false)

    // Check if the previous week was a deload (for post-deload benchmark suggestion)
    let previousWeekIsDeload = false
    if (currentWeek && currentMesocycle) {
        const prevWeekNumber = (currentWeek as { week_number: number }).week_number - 1
        if (prevWeekNumber >= 1) {
            const { data: prevMicrocycle } = await supabase
                .from('microcycles')
                .select('is_deload')
                .eq('mesocycle_id', currentMesocycle.id)
                .eq('week_number', prevWeekNumber)
                .eq('user_id', user.id)
                .maybeSingle()

            previousWeekIsDeload = prevMicrocycle?.is_deload ?? false
        }
    }

    return {
        success: true,
        data: {
            currentMesocycle: currentMesocycle ?? null,
            currentWeek: currentWeek as DashboardData['currentWeek'],
            sessionPool,
            allWorkouts,
            completedCount,
            totalCount,
            totalWeeks: currentMesocycle?.week_count ?? 0,
            hasUnreviewedIntervention: (interventionCount ?? 0) > 0,
            weekHasWorkouts: totalCount > 0,
            hasUnallocatedSessions: sessionPool.some(w => !w.is_allocated),
            athleteName: profile?.display_name ?? null,
            goalArchetype: profile?.goal_archetype ?? null,
            equipmentList: profile?.equipment_list ?? [],
            endurancePreferences: profile?.endurance_modality_preferences ?? [],
            conditioningPreferences: profile?.conditioning_style_preferences ?? [],
            previousWeekIsDeload,
            mesocycleStartDate,
            mesocycleEndDate,
            trainingDays,
            weekViewSessions,
            staleSessions,
            completedSessionCount,
            allSessionsResolved,
        },
    }
}

// ─── Update Workout Date ──────────────────────────────────────────────────────

/**
 * Update the scheduled date of a workout.
 * Used when athletes drag sessions to different days on the calendar.
 */
export async function updateWorkoutDate(
    workoutId: string,
    newDate: string
): Promise<ActionResult<Workout>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    const refusal = await trainRefusal(supabase, user.id, workoutId)
    if (refusal) return { success: false, error: refusal }

    const { data: workout, error } = await supabase
        .from('workouts')
        .update({ scheduled_date: newDate, is_allocated: true })
        .eq('id', workoutId)
        .eq('user_id', user.id)
        .select()
        .single()

    if (error) {
        return { success: false, error: error.message }
    }

    revalidatePath('/dashboard')
    return { success: true, data: workout }
}

/**
 * Start a workout. Rebinds `scheduled_date` to today (so sessions started
 * off-plan anchor to the day the athlete actually trained) and transitions
 * the linked `session_inventory` row to `status = 'active'`.
 *
 * Does not update exercise_sets or start any timers — those live in the
 * workout logger. This is a lightweight state transition only.
 */
export async function startWorkout(workoutId: string): Promise<ActionResult<Workout>> {
    const supabase = await createClient()

    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
        return { success: false, error: 'Not authenticated' }
    }

    const today = new Date().toISOString().slice(0, 10)

    const refusal = await trainRefusal(supabase, user.id, workoutId)
    if (refusal) return { success: false, error: refusal }

    const { data: workout, error: updateErr } = await supabase
        .from('workouts')
        .update({ scheduled_date: today })
        .eq('id', workoutId)
        .eq('user_id', user.id)
        .select()
        .single()

    if (updateErr) {
        return { success: false, error: updateErr.message }
    }

    // Transition linked session_inventory row to 'active', if present.
    if (workout?.session_inventory_id) {
        const { error: invErr } = await supabase
            .from('session_inventory')
            .update({ status: 'active' })
            .eq('id', workout.session_inventory_id)
            .eq('user_id', user.id)
            .select()
            .single()

        if (invErr) {
            // Surface in logs but don't fail the start — the workout rebind succeeded.
            console.error('startWorkout: failed to transition session_inventory', invErr)
        }
    }

    revalidatePath('/dashboard')
    revalidatePath(`/workout/${workoutId}`)
    return { success: true, data: workout as Workout }
}
