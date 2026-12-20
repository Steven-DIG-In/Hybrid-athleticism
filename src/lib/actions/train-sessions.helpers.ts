/**
 * Pure decisions behind the Train session actions: what a prescription puts on the bar,
 * what a log means to the program, the input checks, and the shapes the screens receive.
 * No Supabase and no Next in here, so screens may import it.
 */

import type {
    Domain,
    Guidance,
    PrescribedItem,
    Prescription,
    ProgramDefinition,
    ProgramState,
    SessionResult,
} from '@/lib/train/format'
import type { Loading } from '@/lib/train/loading'
import type { Feeling, Feelings } from './train-feelings.helpers'
import { round1, round2 } from '@/lib/train/numbers'
import { cardioItem } from '@/lib/train/runner-cardio'
import type { PlannedSession } from '@/lib/train/schedule'
import type { ExerciseSet } from '@/lib/types/database.types'
import type { WorkoutWithSets } from '@/lib/types/training.types'

const MIN_PACE = 80
const MAX_PACE = 240
const MIN_RUN_PACE = 150
const MAX_RUN_PACE = 900
/** A run/walk session counts its walking time, so a slow beginner's pace per km is longer. */
const MAX_RUN_WALK_PACE = 1200
export const RUN_PACE_ERROR = 'That pace is not realistic. Check the distance and the time.'
export const PACE_ERROR = 'That pace is not realistic. Use minutes and seconds, like 1:57.3.'
export const SESSION_FINISHED = 'This session is already finished.'
export const NOTHING_LOGGED = 'Log at least one set, or discard this session.'

export type RowInput = {
    finished: boolean
    /** Seconds per 500 m. */
    avgPace: number | null
    minutes: number
    /** The exact time to 0.1 s for a single piece or a test. When given, the server sets the minutes from it. */
    seconds?: number | null
    meters: number | null
    avgHr: number | null
    rpe: number | null
}
export type TrainSessionInput = { kind: 'lifting' } | ({ kind: 'row' } & RowInput)

export type LoggedSet = Pick<ExerciseSet, 'exercise_name' | 'set_number' | 'actual_reps' | 'actual_weight_kg'>

export type TrainHomeProgram = {
    enrolmentId: string
    /** Which definition it runs, for getProgram. */
    programKey: string
    programVersion: number
    name: string
    /** Two letters, for narrow screens. */
    shortName: string
    domain: Domain
    spacing: string
    lastSessionOn: string | null
    full: Prescription
    short: Prescription
    optional: Prescription[]
    timeOffNote: string | null
    restart: { days: number } | null
    drops: { lift: string; name: string; from: number; to: number; misses: number }[]
    /** How many weeks the program runs, or null when it has none. */
    weeks: number | null
}
export type TrainPlanItem = PlannedSession & { enrolmentId: string; domain: Domain }
/** A finished session. Its program may have ended, so it says itself which definition it ran. */
export type TrainFinishedItem = {
    date: string
    domain: Domain
    enrolmentId: string
    programKey: string
    programVersion: number
    sessionKey: string
    name: string
    workoutId: string
    /** False when a row or run was logged with "Finished? No": the session stays next. It is still listed, because it was logged. */
    completed: boolean
}
/** How far ahead sessions are planned, and how far back finished ones are read. */
export const PLAN_DAYS = 8 * 7

export type TrainHome = {
    openWorkoutId: string | null
    /** The program the open session belongs to. */
    openEnrolmentId: string | null
    settingsSaved: boolean
    programs: TrainHomeProgram[]
    paused: { enrolmentId: string; name: string }[]
    /** Stopped and finished programs, newest end first. Dates are YYYY-MM-DD. */
    past: { enrolmentId: string; name: string; startedOn: string; endedOn: string | null }[]
    /** The weekdays picked for each kind of training, 1 (Monday) to 7 (Sunday). */
    days: Record<Domain, number[]>
    /** The sessions of the active programs from today to 8 weeks on, in date order. */
    plan: TrainPlanItem[]
    /** Every session finished since the Monday 8 weeks ago, of any program, in date order. */
    finished: TrainFinishedItem[]
    /** False when the days, the moves or the finished sessions could not be read. All of them are then empty. */
    daysKnown: boolean
}
export type TrainSessionView = {
    workout: WorkoutWithSets
    rx: Prescription
    programName: string
    /** The warm-up and cool-down reminder of the enrolment's own program version. Null when that version is unknown. */
    guidance: Guidance | null
    enrolmentId: string
    finished: boolean
    correctable: boolean
    /** This session finished the program, so a correction may not reopen it. */
    endsProgram: boolean
    reasons: string[]
    /** What was typed for a finished row, to fill the correction form. */
    cardio: RowInput | null
    /** How its lifts and the whole session felt. Null when that could not be read: it is then not asked. */
    feelings: Feelings | null
    /** What Garmin recorded for a finished session, as lines. Null when nothing matched or it could not be read. */
    garmin: string[] | null
}
export type EnrolmentPage = {
    def: ProgramDefinition
    state: ProgramState
    /** To show weights as the bar will. */
    loading: Loading
    status: string
    history: {
        workoutId: string; date: string; name: string; variant: string; reasons: string[]
        /** How the whole session felt, if he said. */
        feeling: Feeling | null
    }[]
    bests: { label: string; value: string; date: string }[]
    /** The weekdays picked for its kind of training. Null when they could not be read. */
    days: number[] | null
}

