import {
    estimateRowMinutes,
    plannedMinutes,
    PACE_ERROR,
    parsePace,
    realisticRunPace,
    ROW_CHECKS,
    type RowInput,
} from '@/lib/actions/train-sessions.helpers'
import type { Prescription } from '@/lib/train/format'
import { clock, metres, num, round2, runDistance } from '@/lib/train/numbers'
import { formatPace } from '@/lib/train/runner-rower'
import { METRES_ERROR, parseDecimal, parseMeters, parseTime } from './start-form.state'

/** State of the row form, for logging and for correcting. Everything typed is text until `buildRowInput`. */

export type RowFields = {
    finished: boolean
    pace: string
    /** Null until he edits it: then it shows what the app works out or prescribes. */
    minutes: string | null
    meters: string
    time: string
    hr: string
    effort: string
}
export type RowErrors = Partial<Record<Exclude<keyof RowFields, 'finished'>, string>>

const ON_SCREEN: (keyof RowErrors)[] = ['pace', 'meters', 'time', 'minutes', 'hr', 'effort']
/** A piece form asks the time first, then the metres. */
const ON_SCREEN_PIECE: (keyof RowErrors)[] = ['pace', 'time', 'meters', 'minutes', 'hr', 'effort']
/** The first wrong field, reading down the form of that kind of row. */
export const firstWrongRowField = (errors: RowErrors, kind?: ReturnType<typeof rowKind>) =>
    (kind === 'piece' ? ON_SCREEN_PIECE : ON_SCREEN).find(f => errors[f]) ?? null

const PACE_WRONG = 'Check the distance and the time: that pace is not realistic.'

/** Whether the session is one of running, which shows pace per km and never per 500 m. */
export const isRun = (rx: Prescription): boolean =>
    rx.items.some(i =>
        i.kind === 'run-walk' || (i.kind === 'easy' ? i.sport !== undefined : (i.kind === 'pieces' || i.kind === 'test') && i.sport === 'run'))

/** Whether the session is run/walk, whose pace per km includes the walking. */
const isRunWalk = (rx: Prescription): boolean => rx.items.some(i => i.kind === 'run-walk')

/**
 * Which questions a row asks. `timed` is several pieces; `piece` is one piece or a test.
 */
export function rowKind(rx: Prescription): 'intervals' | 'timed' | 'piece' | 'distance' | 'easy' {
    if (rx.items.some(i => i.kind === 'intervals')) return 'intervals'
    if (rx.items.some(i => i.kind === 'distance')) return 'distance'
    if (rx.items.some(i => i.kind === 'run-walk')) return 'timed'
    const pieces = rx.items.find(i => i.kind === 'pieces')
    if (pieces?.kind === 'pieces') return pieces.pieces.length > 1 ? 'timed' : 'piece'
    return rx.items.some(i => i.kind === 'test') ? 'piece' : 'easy'
}

/** The one piece, or the test, of a `piece` row: what is set, and whether it was rowed. */
function singlePiece(rx: Prescription): { meters: number | null; seconds: number | null; isTest: boolean; rows: boolean; label: string } {
    for (const item of rx.items) {
        if (item.kind === 'test') return { meters: item.meters, seconds: null, isTest: true, rows: item.sport === 'row', label: item.label }
        if (item.kind === 'pieces') {
            const p = item.pieces[0]
            return { meters: p.meters ?? null, seconds: p.seconds ?? null, isTest: false, rows: item.sport === 'row', label: 'test' }
        }
    }
    return { meters: null, seconds: null, isTest: false, rows: false, label: 'test' }
}

/** Whether the metres field is asked on a `piece` form. A run never insists, but a finished test's are set. */
export function metresAsked(rx: Prescription, finished: boolean): boolean {
    const piece = singlePiece(rx)
    if (isRun(rx)) return !(piece.isTest && finished)
    return finished ? piece.meters === null : true
}

/**
 * The metres a row counts for, by the rule the server uses: a finished test was run over its set
 * distance; otherwise what he typed; a finished run by distance with the field cleared took the
 * prescribed distance. Null when there is none to count. Rowers' pace is kept by their own rule.
 */
export function effectiveMetres(rx: Prescription, f: RowFields): number | null {
    const piece = singlePiece(rx)
    if (piece.isTest && f.finished) return piece.meters
    const typed = parseMeters(f.meters)
    if (typed !== null || f.meters.trim() !== '') return typed
    return f.finished ? piece.meters : null
}

/** The label of the "finished" switch. */
export function finishedLabel(rx: Prescription): string {
    const kind = rowKind(rx)
    if (kind === 'piece') {
        const piece = singlePiece(rx)
        return piece.isTest ? `Finished the ${piece.label}` : piece.rows ? 'Finished the whole piece' : 'Finished the whole run'
    }
    if (kind === 'timed') return rx.items.some(i => i.kind === 'run-walk') ? 'Finished the whole session' : 'Finished every piece'
    return 'Finished every rep'
}

