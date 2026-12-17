/**
 * Pure decisions behind the Train settings, catalogue and enrolment actions:
 * the best-guess weights, input checks, settings checks, coach history and error text.
 * No Supabase and no Next in here.
 */

import {
    domainSchema,
    levelSchema,
    type Domain,
    type Level,
    type LiftDef,
    type ProgramDefinition,
    type StartInputs,
} from '@/lib/train/format'
import type { Loading } from '@/lib/train/loading'

export const BAR_KG = 20
export const MAX_LIFT_KG = 500
export const RESTART_FRACTION = 0.9
export const DOMAINS: Domain[] = ['strength', 'rower']

export type TrainSettings = { daysPerWeek: number; levels: Record<Domain, Level>; weightStepKg: number }
export type BestGuess = { weight: number | null; older: { weight: number; date: string } | null }
export type SetRow = {
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
    logged_at: string | null
}

const DAY_MS = 86_400_000

export function isRealDate(value: string): boolean {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (!m) return false
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
    const back = new Date(Date.UTC(y, mo - 1, d))
    return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d
}

/** `YYYY-MM-DD` shifted by whole days, counted in UTC so clock changes cannot move it. */
export function addDays(date: string, days: number): string {
    const [y, m, d] = date.split('-').map(Number)
    return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10)
}

export const loadingFrom = (settings: TrainSettings): Loading => ({ step: settings.weightStepKg, min: BAR_KG })

const floorToStep = (weight: number, step: number) =>
    Math.round(Math.floor(weight / step + 1e-9) * step * 1e6) / 1e6

/**
 * What the athlete could lift for 5 reps. Only finished sets of 1-10 reps count; longer sets
 * overestimate. A set from the last 28 days gives `weight`; if there is none, `older` holds the
 * best of the last year. A date is the date part of `logged_at` (UTC): the server knows no timezone,
 * and `today` is the athlete's local date, so a set logged up to one day after `today` still counts.
 */
export function bestFiveRep(sets: SetRow[], lift: LiftDef, today: string, step = 2.5): BestGuess {
    const names = new Set([lift.name, ...lift.aliases])
    const recentFrom = addDays(today, -28)
    const yearFrom = addDays(today, -365)
    let recent: number | null = null
    let year: { weight: number; date: string } | null = null

    for (const s of sets) {
        if (!names.has(s.exercise_name) || !s.logged_at) continue
        const reps = s.actual_reps
        const kg = s.actual_weight_kg
        if (reps == null || kg == null || !Number.isInteger(reps) || reps < 1 || reps > 10) continue
        if (!Number.isFinite(kg) || kg <= 0) continue
        const date = s.logged_at.slice(0, 10)
        if (date > addDays(today, 1) || date < yearFrom) continue
        const estimate = floorToStep((kg * (1 + reps / 30)) / (1 + 5 / 30), step)
        if (estimate <= 0) continue
        if (date >= recentFrom && (recent === null || estimate > recent)) recent = estimate
        if (year === null || estimate > year.weight) year = { weight: estimate, date }
    }
    return { weight: recent, older: recent === null ? year : null }
}

const liftSentence = (name: string) =>
    `Enter the most you can lift for 5 reps on ${name}, between ${BAR_KG} and ${MAX_LIFT_KG} kg.`

const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** One plain sentence for the first thing wrong with the start inputs, or null. */
export function validateInputs(def: ProgramDefinition, inputs: StartInputs): string | null {
    for (const [key, lift] of Object.entries(def.lifts)) {
        const v = inputs.bests?.[key]
        if (!ok(v) || v < BAR_KG || v > MAX_LIFT_KG) return liftSentence(lift.name)
    }
    if (def.domain !== 'rower') return null

    const rowed = inputs.rowed ?? []
    if (rowed.length < 1 || rowed.length > 3) return 'Enter between 1 and 3 recent rows.'
    if (rowed.some(p => !ok(p.meters) || p.meters < 500 || p.meters > 100_000)) {
        return 'Each row must be between 500 and 100,000 m.'
    }
    if (!rowed.some(p => p.meters >= 5000)) return 'Add at least one row of 5 km or longer.'
    for (const p of rowed) {
        const pace = ok(p.seconds) ? (p.seconds / p.meters) * 500 : NaN
        if (!(pace >= 80 && pace <= 240)) {
            return `Check the time for ${p.meters.toLocaleString('en-US')} m: that pace is not realistic.`
        }
    }
    return null
}

export function defaultSettings(availableDays: number | null): TrainSettings {
    const days = availableDays == null || !Number.isFinite(availableDays) ? 4 : Math.round(availableDays)
    return {
        daysPerWeek: Math.min(7, Math.max(1, days)),
        levels: { strength: 'intermediate', rower: 'intermediate' },
        weightStepKg: 2.5,
    }
}

export function validateSettings(input: TrainSettings): string | null {
    if (!Number.isInteger(input.daysPerWeek) || input.daysPerWeek < 1 || input.daysPerWeek > 7) {
        return 'Days per week must be a whole number from 1 to 7.'
    }
    if (!DOMAINS.every(d => levelSchema.safeParse(input.levels?.[d]).success)) {
        return 'Choose a level for each kind of training.'
    }
    if (!ok(input.weightStepKg) || input.weightStepKg < 0.5 || input.weightStepKg > 10) {
        return 'The weight step must be between 0.5 and 10 kg.'
    }
    return null
}

/** Settings as saved: levels missing or unknown fall back to intermediate. */
export function settingsFromRow(row: { days_per_week: number; levels: unknown; weight_step_kg: number }): TrainSettings {
    const levels = (row.levels && typeof row.levels === 'object' ? row.levels : {}) as Record<string, unknown>
    const level = (d: Domain): Level => {
        const parsed = levelSchema.safeParse(levels[d])
        return parsed.success ? parsed.data : 'intermediate'
    }
    return {
        daysPerWeek: row.days_per_week,
        levels: { strength: level('strength'), rower: level('rower') },
        weightStepKg: Number(row.weight_step_kg),
    }
}

/**
 * What the coaches remember: the latest enrolment of each program decides. A stopped or
 * finished one counts; an active or paused one means it has been started over, so it does not.
 * Ties on created_at go to the row that comes later.
 */
export function historyFrom(
    enrolments: { program_key: string; status: string; created_at: string }[],
): { programKey: string; status: 'finished' | 'stopped' }[] {
    const latest = new Map<string, { status: string; created_at: string }>()
    for (const e of enrolments) {
        const seen = latest.get(e.program_key)
        if (!seen || e.created_at >= seen.created_at) latest.set(e.program_key, e)
    }
    return [...latest].flatMap(([programKey, e]) =>
        e.status === 'stopped' || e.status === 'finished' ? [{ programKey, status: e.status }] : [],
    )
}

export const isDomain = (value: string): value is Domain => domainSchema.safeParse(value).success

const FRIENDLY: [string, string][] = [
    ['enrolment not found', 'That program was not found.'],
    ['enrolment not active', 'That program is not active.'],
    ['enrolment changed', 'Your program changed on another screen. Reload and try again.'],
    ['program already active', 'You already have an active program for this. Reload and try again.'],
    ['session still open', 'Finish or discard your open session first.'],
    ['session not correctable', 'This session can no longer be corrected.'],
    ['session not found', 'That session was not found.'],
]

export function friendlyTrainError(message: string): string {
    const hit = FRIENDLY.find(([raw]) => message.includes(raw))
    if (hit) return hit[1]
    console.error('Train database error:', message)
    return 'Could not save. Try again.'
}
