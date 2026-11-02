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

/** Most sessions rendered into one prompt; older ones are counted, not listed. */
export const MAX_BLANK_SESSIONS_SHOWN = 12
/** Most movements rendered on one session's line; the rest are counted. */
export const MAX_MOVEMENTS_PER_BLANK_SESSION = 6
/** Names are typed by the athlete, so each is clipped to keep the prompt bounded. */
const MAX_LABEL_CHARS = 60

function clip(text: string): string {
    return text.length > MAX_LABEL_CHARS ? `${text.slice(0, MAX_LABEL_CHARS - 1)}…` : text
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

function movementsDetail(movements: RecentBlankSession['movements']): string {
    // Most work first, so what is cut is the least of the session.
    const ranked = [...movements].sort((a, b) => b.sets - a.sets || b.totalReps - a.totalReps)
    const parts = ranked
        .slice(0, MAX_MOVEMENTS_PER_BLANK_SESSION)
        .map(m => `${clip(m.name)} ${m.sets} sets, ${m.totalReps} reps${m.topWeightKg ? `, top ${m.topWeightKg}kg` : ''}`)
    const hidden = ranked.length - parts.length
    if (hidden > 0) parts.push(`+${hidden} more movement${hidden === 1 ? '' : 's'}`)
    return parts.join('; ')
}

function blankSessionLine(s: RecentBlankSession, now: Date): string {
    const days = daysSinceDate(s.date, now)
    const when = `${s.date}, ${days === 1 ? '1 day' : `${days} days`} ago`
    const duration = s.durationMinutes != null ? `, ${s.durationMinutes} min` : ''
    const detail = s.modality === 'LIFTING'
        ? movementsDetail(s.movements)
        : [
            s.cardio?.distanceKm != null ? `${s.cardio.distanceKm} km` : null,
            s.cardio?.avgHeartRateBpm != null ? `avg HR ${s.cardio.avgHeartRateBpm}` : null,
            s.cardio?.rpe != null ? `RPE ${s.cardio.rpe}` : null,
        ].filter(Boolean).join(', ')
    const score = s.score != null ? ` (self-history score ${s.score}/10)` : ''
    return `${when}: ${clip(s.name)} [${s.modality}]${duration}${detail ? ` — ${detail}` : ''}${score}`
}

/** Who is reading the section, which decides what the closing instruction asks of them. */
export type BlankSessionAudience = 'week' | 'recovery' | 'block'

const BLANK_SESSION_INSTRUCTIONS: Record<BlankSessionAudience, string> = {
    week: `OFF-PROGRAMME INSTRUCTION: This is training the athlete chose and finished outside the programme. Count it as completed fatigue and stimulus when setting this week's load. It does not change block progress and is not a missed or partial session.`,
    recovery: `OFF-PROGRAMME INSTRUCTION: This is training the athlete chose and finished outside the programme. Count it as completed fatigue and stimulus when judging how recovered the athlete is. It was never prescribed, so it is not a missed or partial session and is not part of the session counts above.`,
    block: `OFF-PROGRAMME INSTRUCTION: This is training the athlete chose and finished outside any programme, in the weeks leading into this block. It is real recent load: treat it as evidence of current fatigue, capacity and habits when setting this block's domain emphasis, session counts and fatigue budgets. It was never prescribed, so it is not a missed, partial or failed session and is not part of any adherence figure above.`,
}

/**
 * Off-programme work as completed training. Never shaped as a target or a miss:
 * these sessions were not prescribed, so "target" and "missed" have no meaning here.
 * Bounded: the most recent sessions are listed, older ones are counted.
 */
export function formatRecentBlankSessions(
    sessions: RecentBlankSession[],
    now: Date,
    audience: BlankSessionAudience = 'week',
): string | null {
    if (sessions.length === 0) return null
    const newestFirst = [...sessions].sort((a, b) => b.date.localeCompare(a.date))
    const shown = newestFirst.slice(0, MAX_BLANK_SESSIONS_SHOWN).reverse()
    const omitted = newestFirst.slice(MAX_BLANK_SESSIONS_SHOWN)
    const omittedLine = omitted.length > 0
        ? `${omitted.length} earlier session${omitted.length === 1 ? '' : 's'} not shown (${
            omitted.length === 1 ? omitted[0].date : `${omitted[omitted.length - 1].date} to ${omitted[0].date}`
        })\n`
        : ''
    return `── OFF-PROGRAMME WORK ALREADY COMPLETED ──
${omittedLine}${shown.map(s => `- ${blankSessionLine(s, now)}`).join('\n')}

${BLANK_SESSION_INSTRUCTIONS[audience]}
`
}
