import type { Loading } from '@/lib/train/loading'
import type { Prescription, ProgramDefinition, RowedPiece, StartInputs } from '@/lib/train/format'
import { round1 } from '@/lib/train/numbers'
import { needsRows, prescribe, start } from '@/lib/train/runner'
import { BAR_KG, validateInputs, type BestGuess } from '@/lib/actions/train-programs.helpers'
import type { ProgramStart } from '@/lib/actions/train-programs.actions'
import type { ActionResult } from '@/lib/types/training.types'
import { loadErrorSentence } from './program-text'
import { NO_CONNECTION } from '@/components/workout/blank-session.state'

/**
 * State and parsing for the start form, kept out of the .tsx so Vitest can run it.
 * Everything typed is text until it passes through here.
 */

export type StartFields = {
    lifts: Record<string, string>
    rows: { meters: string; time: string }[]
    /** Only for a program that asks for a target 5K. Blank is none. */
    targetFiveK?: string
}

export const MAX_ROWS = 3
export const liftField = (key: string) => `lift:${key}`
export const rowField = (index: number, part: 'meters' | 'time') => `row:${index}:${part}`
export const targetField = 'target-5k'
export const TARGET_LABEL = 'Target 5K time (optional)'
export const TARGET_HINT = 'Like 28:00. It shows your 5K race pace on the 400 m repeats.'
const TARGET_ERROR = 'Enter the time as m:ss, like 28:00.'

/** "62,5" and "62.5" both give 62.5. Blank, words and negatives give null. */
export function parseDecimal(raw: string): number | null {
    const text = raw.trim().replace(',', '.')
    if (!/^\d+(\.\d+)?$/.test(text)) return null
    return Number(text)
}

/** "10000" or "10,000". A decimal point is not a distance. */
export function parseMeters(raw: string): number | null {
    const text = raw.trim()
    if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(text)) return null
    return Number(text.replace(/,/g, ''))
}

/** "m:ss.t" or "h:mm:ss" (a comma may stand for the point) to seconds, to 0.1. */
export function parseTime(raw: string): number | null {
    const parts = raw.trim().split(':')
    if (parts.length < 2 || parts.length > 3) return null
    const seconds = parts[parts.length - 1].replace(',', '.')
    if (!/^[0-5]\d(\.\d+)?$/.test(seconds)) return null
    const minutes = parts[parts.length - 2]
    const hours = parts.length === 3 ? parts[0] : '0'
    if (!/^\d{1,3}$/.test(minutes) || !/^\d{1,2}$/.test(hours)) return null
    if (parts.length === 3 && !/^[0-5]\d$/.test(minutes)) return null
    const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)
    return round1(total)
}

const LIFT_ERROR = 'Enter a number of kilograms, like 62.5.'
export const METRES_ERROR = 'Enter the distance in metres, like 10000.'
const TIME_ERROR = 'Enter the time as m:ss.t, like 41:16.9, or h:mm:ss.'

/**
 * Reads the typed fields. It only parses: one error per field, keyed by field name. The ranges
 * are checked by validateInputs (see readStartForm), so the limits live in one place.
 */
export function buildInputs(fields: StartFields): { inputs: StartInputs } | { errors: Record<string, string> } {
    const errors: Record<string, string> = {}
    const bests: Record<string, number> = {}
    for (const [key, text] of Object.entries(fields.lifts)) {
        const value = parseDecimal(text)
        if (value === null) errors[liftField(key)] = LIFT_ERROR
        else bests[key] = value
    }

    const rowed: RowedPiece[] = []
    fields.rows.forEach((row, i) => {
        // Extra rows left empty are ignored; the first one is always needed.
        if (i > 0 && row.meters.trim() === '' && row.time.trim() === '') return
        const meters = parseMeters(row.meters)
        const seconds = parseTime(row.time)
        if (meters === null) errors[rowField(i, 'meters')] = METRES_ERROR
        if (seconds === null) errors[rowField(i, 'time')] = TIME_ERROR
        if (meters !== null && seconds !== null) rowed.push({ meters, seconds })
    })

    let targetFiveK: number | undefined
    if (fields.targetFiveK !== undefined && fields.targetFiveK.trim() !== '') {
        const seconds = parseTime(fields.targetFiveK)
        if (seconds === null) errors[targetField] = TARGET_ERROR
        else targetFiveK = seconds
    }

    return Object.keys(errors).length > 0
        ? { errors }
        : { inputs: { bests, rowed, ...(targetFiveK !== undefined ? { targetFiveK } : {}) } }
}

type StartRead = {
    /** Set once every field parses; the ranges may still be wrong (see formError). */
    inputs: StartInputs | null
    errors: Record<string, string>
    /** The first range problem found by validateInputs, or null. */
    formError: string | null
    /** Parsed and in range: safe to preview and to save. */
    valid: boolean
}

export function readStartForm(def: ProgramDefinition, fields: StartFields): StartRead {
    const built = buildInputs(fields)
    if ('errors' in built) return { inputs: null, errors: built.errors, formError: null, valid: false }
    const formError = validateInputs(def, built.inputs)
    return { inputs: built.inputs, errors: {}, formError, valid: formError === null }
}

const GOOD_ROW: RowedPiece = { meters: 5000, seconds: 1200 }

/**
 * Element id of the first wrong field, reading down the form, or null. validateInputs gives one
 * sentence and no field, so each value is tried on its own beside good ones.
 */