export const FINISHED_NO = 'No, I stopped early'

/** The reps of the session's intervals, or null when it has none. */
const repCount = (rx: Prescription): number | null => {
    const item = rx.items.find(i => i.kind === 'intervals')
    return item?.kind === 'intervals' && item.reps.length > 0 ? item.reps.length : null
}

/** "the 2,000 m test", "the 5 km race": what a single piece is called, by its set distance when it has one. */
function namedTest(rx: Prescription): string {
    const piece = singlePiece(rx)
    const name = piece.label
    if (piece.meters === null) return `the ${name}`
    return `the ${isRun(rx) ? runDistance(piece.meters) : metres(piece.meters)} ${name}`
}

/** What he is asked, and the answer that says yes, for each kind of session. */
function finishedWords(rx: Prescription): { question: string; yes: string } {
    const kind = rowKind(rx)
    if (kind === 'intervals') {
        const n = repCount(rx)
        if (n !== null) return { question: `Did you row all ${n} reps?`, yes: `Yes, all ${n}` }
        return { question: 'Did you finish every rep?', yes: 'Yes, every rep' }
    }
    if (kind === 'timed') {
        return isRun(rx)
            ? { question: 'Did you finish the whole session?', yes: 'Yes, the whole session' }
            : { question: 'Did you finish every piece?', yes: 'Yes, every piece' }
    }
    if (kind === 'piece') {
        const piece = singlePiece(rx)
        if (piece.isTest) return { question: `Did you finish ${namedTest(rx)}?`, yes: 'Yes' }
        return piece.rows
            ? { question: 'Did you finish the whole piece?', yes: 'Yes, the whole piece' }
            : { question: 'Did you finish the whole run?', yes: 'Yes, the whole run' }
    }
    return { question: 'Did you finish every rep?', yes: 'Yes, every rep' }
}

/** The question above the two answers. */
export const finishedQuestion = (rx: Prescription): string => finishedWords(rx).question

/** The answer that says yes, in the words of the question. */
export const finishedYes = (rx: Prescription): string => finishedWords(rx).yes

/** Sets the answer to the one he tapped. Never flips: tapping the chosen answer keeps it. */
export const chooseFinished = (f: RowFields, finished: boolean): RowFields => ({ ...f, finished })

/** What to tell him on a stopped session, so a wrong tap is easy to undo. Null when he finished. */
export function correctHint(rx: Prescription, row: RowInput): string | null {
    if (row.finished) return null
    const kind = rowKind(rx)
    const rows = kind === 'intervals' || (kind === 'timed' && !isRun(rx))
    return rows ? 'Rowed them all? Tap Correct to change it.' : 'Finished it? Tap Correct to change it.'
}

/** 450 -> "7:30.0"; from an hour on "1:02:30.0". */
function tenthsText(seconds: number): string {
    const tenths = Math.round(seconds * 10)
    return `${clock(Math.floor(tenths / 10))}.${tenths % 10}`
}

/** 41.28 minutes -> "41:17"; from an hour on "1:02:30". */
function timeText(minutes: number): string {
    return clock(minutes * 60)
}

/** "m:ss", "h:mm:ss" or plain minutes, to the two decimals the server keeps. */
function parseMinutes(raw: string): number | null {
    if (!raw.includes(':')) {
        const minutes = parseDecimal(raw)
        return minutes === null ? null : round2(minutes)
    }
    const seconds = parseTime(raw)
    return seconds === null ? null : round2(seconds / 60)
}

/** An empty form, or a saved row as it was typed. */
export function initialRowFields(rx: Prescription, saved: RowInput | null): RowFields {
    const kind = rowKind(rx)
    if (!saved) {
        const piece = singlePiece(rx)
        const set = kind === 'piece' ? piece.seconds : null
        // A run by distance starts at the distance set; he changes it if he ran another.
        const meters = kind === 'piece' && !piece.rows && !piece.isTest && piece.meters !== null ? num(piece.meters) : ''
        return { finished: true, pace: '', minutes: null, meters, time: set === null ? '' : clock(set), hr: '', effort: '' }
    }
    const pace = saved.avgPace === null ? '' : formatPace(saved.avgPace)
    const text = (n: number | null) => (n === null ? '' : num(n))
    const fields: RowFields = {
        finished: saved.finished,
        pace,
        minutes: null,
        meters: text(saved.meters),
        time:
            kind === 'distance'
                ? timeText(saved.minutes)
                : kind === 'piece' ? tenthsText(saved.seconds ?? saved.minutes * 60) : '',
        hr: text(saved.avgHr),
        effort: text(saved.rpe),
    }
    if (kind === 'piece') return fields
    // Minutes that match what the app would fill in were not his, so they keep following the pace.
    return shownMinutes(rx, fields) === num(saved.minutes) ? fields : { ...fields, minutes: num(saved.minutes) }
}

