'use server'

import type { ActionResult } from '@/lib/types/training.types'
import type { GarminDailyRow } from '@/lib/garmin/types'
import { addDays, mondayOf } from '@/lib/train/dates'
import { runSignedIn } from './train-db.helpers'
import type { GarminDashboard } from './garmin.helpers'

const FAILED = 'Garmin could not be read.'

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
            supabase.from('garmin_daily').select('*')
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
                daily: (daily.data ?? []) as unknown as GarminDailyRow[],
                week: rows.map(a => ({
                    id: a.id,
                    type_key: a.type_key,
                    start_local: a.start_local,
                    duration_s: a.duration_s,
                    avg_hr: a.avg_hr,
                    training_load: a.training_load,
                    session: a.workout_id ? { workoutId: a.workout_id, name: names.get(a.workout_id) ?? '' } : null,
                })),
            },
        }
    })
}
