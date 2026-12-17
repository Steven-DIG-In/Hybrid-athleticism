/**
 * Pure decisions behind the Train session actions: what a prescription puts on the bar,
 * what a log means to the program, the input checks, and the shapes the screens receive.
 * No Supabase and no Next in here, so screens may import it.
 */

import type {
    Domain,
    PrescribedItem,
    Prescription,
    ProgramDefinition,
    ProgramState,
    SessionResult,
} from '@/lib/train/format'
import type { ExerciseSet } from '@/lib/types/database.types'
import type { WorkoutWithSets } from '@/lib/types/training.types'

const MIN_PACE = 80
const MAX_PACE = 240
const PACE_ERROR = 'That pace is not realistic. Use minutes and seconds, like 1:57.3.'
export const NOTHING_LOGGED = 'Log at least one set, or discard this session.'

export type TrainSessionInput =
    | { kind: 'lifting' }
    | {
          kind: 'row'
          /** Seconds per 500 m. */
          avgPace: number | null
          finished: boolean
          minutes: number
          meters: number | null
          avgHr: number | null
          rpe: number | null
      }

export type LoggedSet = Pick<ExerciseSet, 'exercise_name' | 'set_number' | 'actual_reps' | 'actual_weight_kg'>

export type TrainHomeProgram = {
    enrolmentId: string
    name: string
    domain: Domain
    spacing: string
    lastSessionOn: string | null
    full: Prescription
    short: Prescription
    optional: Prescription[]
    timeOffNote: string | null
    restart: { days: number } | null
    drops: { lift: string; name: string; from: number; to: number }[]
}
export type TrainHome = {
    openWorkoutId: string | null
    settingsSaved: boolean
    programs: TrainHomeProgram[]
    paused: { enrolmentId: string; name: string }[]
}
export type TrainSessionView = {
    workout: WorkoutWithSets
    rx: Prescription
    programName: string
    enrolmentId: string
    finished: boolean
    correctable: boolean
    reasons: string[]
}
export type EnrolmentPage = {
    def: ProgramDefinition
    state: ProgramState
    status: string
    history: { workoutId: string; date: string; name: string; variant: string; reasons: string[] }[]
    bests: { label: string; value: string; date: string }[]
}

const round1 = (n: number) => Math.round(n * 10) / 10
const within = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max

/** 'm:ss.t' to seconds per 500 m. A comma counts as a decimal point: phones type one. */
export function parsePace(raw: string): number | 'invalid' {
    const m = /^(\d):([0-5]\d)(?:[.,](\d))?$/.exec(raw.trim())
    if (!m) return 'invalid'
    const pace = (Number(m[1]) * 600 + Number(m[2]) * 10 + Number(m[3] ?? 0)) / 10
    return within(pace, MIN_PACE, MAX_PACE) ? pace : 'invalid'
}

export function validateSet(reps: number, weightKg: number): string | null {
    if (!Number.isInteger(reps) || !within(reps, 0, 100)) return 'Reps must be a whole number from 0 to 100.'
    if (!within(weightKg, 0, 500)) return 'Weight must be between 0 and 500 kg.'
    return null
}

export type PlannedSet = {
    lift: string
    exerciseName: string
    setNumber: number
    reps: number
    weight: number
    progresses: boolean
}

/** Every prescribed set in order, numbered from 1 within each exercise: one saved row each. */
export function plannedSets(rx: Prescription): PlannedSet[] {
    const counts = new Map<string, number>()
    return rx.items.flatMap(item => {
        if (item.kind !== 'lift') return []
        return item.sets.map(s => {
            const setNumber = (counts.get(item.exerciseName) ?? 0) + 1
            counts.set(item.exerciseName, setNumber)
            return { lift: item.lift, exerciseName: item.exerciseName, setNumber, ...s }
        })
    })
}

export const isLifting = (rx: Prescription) => rx.items.some(i => i.kind === 'lift')

/**
 * What was done on the set that moves each lift; null when that set was not logged.
 * Saved weights have two decimals, so one that rounds to the planned weight is the planned weight.
 */
export function resultFromSets(rx: Prescription, sets: LoggedSet[]): SessionResult {
    const tops: Record<string, { reps: number; weight: number } | null> = {}
    for (const top of plannedSets(rx).filter(s => s.progresses)) {
        const done = sets.find(s => s.exercise_name === top.exerciseName && s.set_number === top.setNumber)
        if (done?.actual_reps == null || done.actual_weight_kg == null) {
            tops[top.lift] = null
            continue
        }
        const asPlanned = Math.abs(done.actual_weight_kg - top.weight) < 0.0051
        tops[top.lift] = { reps: done.actual_reps, weight: asPlanned ? top.weight : done.actual_weight_kg }
    }
    return { kind: 'lifting', tops }
}