export function firstWrongFieldId(def: ProgramDefinition, fields: StartFields, read: StartRead): string | null {
    const id = (field: string) => field.replaceAll(':', '-')
    const [unreadable] = Object.keys(read.errors)
    if (unreadable) return id(unreadable)
    if (read.formError === null || !read.inputs) return null

    const { bests } = read.inputs
    for (const key of Object.keys(def.lifts)) {
        const others = Object.fromEntries(Object.keys(def.lifts).map((k) => [k, BAR_KG]))
        if (validateInputs(def, { bests: { ...others, [key]: bests[key] }, rowed: [GOOD_ROW] })) return id(liftField(key))
    }
    const fails = (piece: RowedPiece) => validateInputs(def, { bests, rowed: [piece, GOOD_ROW] }) !== null
    for (const [i, row] of fields.rows.entries()) {
        const meters = parseMeters(row.meters)
        const seconds = parseTime(row.time)
        if (meters === null || seconds === null) continue // an extra row left blank
        // At a good pace only the distance can still be wrong.
        if (fails({ meters, seconds: (meters / 500) * 120 })) return id(rowField(i, 'meters'))
        if (fails({ meters, seconds })) return id(rowField(i, 'time'))
    }
    if (read.inputs.targetFiveK != null) {
        const others = Object.fromEntries(Object.keys(def.lifts).map((k) => [k, BAR_KG]))
        const alone = { bests: others, rowed: [GOOD_ROW, GOOD_ROW], targetFiveK: read.inputs.targetFiveK }
        if (validateInputs(def, alone)) return id(targetField)
    }
    // Each row is fine by itself: together they lack a long one.
    return id(rowField(0, 'meters'))
}

/** The first session, worked out on the phone. A preview only: the server works it out again. */
export function previewFirstSession(def: ProgramDefinition, inputs: StartInputs, loading: Loading): Prescription {
    return prescribe(def, start(def, inputs), { variant: 'full', loading })
}

/** Only a best from the last 28 days is filled in. An older one is a hint, never a value. */
export function initialFields(def: ProgramDefinition, bests: Record<string, BestGuess>): StartFields {
    const lifts = Object.fromEntries(
        Object.keys(def.lifts).map((key) => [key, bests[key]?.weight != null ? String(bests[key].weight) : ''])
    )
    return {
        lifts,
        rows: needsRows(def) ? [{ meters: '', time: '' }] : [],
        ...(def.askTargetFiveK ? { targetFiveK: '' } : {}),
    }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 2026-10-12 -> "12 Oct". */
export function shortDate(date: string): string {
    const [, month, day] = date.split('-').map(Number)
    return `${day} ${MONTHS[month - 1]}`
}

const NOTHING_LOGGED = 'No sets of 1 to 10 reps logged in the last year. Enter your best guess.'

export function bestHint(guess: BestGuess | undefined): string {
    if (guess?.weight != null) {
        return 'Estimated from what you logged in the last 28 days. Change it if it looks wrong.'
    }
    if (guess?.older) {
        return `Estimated best for 5 reps: ${guess.older.weight} kg, from ${shortDate(guess.older.date)}. That is over 28 days ago, so check it still holds.`
    }
    return NOTHING_LOGGED
}

export const liftLabel = (name: string) => `${name}: most you can lift for 5 reps (kg)`

export function oldBlockSentence(block: NonNullable<ProgramStart['oldBlock']>): string {
    const head = `Close "${block.name}". Your history stays.`
    if (block.unlogged === 0) return head
    const sessions = block.unlogged === 1 ? '1 unlogged session' : `${block.unlogged} unlogged sessions`
    return `${head} Its ${sessions} will be marked as missed.`
}

export const replaceSentence = (replaces: NonNullable<ProgramStart['replaces']>) =>
    `This stops ${replaces.name}. Its history stays.`

export const ROWER_EXPLANATION =
    'These set your first target pace. We need one recent row of 5 km or longer. A longer one, such as 10 km, helps set the target for the long interval sessions.'

export const blockNotClosedSentence = (programName: string, blockName: string) =>
    `${programName} is started, but "${blockName}" could not be closed.`

export const MAY_HAVE_STARTED = 'It may have started all the same. Check the dashboard before trying again.'

type StartOutcome =
    | { kind: 'ignore' }
    | { kind: 'done' }
    | { kind: 'block' }
    | { kind: 'error'; message: string; maybeStarted: boolean }

/**
 * What the screen does with the answer to Start. Once he has left the screen it does nothing:
 * the program may be saved, but the answer must not pull him anywhere.
 */
export function startOutcome(
    result: ActionResult<{ enrolmentId: string; blockError: string | null }>,
    stillHere: boolean
): StartOutcome {
    if (!stillHere) return { kind: 'ignore' }
    if (!result.success) {
        return { kind: 'error', message: loadErrorSentence(result.error), maybeStarted: result.error === NO_CONNECTION }
    }
    return result.data.blockError ? { kind: 'block' } : { kind: 'done' }
}

type CloseRetryOutcome = { kind: 'ignore' } | { kind: 'done' } | { kind: 'failed' }

/** Try again on a block that did not close. "Block already closed" means an earlier reply was lost. */
export function closeRetryOutcome(result: ActionResult<unknown>, stillHere: boolean): CloseRetryOutcome {
    if (!stillHere) return { kind: 'ignore' }
    if (result.success || result.error === 'Block already closed') return { kind: 'done' }
    return { kind: 'failed' }
}
