/**
 * Pure decisions behind the Train program actions: the best-guess weights, input checks,
 * settings checks, coach history and error text.
 * No Supabase and no Next in here, so screens may import it. The reads are in train-db.helpers.ts.
 */

import { addDays } from '@/lib/train/dates'
import {
    domainSchema,
    levelSchema,
    type Domain,
    type Level,
    type LiftDef,
    type ProgramDefinition,
    type StartInputs,
} from '@/lib/train/format'
import { BAR_OPTIONS, PLATE_OPTIONS, type Equipment } from '@/lib/train/kit'
import { liftKeysOfCatalogue } from '@/lib/train/lift-keys'
import { isPlates, loadableTotals, type Loading } from '@/lib/train/loading'
import { metres, round6 } from '@/lib/train/numbers'
import { needsRows } from '@/lib/train/runner'

export const BAR_KG = 20
const MAX_LIFT_KG = 500
export const RESTART_FRACTION = 0.9
export const DOMAINS: Domain[] = domainSchema.options

export type TrainSettings = {
    daysPerWeek: number
    levels: Record<Domain, Level>
    weightStepKg: number
    /** Null = none saved: weights round by step, as before. */
    equipment: Equipment | null
}
/** What a save takes: no `equipment` leaves the saved kit as it is; null clears it. */
export type TrainSettingsInput = Omit<TrainSettings, 'equipment'> & { equipment?: Equipment | null }
export type BestGuess = { weight: number | null; older: { weight: number; date: string } | null }
type SetRow = {
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
    logged_at: string | null
}

export function loadingFrom(settings: TrainSettings): Loading {
    const eq = settings.equipment
    if (!eq) return { step: settings.weightStepKg, min: BAR_KG }
    return {
        kind: 'plates',
        // plates go on in pairs
        plates: eq.plates.map(p => ({ kg: p.kg, perSide: Math.floor(p.count / 2) })),
        bars: eq.liftBars,
        defaultBar: defaultBar(eq.bars),
    }
}

/** The bar a lift uses when it has none of its own: 20 kg if ticked, else the heaviest. */
export const defaultBar = (bars: number[]) => (bars.includes(BAR_KG) ? BAR_KG : Math.max(...bars))

export const MAX_PLATE_COUNT = 20
const PLATE_COUNTS = `Plate counts are 0 to ${MAX_PLATE_COUNT}.`

export function validateEquipment(e: Equipment): string | null {
    if (typeof e !== 'object' || e === null) return 'Pick at least one bar.'
    if (!Array.isArray(e?.bars) || e.bars.length < 1) return 'Pick at least one bar.'
    if (!e.bars.every(b => BAR_OPTIONS.includes(b))) return 'Pick bars from the list.'
    if (!Array.isArray(e.plates)) return PLATE_COUNTS
    // Also caps the list at the number of sizes.
    if (new Set(e.plates.map(p => p?.kg)).size !== e.plates.length) return 'Each plate size once.'
    for (const p of e.plates) {
        if (!PLATE_OPTIONS.includes(p?.kg)) return 'Pick plates from the list.'
        if (!Number.isInteger(p.count) || p.count < 0 || p.count > MAX_PLATE_COUNT) return PLATE_COUNTS
    }
    return null
}

/** Every lift gets a bar he ticked: its own if still ticked, else 20 kg if ticked, else the heaviest. */
export function normaliseEquipment(e: Equipment, liftKeys: string[]): Equipment {
    const fallback = defaultBar(e.bars)
    const liftBars = Object.fromEntries(
        liftKeys.map(key => [key, e.bars.includes(e.liftBars?.[key]) ? e.liftBars[key] : fallback]),
    )
    return { ...e, liftBars }
}

const floorToStep = (weight: number, step: number) => round6(Math.floor(weight / step + 1e-9) * step)

/** With plates: the largest total he can build that is no more than the weight, never under the bar. */
function floorToLoading(weight: number, loading: Loading | number, lift: string): number {
    if (typeof loading === 'number') return floorToStep(weight, loading)
    if (!isPlates(loading)) return floorToStep(weight, loading.step)
    const totals = loadableTotals(loading, lift)
    return [...totals].reverse().find((t) => t <= weight + 1e-9) ?? totals[0]
}

/**
 * What the athlete could lift for 5 reps. Only finished sets of 1-10 reps count; longer sets
 * overestimate. A set from the last 28 days gives `weight`; if there is none, `older` holds the
 * best of the last year. A date is the date part of `logged_at` (UTC): the server knows no timezone,
 * and `today` is the athlete's local date, so a set logged up to one day after `today` still counts.
 */
export function bestFiveRep(sets: SetRow[], lift: LiftDef, today: string, loading: Loading | number = 2.5, liftKey = ''): BestGuess {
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
        const estimate = floorToLoading((kg * (1 + reps / 30)) / (1 + 5 / 30), loading, liftKey)
        if (estimate <= 0) continue
        if (date >= recentFrom && (recent === null || estimate > recent)) recent = estimate
        if (year === null || estimate > year.weight) year = { weight: estimate, date }
    }
    return { weight: recent, older: recent === null ? year : null }
}

const liftSentence = (name: string) =>
    `Enter the most you can lift for 5 reps on ${name}, between ${BAR_KG} and ${MAX_LIFT_KG} kg.`

export const TARGET_SENTENCE = 'Enter a 5K time between 12:00 and 60:00, like 28:00.'

const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

const FIVE_K_MIN = 12 * 60
const FIVE_K_MAX = 60 * 60