const intervalReps = (rx: Prescription) => rx.items.flatMap(i => (i.kind === 'intervals' ? i.reps : []))
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** Work at that pace plus the rests, in minutes to 0.1. A distance range counts at its shortest. */
export function estimateRowMinutes(rx: Prescription, pace: number): number {
    const seconds = (item: PrescribedItem) => {
        if (item.kind === 'intervals') return sum(item.reps.map(r => (r.meters / 500) * pace + r.restSec))
        if (item.kind === 'distance') return (item.minMeters / 500) * pace
        return item.kind === 'easy' ? item.minutes * 60 : 0
    }
    return round1(sum(rx.items.map(seconds)) / 60)
}

/** What train_save_result writes to cardio_logs. */
export type CardioLog = {
    cardio_type: 'INTERVALS' | 'STEADY' | 'HARD_DISTANCE' | 'EASY'
    duration_minutes: number
    distance_km: number | null
    avg_pace_sec_per_km: number | null
    avg_heart_rate_bpm: number | null
    perceived_effort_rpe: number | null
}
export type SessionOutcome =
    | { ok: true; result: SessionResult; cardio: CardioLog | null }
    | { ok: false; error: string }

/** What a log means to the program, or the first thing wrong with it. */
export function outcomeFrom(rx: Prescription, input: TrainSessionInput, sets: LoggedSet[]): SessionOutcome {
    if (isLifting(rx) !== (input.kind === 'lifting')) {
        return { ok: false, error: 'That log does not match this session.' }
    }
    if (input.kind === 'row') return rowOutcome(rx, input)
    if (!sets.some(s => s.actual_reps != null)) {
        return { ok: false, error: NOTHING_LOGGED }
    }
    return { ok: true, result: resultFromSets(rx, sets), cardio: null }
}

function rowOutcome(rx: Prescription, input: Extract<TrainSessionInput, { kind: 'row' }>): SessionOutcome {
    const refuse = (error: string): SessionOutcome => ({ ok: false, error })
    const { minutes, finished } = input
    const distance = rx.items.find(i => i.kind === 'distance')
    const reps = intervalReps(rx)
    const intervals = reps.length > 0

    if (distance && (input.meters == null || !(minutes > 0))) return refuse('Enter the distance and your time.')
    if (!within(minutes, 1, 300)) return refuse('Minutes must be between 1 and 300.')
    if (input.meters != null && !within(input.meters, 100, 100_000)) {
        return refuse('The distance must be between 100 and 100,000 m.')
    }
    if (intervals && finished && input.avgPace == null) return refuse('Enter your average pace.')

    const meters = intervals && finished ? sum(reps.map(r => r.meters)) : input.meters ?? null
    const typed = input.avgPace ?? null
    const pace = distance && meters !== null ? ((minutes * 60) / meters) * 500 : typed
    if (pace !== null && !within(pace, MIN_PACE, MAX_PACE)) return refuse(PACE_ERROR)

    const { avgHr, rpe } = input
    if (avgHr != null && (!Number.isInteger(avgHr) || !within(avgHr, 30, 230))) {
        return refuse('Heart rate must be a whole number from 30 to 230.')
    }
    if (rpe != null && !within(rpe, 1, 10)) return refuse('Effort must be from 1 to 10.')

    const avgPace = pace === null ? null : round1(pace)
    return {
        ok: true,
        result: intervals ? { kind: 'intervals', avgPace, finished } : { kind: 'untimed' },
        cardio: {
            cardio_type: intervals
                ? 'INTERVALS'
                : distance
                  ? distance.noFasterThan === null ? 'HARD_DISTANCE' : 'STEADY'
                  : 'EASY',
            duration_minutes: minutes,
            distance_km: meters === null ? null : meters / 1000,
            avg_pace_sec_per_km: avgPace === null ? null : round1(avgPace * 2),
            avg_heart_rate_bpm: avgHr ?? null,
            perceived_effort_rpe: rpe ?? null,
        },
    }
}

/** Equal as jsonb compares it: key order does not count. */
export function sameJson(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
    if (Array.isArray(a) !== Array.isArray(b)) return false
    const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>]
    const keys = Object.keys(left)
    return keys.length === Object.keys(right).length && keys.every(k => k in right && sameJson(left[k], right[k]))
}