/** The minutes field as shown: his own number, else the estimate or the prescribed minutes. */
export function shownMinutes(rx: Prescription, f: RowFields): string {
    if (f.minutes !== null) return f.minutes
    const easy = rx.items.find(i => i.kind === 'easy')
    if (easy?.kind === 'easy') return num(easy.minutes)
    if (rowKind(rx) === 'timed') {
        const planned = plannedMinutes(rx)
        return planned === null ? '' : num(planned)
    }
    // The estimate is for the whole session, so it says nothing about one that was cut short.
    const pace = parsePace(f.pace)
    return rowKind(rx) === 'intervals' && f.finished && pace !== 'invalid' ? num(estimateRowMinutes(rx, pace)) : ''
}

/** Seconds per 500 m of a distance piece, once both numbers can be read. */
export function workedOutPace(rx: Prescription, f: RowFields): number | null {
    const kind = rowKind(rx)
    if (kind === 'piece') {
        const piece = singlePiece(rx)
        if (!piece.rows) return null
        const seconds = parseTime(f.time)
        const meters = f.finished && piece.meters !== null ? piece.meters : parseMeters(f.meters)
        return meters && seconds ? Math.round((seconds / meters) * 5000) / 10 : null
    }
    if (kind !== 'distance') return null
    const meters = parseMeters(f.meters)
    const minutes = parseMinutes(f.time)
    return meters && minutes ? Math.round(((minutes * 60) / meters) * 5000) / 10 : null
}

/** Seconds per km of a run, once both numbers can be read. A finished test was run over its set distance. */
export function workedOutPacePerKm(rx: Prescription, f: RowFields): number | null {
    const kind = rowKind(rx)
    if (!isRun(rx) || (kind !== 'piece' && kind !== 'timed')) return null
    // Several pieces have rests and jogs in their minutes: a pace per km would mislead.
    if (kind === 'timed' && !isRunWalk(rx)) return null
    let seconds: number | null
    let meters: number | null
    if (kind === 'piece') {
        seconds = parseTime(f.time)
        meters = effectiveMetres(rx, f)
    } else {
        const minutes = parseMinutes(shownMinutes(rx, f))
        seconds = minutes === null ? null : minutes * 60
        meters = parseMeters(f.meters)
    }
    return meters && seconds ? seconds / (meters / 1000) : null
}

/** "That is 5:00 per km." or "That is 1:57.3 per 500 m.", once there is a pace to say. */
export function paceSentence(rx: Prescription, f: RowFields): string | null {
    const perKm = workedOutPacePerKm(rx, f)
    if (perKm !== null) return `That is ${clock(perKm)} per km.`
    const per500 = workedOutPace(rx, f)
    return per500 === null ? null : `That is ${formatPace(per500)} per 500 m.`
}

