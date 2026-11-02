/**
 * Sync helpers and types for blank-session.actions.ts. 'use server' files may
 * only export async functions, so everything else lives here.
 */

const MAX_REPS = 1000
const MAX_WEIGHT_KG = 9999.99 // exercise_sets.actual_weight_kg is NUMERIC(6,2)

export interface AddBlankSetInput {
    /** Client-generated UUID. Makes a retry after a lost response idempotent. */
    clientSetId: string
    workoutId: string
    exerciseName: string
    actualReps: number
    actualWeightKg: number | null
    rirActual: number | null
}

export interface MovementSuggestion {
    name: string
    muscleGroup: string | null
}

export function isLocalDate(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
}

/** Trims and collapses whitespace. Returns '' for a blank name. */
export function normalizeMovementName(raw: string): string {
    return raw.trim().replace(/\s+/g, ' ')
}

/** Escapes LIKE wildcards so `ilike` is a case-insensitive exact match. */
export function escapeIlike(value: string): string {
    return value.replace(/[\\%_]/g, c => `\\${c}`)
}

/**
 * Reads a number typed on a phone. Portuguese keyboards produce "62,5" from
 * inputMode="decimal", so a comma is a decimal point here. Empty is null, which
 * for weight means bodyweight.
 */
export function parseNumberInput(raw: string): number | null | 'invalid' {
    const text = raw.trim().replace(',', '.')
    if (text === '') return null
    if (!/^\d*\.?\d+$|^\d+\.$/.test(text)) return 'invalid'
    return Number(text)
}

export function validateSetInput(input: AddBlankSetInput): string | null {
    if (!normalizeMovementName(input.exerciseName)) return 'Enter a movement name'
    if (!Number.isInteger(input.actualReps) || input.actualReps < 1 || input.actualReps > MAX_REPS) {
        return 'Reps must be a whole number of at least 1'
    }
    if (input.actualWeightKg != null) {
        if (!Number.isFinite(input.actualWeightKg) || input.actualWeightKg < 0 || input.actualWeightKg > MAX_WEIGHT_KG) {
            return 'Weight is out of range'
        }
    }
    if (input.rirActual != null && (input.rirActual < 0 || input.rirActual > 10)) {
        return 'RIR is out of range'
    }
    return null
}

export interface BlankCompletion {
    completedAtIso: string
    completedDate: string
    durationMinutes: number
}

/**
 * A session left open overnight must not read as a 14-hour workout, so the session
 * ends at its last logged set, on the day it was scheduled, not when End was tapped.
 */
export function computeBlankCompletion(args: {
    createdAt: string
    scheduledDate: string
    setLoggedAts: string[]
}): BlankCompletion {
    const started = Date.parse(args.createdAt)
    const last = Math.max(...args.setLoggedAts.map(t => Date.parse(t)))
    return {
        completedAtIso: new Date(last).toISOString(),
        completedDate: args.scheduledDate,
        durationMinutes: Math.max(1, Math.round((last - started) / 60_000)),
    }
}
