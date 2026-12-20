'use server'

import type { ActionResult } from '@/lib/types/training.types'
import { addDays, mondayOf } from '@/lib/train/dates'
import { runSignedIn } from './train-db.helpers'
import type { GarminDashboard } from './garmin.helpers'

const FAILED = 'Garmin could not be read.'

// Named, one literal, so the rows type as GarminDailyRow without a cast.
// prettier-ignore
const DAILY_COLUMNS = 'user_id, date, sleep_total_min, sleep_deep_min, sleep_rem_min, sleep_light_min, sleep_awake_min, sleep_score, sleep_need_min, hrv_overnight_avg, hrv_morning_status, hrv_weekly_avg, hrv_baseline_low, hrv_baseline_high, resting_hr, body_battery_start, body_battery_end, body_battery_min, body_battery_max, body_battery_latest, stress_avg, steps, active_kcal, pulled_at'

/** Readiness rows and this week's activities. The caller shows nothing on failure, so it never blocks the dashboard. */
export async function getGarminDashboard(today: string): Promise<ActionResult<GarminDashboard>> {
    return runSignedIn(FAILED, async ({ supabase, userId }) => {
        // start_local has no zone, so the week is bounded by local day strings.
        const monday = mondayOf(today)
        const tomorrow = addDays(today, 1)

        const [run, daily, acts] = await Promise.all([
            supabase.from('garmin_pull_runs').select('finished_at')
                .eq('user_id', userId).eq('status', 'ok').not('finished_at', 'is', null)
                .order('finished_at', { ascending: false }).limit(1),
            supabase.from('garmin_daily').select(DAILY_COLUMNS)
                .eq('user_id', userId).gte('date', addDays(today, -8)).lte('date', today)
                .order('date', { ascending: true }),
            supabase.from('garmin_activities')
                .select('id, type_key, start_local, duration_s, avg_hr, training_load, workout_id')
                .eq('user_id', userId).gte('start_local', monday).lt('start_local', tomorrow)
                .order('start_local', { ascending: false }),
        ])
        const failure = run.error ?? daily.error ?? acts.error
        if (failure) throw new Error(failure.message)

        const rows = acts.data ?? []
        const ids = [...new Set(rows.flatMap(a => (a.workout_id ? [a.workout_id] : [])))]
        const names = new Map<string, string>()
        if (ids.length > 0) {
            const { data, error } = await supabase.from('workouts').select('id, name').in('id', ids)
            if (error) throw new Error(error.message)
            for (const w of data ?? []) names.set(w.id, w.name ?? '')
        }

        return {
            success: true,
            data: {
                lastOkAt: run.data?.[0]?.finished_at ?? null,
                daily: daily.data ?? [],
                week: rows.map(({ workout_id, ...a }) => ({
                    ...a,
                    session: workout_id ? { workoutId: workout_id, name: names.get(workout_id) ?? '' } : null,
                })),
            },
        }
    })
}
