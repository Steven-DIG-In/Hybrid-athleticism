import {
    estimateRowMinutes,
    PACE_ERROR,
    parsePace,
    ROW_CHECKS,
    type RowInput,
} from '@/lib/actions/train-sessions.helpers'
import type { Prescription } from '@/lib/train/format'
import { formatPace } from '@/lib/train/runner-rower'
import { metres, num } from './program-text'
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
/** The first wrong field, reading down the form. */
export const firstWrongRowField = (errors: RowErrors) => ON_SCREEN.find(f => errors[f]) ?? null

/** Which questions a row asks. */
export function rowKind(rx: Prescription): 'intervals' | 'distance' | 'easy' {
    if (rx.items.some(i => i.kind === 'intervals')) return 'intervals'
    return rx.items.some(i => i.kind === 'distance') ? 'distance' : 'easy'
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** 41.28 minutes -> "41:17"; from an hour on "1:02:30". */
function timeText(minutes: number): string {
    const total = Math.round(minutes * 60)
    const pad = (n: number) => String(n).padStart(2, '0')
    const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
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
    if (!saved) return { finished: true, pace: '', minutes: null, meters: '', time: '', hr: '', effort: '' }
    const pace = saved.avgPace === null ? '' : formatPace(saved.avgPace)
    const text = (n: number | null) => (n === null ? '' : num(n))
    const fields: RowFields = {
        finished: saved.finished,
        pace,
        minutes: null,
        meters: text(saved.meters),
        time: rowKind(rx) === 'distance' ? timeText(saved.minutes) : '',
        hr: text(saved.avgHr),
        effort: text(saved.rpe),
    }
    // Minutes that match what the app would fill in were not his, so they keep following the pace.
    return shownMinutes(rx, fields) === num(saved.minutes) ? fields : { ...fields, minutes: num(saved.minutes) }
}

/** The minutes field as shown: his own number, else the estimate or the prescribed minutes. */
export function shownMinutes(rx: Prescription, f: RowFields): string {
    if (f.minutes !== null) return f.minutes
    const easy = rx.items.find(i => i.kind === 'easy')
    if (easy?.kind === 'easy') return num(easy.minutes)
    // The estimate is for the whole session, so it says nothing about one that was cut short.
    const pace = parsePace(f.pace)
    return rowKind(rx) === 'intervals' && f.finished && pace !== 'invalid' ? num(estimateRowMinutes(rx, pace)) : ''
}

/** Seconds per 500 m of a distance piece, once both numbers can be read. */
export function workedOutPace(rx: Prescription, f: RowFields): number | null {
    if (rowKind(rx) !== 'distance') return null
    const meters = parseMeters(f.meters)
    const minutes = parseMinutes(f.time)
    return meters && minutes ? Math.round(((minutes * 60) / meters) * 5000) / 10 : null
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
    if (kind === 'distance') {
        if (parseMeters(f.meters) === null) errors.meters = METRES_ERROR
        else meters = number('meters', parseMeters(f.meters), ROW_CHECKS.meters)
        minutes = parseMinutes(f.time)
        if (minutes === null) errors.time = 'Enter the time as m:ss, h:mm:ss or plain minutes.'
        else number('time', minutes, ROW_CHECKS.minutes)
        const pace = workedOutPace(rx, f)
        if (!errors.meters && !errors.time && pace !== null && parsePace(formatPace(pace)) === 'invalid') {
            errors.time = 'Check the distance and the time: that pace is not realistic.'
        }
    } else {
        minutes = number('minutes', parseMinutes(shownMinutes(rx, f)), ROW_CHECKS.minutes)
    }
    if (kind === 'intervals') {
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
    return { input: { finished: kind === 'intervals' ? f.finished : true, avgPace, minutes, meters, avgHr, rpe } }
}

/** A finished row in words. */
export function rowLogLines(rx: Prescription, row: RowInput): string[] {
    const kind = rowKind(rx)
    const lines: string[] = []
    let pace = row.avgPace
    if (kind === 'distance' && row.meters) {
        lines.push(`${metres(row.meters)} in ${timeText(row.minutes)}`)
        pace = ((row.minutes * 60) / row.meters) * 500
    }
    if (kind === 'intervals') lines.push(row.finished ? 'Finished every rep' : 'Did not finish every rep')
    if (pace !== null) lines.push(`Average ${formatPace(pace)} per 500 m`)
    if (kind !== 'distance') {
        lines.push(`${num(row.minutes)} ${row.minutes === 1 ? 'minute' : 'minutes'}`)
        if (row.meters !== null) lines.push(metres(row.meters))
    }
    if (row.avgHr !== null) lines.push(`Heart rate ${row.avgHr}`)
    if (row.rpe !== null) lines.push(`Effort ${num(row.rpe)} of 10`)
    return lines
}