/** One plain sentence for the first thing wrong with the start inputs, or null. */
export function validateInputs(def: ProgramDefinition, inputs: StartInputs): string | null {
    for (const [key, lift] of Object.entries(def.lifts)) {
        const v = inputs.bests?.[key]
        if (!ok(v) || v < BAR_KG || v > MAX_LIFT_KG) return liftSentence(lift.name)
    }
    if (inputs.targetFiveK != null && !(ok(inputs.targetFiveK) && inputs.targetFiveK >= FIVE_K_MIN && inputs.targetFiveK <= FIVE_K_MAX)) {
        return TARGET_SENTENCE
    }
    if (!needsRows(def)) return null

    // Anything can arrive from the client, whatever the type says.
    const rowed = inputs.rowed ?? []
    if (!Array.isArray(rowed) || rowed.length < 1 || rowed.length > 3) return 'Enter between 1 and 3 recent rows.'
    if (rowed.some(p => !ok(p?.meters) || p.meters < 500 || p.meters > 100_000)) {
        return 'Each row must be between 500 and 100,000 m.'
    }
    if (!rowed.some(p => p.meters >= 5000)) return 'Add at least one row of 5 km or longer.'
    for (const p of rowed) {
        const pace = ok(p.seconds) ? (p.seconds / p.meters) * 500 : NaN
        if (!(pace >= 80 && pace <= 240)) {
            return `Check the time for ${metres(p.meters)}: that pace is not realistic.`
        }
    }
    return null
}

/** One level for each domain there is. */
export const levelsBy = (pick: (domain: Domain) => Level): Record<Domain, Level> =>
    Object.fromEntries(DOMAINS.map(d => [d, pick(d)])) as Record<Domain, Level>

export function defaultSettings(availableDays: number | null): TrainSettings {
    const days = availableDays == null || !Number.isFinite(availableDays) ? 4 : Math.round(availableDays)
    return {
        daysPerWeek: Math.min(7, Math.max(1, days)),
        levels: levelsBy(() => 'intermediate'),
        weightStepKg: 2.5,
        equipment: null,
    }
}

export function validateSettings(input: TrainSettingsInput): string | null {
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

/**
 * Picked weekdays, 1 (Monday) to 7 (Sunday): sorted, each once. Null when the input is anything
 * but a list of them.
 */
export function cleanDays(input: unknown): number[] | null {
    if (!Array.isArray(input)) return null
    const days: unknown[] = [...new Set(input)]
    const valid = days.every((d): d is number => ok(d) && Number.isInteger(d) && d >= 1 && d <= 7)
    return valid ? days.sort((a, b) => a - b) : null
}

/** Settings as saved: levels missing or unknown fall back to intermediate. */
/** What is stored: only the known fields, every catalogue lift on a ticked bar. */
export function cleanEquipment(e: Equipment): Equipment {
    return normaliseEquipment(
        { bars: e.bars, plates: e.plates.map(({ kg, count }) => ({ kg, count })), liftBars: e.liftBars },
        liftKeysOfCatalogue(),
    )
}

function equipmentFrom(value: unknown): Equipment | null {
    if (value == null) return null
    const e = value as Equipment
    const shaped = typeof e === 'object' && Array.isArray(e.bars) && Array.isArray(e.plates) && e.liftBars != null && typeof e.liftBars === 'object'
    // A stored bar that is no longer a ticked one reads as one that is.
    if (shaped && validateEquipment(e) === null) return normaliseEquipment(e, liftKeysOfCatalogue())
    console.error('train_settings.equipment is malformed; using none')
    return null
}

export function settingsFromRow(row: { days_per_week: number; levels: unknown; weight_step_kg: number; equipment?: unknown }): TrainSettings {
    const levels = (row.levels && typeof row.levels === 'object' ? row.levels : {}) as Record<string, unknown>
    return {
        daysPerWeek: row.days_per_week,
        levels: levelsBy(d => {
            const parsed = levelSchema.safeParse(levels[d])
            return parsed.success ? parsed.data : 'intermediate'
        }),
        weightStepKg: Number(row.weight_step_kg),
        equipment: equipmentFrom(row.equipment),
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

export const SESSION_NOT_FOUND = 'That session was not found.'
export const PROGRAM_NOT_FOUND = 'That program was not found.'
export const PROGRAM_ENDED = 'That program has ended. Start it again from the catalogue.'
export const LOAD_FAILED = 'Could not load. Try again.'
export const SAVE_FAILED = 'Could not save. Try again.'
export const STAYS_FINISHED = 'This session finished the program, so it stays finished.'

const FRIENDLY: [string, string][] = [
    ['enrolment not found', PROGRAM_NOT_FOUND],
    ['enrolment not active', 'That program is not active.'],
    ['enrolment changed', 'Your program changed on another screen. Reload and try again.'],
    ['program already active', 'You already have an active program for this. Reload and try again.'],
    ['session still open', 'Finish or discard your open session first.'],
    ['session not correctable', 'This session can no longer be corrected.'],
    ['program stays finished', STAYS_FINISHED],
    ['session not found', SESSION_NOT_FOUND],
    ['set not found', 'That set is not part of this session.'],
]

export function friendlyTrainError(message: string): string {
    const hit = FRIENDLY.find(([raw]) => message.includes(raw))
    if (hit) return hit[1]
    console.error('Train database error:', message)
    return SAVE_FAILED
}

export const fail = (error: string): { success: false; error: string } => ({ success: false, error })
export const dbFail = (message: string) => fail(friendlyTrainError(message))
