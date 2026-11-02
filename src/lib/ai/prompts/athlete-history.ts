// Injury and recent-training rows are written once (onboarding) and read by
// every planner afterwards. Their descriptions are phrased in the present tense
// on the day they were written, so a prompt that renders them undated tells the
// coach a month-old "returning after 7 weeks off" is still true. These helpers
// date every row and flag recent training that has gone stale.

import { differenceInCalendarDays } from 'date-fns'
import type { AthleteInjury, RecentTrainingActivity } from '@/lib/types/database.types'

/** Recent training older than this is flagged as possibly out of date. */
export const RECENT_TRAINING_STALE_DAYS = 14

type InjuryRow = Pick<AthleteInjury, 'body_area' | 'severity' | 'description' | 'movements_to_avoid' | 'is_active'>
    & Partial<Pick<AthleteInjury, 'created_at'>>
type RecentTrainingRow = Pick<RecentTrainingActivity, 'modality' | 'frequency_per_week' | 'approximate_volume'>
    & Partial<Pick<RecentTrainingActivity, 'captured_at'>>

function daysAgo(iso: string, now: Date): number {
    return Math.max(0, differenceInCalendarDays(now, new Date(iso)))
}

/** "recorded 2026-09-23, 33 days ago" */
function recordedLabel(iso: string, days: number): string {
    return `recorded ${iso.slice(0, 10)}, ${days === 1 ? '1 day' : `${days} days`} ago`
}

export function formatInjuries(injuries: InjuryRow[], now: Date = new Date(), separator = '; '): string | null {
    const active = injuries.filter(i => i.is_active)
    if (active.length === 0) return null
    return active
        .map(i => {
            const when = i.created_at ? recordedLabel(i.created_at, daysAgo(i.created_at, now)) : null
            return `${i.body_area} (${i.severity}${when ? `, ${when}` : ''}): ${i.description || 'No description'}. Avoid: ${i.movements_to_avoid?.join(', ') || 'none specified'}`
        })
        .join(separator)
}

export function formatRecentTraining(rows: RecentTrainingRow[], now: Date, separator = '\n'): string | null {
    if (rows.length === 0) return null
    return rows
        .map(rt => {
            const line = `${rt.modality}: ${rt.frequency_per_week}x/week${rt.approximate_volume ? `, ~${rt.approximate_volume}` : ''}`
            if (!rt.captured_at) return line
            const days = daysAgo(rt.captured_at, now)
            const stale = days > RECENT_TRAINING_STALE_DAYS
            return `${line} (${recordedLabel(rt.captured_at, days)}${stale ? ' — may be out of date' : ''})`
        })
        .join(separator)
}

/** A finished off-programme session. Completed work: it has no targets to miss. */
export interface RecentBlankSession {
    date: string
    name: string
    modality: string
    durationMinutes: number | null
    /** Lifting: one entry per movement. */
    movements: Array<{ name: string; sets: number; topWeightKg: number | null; totalReps: number }>
    /** Cardio: one line from the log. */
    cardio: { distanceKm: number | null; avgHeartRateBpm: number | null; rpe: number | null } | null
    score: number | null
}

/**
 * Whole days from a YYYY-MM-DD date to today's UTC date. A date-only string has no
 * zone, so counting through `daysAgo` would shift by a day with the server's local
 * zone; this stays in UTC, like `blankSessionsSince` does for the same dates.
 */
function daysSinceDate(date: string, now: Date): number {
    const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`)
    const then = Date.parse(`${date.slice(0, 10)}T00:00:00.000Z`)
    return Math.max(0, Math.round((today - then) / 86_400_000))
}

function blankSessionLine(s: RecentBlankSession, now: Date): string {
    const days = daysSinceDate(s.date, now)
    const when = `${s.date}, ${days === 1 ? '1 day' : `${days} days`} ago`
    const duration = s.durationMinutes != null ? `, ${s.durationMinutes} min` : ''
    const detail = s.modality === 'LIFTING'
        ? s.movements
            .map(m => `${m.name} ${m.sets} sets, ${m.totalReps} reps${m.topWeightKg ? `, top ${m.topWeightKg}kg` : ''}`)
            .join('; ')
        : [
            s.cardio?.distanceKm != null ? `${s.cardio.distanceKm} km` : null,
            s.cardio?.avgHeartRateBpm != null ? `avg HR ${s.cardio.avgHeartRateBpm}` : null,
            s.cardio?.rpe != null ? `RPE ${s.cardio.rpe}` : null,
        ].filter(Boolean).join(', ')
    const score = s.score != null ? ` (self-history score ${s.score}/10)` : ''
    return `${when}: ${s.name} [${s.modality}]${duration}${detail ? ` — ${detail}` : ''}${score}`
}

/**
 * Off-programme work as completed training. Never shaped as a target or a miss:
 * these sessions were not prescribed, so "target" and "missed" have no meaning here.
 */
export function formatRecentBlankSessions(sessions: RecentBlankSession[], now: Date): string | null {
    if (sessions.length === 0) return null
    return `── OFF-PROGRAMME WORK ALREADY COMPLETED ──
${sessions.map(s => `- ${blankSessionLine(s, now)}`).join('\n')}

OFF-PROGRAMME INSTRUCTION: This is training the athlete chose and finished outside the programme. Count it as completed fatigue and stimulus when setting this week's load. It does not change block progress and is not a missed or partial session.
`
}