const refuse = (error: string): SessionOutcome => ({ ok: false, error })

const within = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max

/** Whether a running pace, in seconds per km, is one a person could run. */
export const realisticRunPace = (secPerKm: number, runWalk = false) =>
    within(secPerKm, MIN_RUN_PACE, runWalk ? MAX_RUN_WALK_PACE : MAX_RUN_PACE)

/** 'm:ss.t' to seconds per 500 m. A comma counts as a decimal point: phones type one. */
export function parsePace(raw: string): number | 'invalid' {
    const m = /^(\d):([0-5]\d)(?:[.,](\d))?$/.exec(raw.trim())
    if (!m) return 'invalid'
    const pace = (Number(m[1]) * 600 + Number(m[2]) * 10 + Number(m[3] ?? 0)) / 10
    return within(pace, MIN_PACE, MAX_PACE) ? pace : 'invalid'
}

/** The limits on each number of a row: the sentence to show, or null. The row form uses the same ones. */
export const ROW_CHECKS = {
    minutes: (n: number) => (within(n, 1, 300) ? null : 'Minutes must be between 1 and 300.'),
    meters: (n: number) => (within(n, 100, 100_000) ? null : 'The distance must be between 100 and 100,000 m.'),
    avgHr: (n: number) =>
        Number.isInteger(n) && within(n, 30, 230) ? null : 'Heart rate must be a whole number from 30 to 230.',
    rpe: (n: number) => (within(n, 1, 10) ? null : 'Effort must be from 1 to 10.'),
}

/** The sentence for a heart rate or effort out of range, or null. */
const effortError = ({ avgHr, rpe }: RowInput) =>
    (avgHr == null ? null : ROW_CHECKS.avgHr(avgHr)) ?? (rpe == null ? null : ROW_CHECKS.rpe(rpe))

/** The heart rate and effort columns of a row. */
const effortFields = ({ avgHr, rpe }: RowInput) => ({
    avg_heart_rate_bpm: avgHr ?? null,
    perceived_effort_rpe: rpe == null ? null : round1(rpe),
})

export function validateSet(reps: number, weightKg: number): string | null {
    if (!Number.isInteger(reps) || !within(reps, 0, 100)) return 'Reps must be a whole number from 0 to 100.'
    if (!within(weightKg, 0, 500)) return 'Weight must be between 0 and 500 kg.'
    return null
}

type PlannedSet = {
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

/** Sets in the order the session asks for them. Any it does not know go last. */
export function inPlanOrder<T extends LoggedSet>(rx: Prescription, sets: T[]): T[] {
    const key = (name: string, setNumber: number) => `${name} ${setNumber}`
    const place = new Map(plannedSets(rx).map((s, i) => [key(s.exerciseName, s.setNumber), i]))
    const order = (s: T) => place.get(key(s.exercise_name, s.set_number)) ?? place.size
    return [...sets].sort((a, b) => order(a) - order(b))
}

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

const LONGEST_LIFTING_MS = 4 * 3_600_000

/** Sets logged more than 4 hours apart were not one stretch of training, so how long it took is unknown. */
export function knownDuration(setLoggedAts: string[], minutes: number): number | null {
    const times = setLoggedAts.map(t => Date.parse(t))
    return Math.max(...times) - Math.min(...times) > LONGEST_LIFTING_MS ? null : minutes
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
type CardioLog = {
    cardio_type: 'INTERVALS' | 'STEADY' | 'HARD_DISTANCE' | 'EASY' | 'TEST' | 'RACE' | 'RUN_WALK' | 'TEMPO'
    duration_minutes: number
    distance_km: number | null
    avg_pace_sec_per_km: number | null
    avg_heart_rate_bpm: number | null
    perceived_effort_rpe: number | null
}
type SessionOutcome =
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

/**
 * Minutes and metres are rounded to what the columns hold before the pace is worked out,
 * so that sending the stored values back gives the same answer.
 */
function rowOutcome(rx: Prescription, input: RowInput): SessionOutcome {
    if (cardioItem(rx)) return cardioOutcome(rx, input)
    const { finished } = input
    const distance = rx.items.find(i => i.kind === 'distance')
    const reps = intervalReps(rx)
    const intervals = reps.length > 0

    if (typeof finished !== 'boolean') return refuse('Say whether you finished the session.')
    if (distance && (input.meters == null || !(input.minutes > 0))) return refuse('Enter the distance and your time.')
    const wrongSize = ROW_CHECKS.minutes(input.minutes) ?? (input.meters == null ? null : ROW_CHECKS.meters(input.meters))
    if (wrongSize) return refuse(wrongSize)
    if (intervals && finished && input.avgPace == null) return refuse('Enter your average pace.')

    const minutes = round2(input.minutes)
    const given = input.meters == null ? null : Math.round(input.meters)
    const meters = intervals && finished ? sum(reps.map(r => r.meters)) : given
    const typed = input.avgPace ?? null
    const pace = distance && meters !== null ? ((minutes * 60) / meters) * 500 : typed
    if (pace !== null && !within(pace, MIN_PACE, MAX_PACE)) return refuse(PACE_ERROR)

    const wrongEffort = effortError(input)
    if (wrongEffort) return refuse(wrongEffort)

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
            ...effortFields(input),
        },
    }
}

