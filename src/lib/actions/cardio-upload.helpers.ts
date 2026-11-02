/**
 * Sync helpers for cardio-upload.actions.ts. Pure row-building and the size limit
 * that the client and server both enforce.
 */

import type { ParsedActivity } from '@/lib/ingestion/fit-import'

/**
 * Below next.config's 4mb bodySizeLimit, which also has to fit the multipart
 * envelope. Over the Next limit the action never runs, so the client checks this
 * first to show a clear message rather than a framework error.
 */
export const MAX_FIT_BYTES = 3.9 * 1024 * 1024

export const OVERSIZE_MESSAGE = 'That file is over 3.9 MB. A single activity .fit or .zip is normally under 1 MB.'

/** duration_minutes is NUMERIC(6,2), avg_pace NUMERIC(7,2). */
const MIN_DISTANCE_FOR_PACE_KM = 0.1

/** No intensity is inferred from a file; ZONE_2 here would be a made-up claim. */
export const UPLOADED_CARDIO_TYPE = 'UNCLASSIFIED'

export type UploadResult =
    | { success: true; data: { workoutId: string; summary: ActivitySummary } }
    | { success: false; error: string; existingWorkoutId?: string }

export interface ActivitySummary {
    name: string
    localDate: string
    durationMinutes: number
    distanceKm: number | null
    avgHeartRateBpm: number | null
    lapCount: number
}

const SPORT_NAMES: Record<string, string> = {
    running: 'Run',
    cycling: 'Ride',
    swimming: 'Swim',
    walking: 'Walk',
    hiking: 'Hike',
    rowing: 'Row',
    multisport: 'Multisport',
}

export function activityName(sport: string): string {
    return SPORT_NAMES[sport] ?? 'Cardio session'
}

export function buildCardioWorkoutRow(activity: ParsedActivity, userId: string) {
    return {
        user_id: userId,
        source: 'blank',
        microcycle_id: null,
        session_inventory_id: null,
        modality: 'CARDIO' as const,
        name: activityName(activity.sport),
        scheduled_date: activity.localDate,
        is_allocated: true,
        is_completed: true,
        completed_at: activity.endTimeIso,
        completed_date: activity.localDate,
        actual_duration_minutes: Math.max(1, Math.round(activity.durationSeconds / 60)),
    }
}

export function buildCardioLogRow(activity: ParsedActivity, userId: string, workoutId: string) {
    const paceable = activity.distanceKm != null && activity.distanceKm >= MIN_DISTANCE_FOR_PACE_KM
    return {
        workout_id: workoutId,
        user_id: userId,
        cardio_type: UPLOADED_CARDIO_TYPE,
        duration_minutes: Math.round((activity.durationSeconds / 60) * 100) / 100,
        distance_km: activity.distanceKm,
        avg_pace_sec_per_km: paceable
            ? Math.round((activity.durationSeconds / activity.distanceKm!) * 100) / 100
            : null,
        avg_heart_rate_bpm: activity.avgHeartRateBpm,
        max_heart_rate_bpm: activity.maxHeartRateBpm,
        calories_burned: activity.calories,
        device_source: 'garmin_fit',
        source_file_id: activity.fileId,
        raw_data_json: {
            sport: activity.sport,
            sub_sport: activity.subSport,
            laps: activity.laps,
            hr_zones: activity.hrZones,
            hr_series: activity.hrSeries,
        },
        logged_at: activity.endTimeIso,
    }
}

export function summarizeActivity(activity: ParsedActivity): ActivitySummary {
    return {
        name: activityName(activity.sport),
        localDate: activity.localDate,
        durationMinutes: Math.max(1, Math.round(activity.durationSeconds / 60)),
        distanceKm: activity.distanceKm,
        avgHeartRateBpm: activity.avgHeartRateBpm,
        lapCount: activity.laps.length,
    }
}