/** What to send, or one error for each field that is wrong. The server checks it all again. */
export function buildRowInput(rx: Prescription, f: RowFields): { input: RowInput } | { errors: RowErrors } {
    const kind = rowKind(rx)
    const errors: RowErrors = {}
    const blank = (text: string) => text.trim() === ''

    /** A number in its limits, or null with the field's error noted. NaN fails every check. */
    const number = (field: keyof RowErrors, value: number | null, check: (n: number) => string | null) => {
        const problem = check(value ?? Number.NaN)
        if (problem) errors[field] = problem
        return value
    }

    let avgPace: number | null = null
    let meters: number | null = null
    let minutes: number | null
    let seconds: number | undefined
    if (kind === 'piece') {
        const typed = parseTime(f.time)
        if (typed === null) errors.time = 'Enter the time as m:ss.t, like 7:30.0, or h:mm:ss.'
        minutes = typed === null ? null : round2(typed / 60)
        if (typed !== null) {
            seconds = typed
            number('time', minutes, ROW_CHECKS.minutes)
        }
        const run = isRun(rx)
        // Metres are set when the piece is by distance or a test, and he finished it. Otherwise he says how far.
        // A run never insists: the distance is optional, and a finished test's is hidden.
        const asked = metresAsked(rx, f.finished)
        if (asked && !blank(f.meters)) {
            if (parseMeters(f.meters) === null) errors.meters = METRES_ERROR
            else meters = number('meters', parseMeters(f.meters), ROW_CHECKS.meters)
        } else if (asked && f.finished && !run) errors.meters = METRES_ERROR
        const pace = workedOutPace(rx, f)
        if (!errors.meters && !errors.time && pace !== null && parsePace(formatPace(pace)) === 'invalid') {
            errors.time = PACE_WRONG
        }
        const perKm = workedOutPacePerKm(rx, f)
        if (!errors.meters && !errors.time && perKm !== null && !realisticRunPace(perKm, isRunWalk(rx))) errors.time = PACE_WRONG
    } else if (kind === 'distance') {
        if (parseMeters(f.meters) === null) errors.meters = METRES_ERROR
        else meters = number('meters', parseMeters(f.meters), ROW_CHECKS.meters)
        minutes = parseMinutes(f.time)
        if (minutes === null) errors.time = 'Enter the time as m:ss, h:mm:ss or plain minutes.'
        else number('time', minutes, ROW_CHECKS.minutes)
        const pace = workedOutPace(rx, f)
        if (!errors.meters && !errors.time && pace !== null && parsePace(formatPace(pace)) === 'invalid') {
            errors.time = PACE_WRONG
        }
    } else {
        minutes = number('minutes', parseMinutes(shownMinutes(rx, f)), ROW_CHECKS.minutes)
    }
    if (kind === 'timed' && isRun(rx)) {
        // A run has no pace to type. How far he went is optional.
        if (!blank(f.meters)) {
            if (parseMeters(f.meters) === null) errors.meters = METRES_ERROR
            else meters = number('meters', parseMeters(f.meters), ROW_CHECKS.meters)
        }
        const perKm = workedOutPacePerKm(rx, f)
        if (!errors.meters && !errors.minutes && perKm !== null && !realisticRunPace(perKm, isRunWalk(rx))) errors.minutes = PACE_WRONG
    } else if (kind === 'intervals' || kind === 'timed') {
        const pace = parsePace(f.pace)
        if (pace !== 'invalid') avgPace = pace
        else if (!blank(f.pace)) errors.pace = PACE_ERROR
        else if (f.finished) errors.pace = 'Enter your average pace.'
        // A finished session rowed the prescribed distance, so the field is hidden and not sent.
        if (!f.finished && !blank(f.meters)) meters = number('meters', parseMeters(f.meters), ROW_CHECKS.meters)
    }
    // Minutes that wait for the pace are not a second thing to fix.
    if (errors.pace && f.finished && f.minutes === null) delete errors.minutes

    const avgHr = blank(f.hr) ? null : number('hr', parseDecimal(f.hr), ROW_CHECKS.avgHr)
    const rpe = blank(f.effort) ? null : number('effort', parseDecimal(f.effort), ROW_CHECKS.rpe)

    if (Object.keys(errors).length > 0 || minutes === null) return { errors }
    const asksFinished = kind === 'intervals' || kind === 'timed' || kind === 'piece'
    return {
        input: {
            finished: asksFinished ? f.finished : true,
            avgPace,
            minutes,
            ...(seconds === undefined ? {} : { seconds }),
            meters,
            avgHr,
            rpe,
        },
    }
}

const STOPPED = 'Stopped early'

/** A finished row in words. */
export function rowLogLines(rx: Prescription, row: RowInput): string[] {
    const kind = rowKind(rx)
    const lines: string[] = []
    const distance = isRun(rx) ? runDistance : metres
    let pace = row.avgPace
    if (kind === 'distance' && row.meters) {
        lines.push(`${distance(row.meters)} in ${timeText(row.minutes)}`)
        pace = ((row.minutes * 60) / row.meters) * 500
    }
    if (kind === 'intervals') lines.push(row.finished ? 'Finished every rep' : STOPPED)
    const run = isRun(rx)
    let perKm: number | null = null
    if (kind === 'timed') lines.push(row.finished ? finishedLabel(rx) : STOPPED)
    if (kind === 'timed' && run && isRunWalk(rx) && row.meters) perKm = (row.minutes * 60) / (row.meters / 1000)
    if (kind === 'piece') {
        const piece = singlePiece(rx)
        const seconds = row.seconds ?? row.minutes * 60
        const meters = row.meters ?? (row.finished ? piece.meters : null)
        lines.push(row.finished ? finishedLabel(rx) : STOPPED, `Time ${tenthsText(seconds)}`)
        if (meters) {
            lines.push(distance(meters))
            if (piece.rows) pace = (seconds / meters) * 500
            else perKm = seconds / (meters / 1000)
        }
    }
    if (pace !== null) lines.push(`Average ${formatPace(pace)} per 500 m`)
    if (kind !== 'distance' && kind !== 'piece') {
        lines.push(`${num(row.minutes)} ${row.minutes === 1 ? 'minute' : 'minutes'}`)
        if (row.meters !== null) lines.push(distance(row.meters))
    }
    if (perKm !== null) lines.push(`Average ${clock(perKm)} per km`)
    if (row.avgHr !== null) lines.push(`Heart rate ${row.avgHr}`)
    if (row.rpe !== null) lines.push(`Effort ${num(row.rpe)} of 10`)
    return lines
}