/** The total of the pieces set by time, rests included, in minutes to 0.1. Null when any piece is by distance. */
export function plannedMinutes(rx: Prescription): number | null {
    const runWalk = rx.items.find(i => i.kind === 'run-walk')
    if (runWalk?.kind === 'run-walk') return round1(runWalk.totalSec / 60)
    const pieces = rx.items.flatMap(i => (i.kind === 'pieces' ? i.pieces : []))
    if (pieces.length === 0 || pieces.some(p => p.seconds === undefined)) return null
    return round1(sum(pieces.map(p => (p.seconds ?? 0) + p.restSec)) / 60)
}

function cardioType(
    item: ReturnType<typeof cardioItem>,
    { intervals, runs, rows, hard }: { intervals: boolean; runs: boolean; rows: boolean; hard: boolean }
): CardioLog['cardio_type'] {
    if (item?.kind === 'run-walk') return 'RUN_WALK'
    if (item?.kind === 'test') return item.label === 'race' ? 'RACE' : 'TEST'
    if (intervals) return 'INTERVALS'
    if (runs) return hard ? 'TEMPO' : 'STEADY'
    return rows ? 'STEADY' : 'EASY'
}

/** A session of pieces, a test or a run-walk: finished, time, distance and (rowing) average pace. */
function cardioOutcome(rx: Prescription, input: RowInput): SessionOutcome {
    const item = cardioItem(rx)
    const { finished } = input
    const kind: string | undefined = item?.kind
    const pieces = item?.kind === 'pieces' ? item.pieces : []
    const rows = item?.kind === 'test' || item?.kind === 'pieces' ? item.sport === 'row' : false
    const runs = item?.kind === 'run-walk' || (item?.kind === 'test' || item?.kind === 'pieces' ? item.sport === 'run' : false)
    const isTest = item?.kind === 'test'
    const single = isTest || pieces.length === 1
    const intervals = kind === 'pieces' && pieces.length > 1
    const byTime = pieces.length > 0 && pieces.every(p => p.seconds !== undefined)
    const typedSeconds = input.seconds != null && input.seconds > 0 ? round1(input.seconds) : null

    if (typeof finished !== 'boolean') return refuse('Say whether you finished the session.')
    if (single && typedSeconds === null && !(input.minutes > 0)) return refuse('Enter your time.')
    if (rows && single && !isTest && byTime && finished && input.meters == null) {
        return refuse('Enter the distance you rowed.')
    }
    if (rows && intervals && finished && input.avgPace == null) return refuse('Enter your average pace.')

    const minutes = round2(typedSeconds !== null ? typedSeconds / 60 : input.minutes)
    const wrongSize = ROW_CHECKS.minutes(minutes) ?? (input.meters == null ? null : ROW_CHECKS.meters(input.meters))
    if (wrongSize) return refuse(wrongSize)
    const typed = input.avgPace ?? null
    if (rows && intervals && typed !== null && !within(typed, MIN_PACE, MAX_PACE)) return refuse(PACE_ERROR)

    const seconds = single && typedSeconds !== null ? typedSeconds : minutes * 60
    const given = input.meters == null ? null : Math.round(input.meters)
    let meters = finished && item?.kind === 'test' ? item.meters : given
    let avgPace: number | null = null
    if (rows && intervals) {
        avgPace = typed === null ? null : round1(typed)
        if (finished) {
            meters = byTime
                ? Math.round((sum(pieces.map(p => p.seconds ?? 0)) / (avgPace as number)) * 500)
                : sum(pieces.map(p => p.meters ?? 0))
        }
    } else if (rows && single) {
        if (finished && !byTime && item?.kind === 'pieces') meters = pieces[0].meters ?? null
        if (meters !== null) {
            const pace = (seconds / meters) * 500
            if (!within(pace, MIN_PACE, MAX_PACE)) return refuse(PACE_ERROR)
            avgPace = round1(pace)
        }
    }

    // A run is never given a pace to type: it is worked out from the distance, when there is one.
    // Several pieces have rests and jogs in their minutes, so their pace per km would mislead: none is kept.
    let pacePerKm: number | null = null
    if (runs && !intervals) {
        if (single && finished && meters === null) meters = pieces[0]?.meters ?? null
        if (meters !== null) {
            const pace = seconds / (meters / 1000)
            if (!realisticRunPace(pace, kind === 'run-walk')) return refuse(RUN_PACE_ERROR)
            pacePerKm = round1(pace)
        }
    }

    const wrongEffort = effortError(input)
    if (wrongEffort) return refuse(wrongEffort)

    const type = cardioType(item, { intervals, runs, rows, hard: rx.hard })
    return {
        ok: true,
        result: { kind: 'cardio', finished, avgPace, seconds, meters },
        cardio: {
            cardio_type: type,
            duration_minutes: minutes,
            distance_km: meters === null ? null : meters / 1000,
            avg_pace_sec_per_km: runs ? pacePerKm : avgPace === null ? null : round1(avgPace * 2),
            ...effortFields(input),
        },
    }
}

/**
 * A saved row as it was typed. What the app worked out itself comes back as null: the pace of
 * a distance piece, and the prescribed total of finished intervals.
 */
export function rowInputFrom(
    rx: Prescription,
    outcome: unknown,
    log: Pick<CardioLog, 'duration_minutes' | 'distance_km' | 'avg_pace_sec_per_km' | 'avg_heart_rate_bpm' | 'perceived_effort_rpe'>,
): RowInput {
    const result = outcome as SessionResult | null
    if (result?.kind === 'cardio') return cardioInputFrom(rx, result, log)
    const finished = result?.kind === 'intervals' ? result.finished : true
    const pace = log.avg_pace_sec_per_km
    const totalStored = finished && intervalReps(rx).length > 0
    return {
        finished,
        avgPace: pace === null || rx.items.some(i => i.kind === 'distance') ? null : round1(pace / 2),
        minutes: log.duration_minutes,
        meters: log.distance_km === null || totalStored ? null : Math.round(log.distance_km * 1000),
        avgHr: log.avg_heart_rate_bpm,
        rpe: log.perceived_effort_rpe,
    }
}

function cardioInputFrom(
    rx: Prescription,
    result: Extract<SessionResult, { kind: 'cardio' }>,
    log: Pick<CardioLog, 'duration_minutes' | 'distance_km' | 'avg_pace_sec_per_km' | 'avg_heart_rate_bpm' | 'perceived_effort_rpe'>,
): RowInput {
    const item = cardioItem(rx)
    const pieces = item?.kind === 'pieces' ? item.pieces : []
    const single = item?.kind === 'test' || pieces.length === 1
    const rows = item?.kind === 'pieces' && item.sport === 'row'
    const intervals = rows && pieces.length > 1
    const byTime = pieces.length > 0 && pieces.every(p => p.seconds !== undefined)
    const stored = log.distance_km === null ? null : Math.round(log.distance_km * 1000)
    // Metres the app worked out come back as null: a finished test, finished row intervals, a finished row distance piece.
    // A run by distance keeps what was typed.
    const workedOut = result.finished && (item?.kind === 'test' || intervals || (rows && single && !byTime))
    return {
        finished: result.finished,
        avgPace: intervals && log.avg_pace_sec_per_km !== null ? round1(log.avg_pace_sec_per_km / 2) : null,
        minutes: log.duration_minutes,
        ...(single ? { seconds: result.seconds } : {}),
        meters: workedOut ? null : stored,
        avgHr: log.avg_heart_rate_bpm,
        rpe: log.perceived_effort_rpe,
    }
}

/** Whether two logs of a row would be stored the same. One that would be refused is like no other. */
export function sameRow(rx: Prescription, a: RowInput, b: RowInput): boolean {
    const [one, other] = [rowOutcome(rx, a), rowOutcome(rx, b)]
    return one.ok && other.ok && sameJson(one, other)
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
