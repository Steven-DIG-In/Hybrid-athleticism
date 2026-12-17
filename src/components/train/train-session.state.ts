import { inPlanOrder, NOTHING_LOGGED, plannedSets, validateSet } from '@/lib/actions/train-sessions.helpers'
import type { Prescription } from '@/lib/train/format'
import { num } from '@/lib/train/numbers'
import type { ExerciseSet } from '@/lib/types/database.types'
import { parseDecimal } from './start-form.state'

/**
 * State of the lifting logger and its correction, kept out of the .tsx so Vitest can run it.
 * What he types stays text until `readSet`, so a half-typed number is never lost.
 */

type SetStatus = 'planned' | 'saving' | 'saved' | 'failed'
type Texts = { weight: string; reps: string }

export type TrainSet = {
    id: string
    /** Place of its lift in `rx.items`. */
    item: number
    setNumber: number
    target: { reps: number; weight: number }
    /** The set that moves the lift. */
    progresses: boolean
    weightText: string
    repsText: string
    /** What cancelling a change goes back to: the plan, then whatever was last sent. */
    base: Texts
    status: SetStatus
    /** The server has this set as logged, with these numbers or earlier ones. */
    logged: boolean
    /** Being marked as not done. */
    clearing: boolean
    editing: boolean
    /** Number of the newest save or clearing. The answer to an older one is ignored. */
    saveNo: number
    isPr: boolean
    /** The day of the tap that first sent these numbers, or null before any. */
    day: string | null
    /** What is wrong with the numbers in the editor. */
    error: string | null
    /** Why the newest save failed. Null with status 'failed': it comes from an earlier visit. */
    failure: string | null
    /** What the server has, when the set came back from an earlier visit with other numbers. */
    savedAs: Texts | null
}

export type SetAction =
    | { type: 'open' | 'close' | 'cancel'; id: string }
    | { type: 'type'; id: string; field: 'weight' | 'reps'; text: string }
    | { type: 'invalid'; id: string; error: string }
    | { type: 'save'; id: string; no: number; reps: number; weight: number; day: string }
    | { type: 'saved'; id: string; no: number; isPr: boolean }
    | { type: 'failed'; id: string; no: number; error: string }
    | { type: 'clear' | 'cleared'; id: string; no: number }
    | { type: 'clearFailed'; id: string; no: number; error: string }
/** Badges of sets already saved, judged again after another one changed. */
type BadgesAction = { type: 'badges'; badges: Record<string, boolean> }

export const textsOf = (weight: number, reps: number): Texts => ({ weight: num(weight), reps: String(reps) })

export const textLabel = ({ weight, reps }: Texts) => `${weight} kg × ${reps}`

/**
 * One entry per prescribed set, in order. While logging, a set not logged yet is filled in from
 * the plan; in a correction it starts empty, because filling it in would look like a logged set.
 */
export function setsFromSession(
    rx: Prescription,
    rows: ExerciseSet[],
    { correcting = false }: { correcting?: boolean } = {},
): TrainSet[] {
    const itemOf = rx.items.flatMap((item, i) => (item.kind === 'lift' ? item.sets.map(() => i) : []))
    const ordered = inPlanOrder(rx, rows)
    return plannedSets(rx).flatMap((plan, i) => {
        const row = ordered.find(r => r.exercise_name === plan.exerciseName && r.set_number === plan.setNumber)
        if (!row) return []
        const logged = row.logged_at !== null && row.actual_reps !== null && row.actual_weight_kg !== null
        const base = logged
            ? textsOf(row.actual_weight_kg!, row.actual_reps!)
            : correcting ? { weight: '', reps: '' } : textsOf(plan.weight, plan.reps)
        return [{
            id: row.id,
            item: itemOf[i],
            setNumber: plan.setNumber,
            target: { reps: plan.reps, weight: plan.weight },
            progresses: plan.progresses,
            weightText: base.weight,
            repsText: base.reps,
            base,
            status: logged ? 'saved' as const : 'planned' as const,
            logged,
            clearing: false,
            editing: false,
            saveNo: 0,
            isPr: logged && row.is_pr === true,
            day: null,
            error: null,
            failure: null,
            savedAs: null,
        }]
    })
}

function change(set: TrainSet, action: SetAction): TrainSet {
    switch (action.type) {
        case 'open':
            return { ...set, editing: true }
        case 'close':
            return { ...set, editing: false }
        case 'cancel':
            return { ...set, editing: false, weightText: set.base.weight, repsText: set.base.reps, error: null }
        case 'type':
            return { ...set, error: null, ...(action.field === 'weight' ? { weightText: action.text } : { repsText: action.text }) }
        case 'invalid':
            return { ...set, editing: true, error: action.error }
        case 'save': {
            const base = textsOf(action.weight, action.reps)
            return {
                ...set, base, weightText: base.weight, repsText: base.reps,
                status: 'saving', clearing: false, editing: false, saveNo: action.no, isPr: false,
                day: action.day, error: null, failure: null,
            }
        }
        // He may have opened the set again meanwhile, so an answer touches neither the texts nor `error`.
        case 'saved':
            return action.no === set.saveNo ? { ...set, status: 'saved', logged: true, isPr: action.isPr, failure: null } : set
        case 'failed':
            return action.no === set.saveNo ? { ...set, status: 'failed', failure: action.error } : set
        case 'clear':
            return {
                ...set, clearing: true, editing: false, saveNo: action.no, error: null,
                weightText: set.base.weight, repsText: set.base.reps,
            }
        case 'cleared': {
            if (action.no !== set.saveNo) return set
            const base = textsOf(set.target.weight, set.target.reps)
            return {
                ...set, base, status: 'planned', logged: false, clearing: false, isPr: false,
                day: null, failure: null, savedAs: null,
                ...(set.editing ? {} : { weightText: base.weight, repsText: base.reps }),
            }
        }
        case 'clearFailed':
            return action.no === set.saveNo
                ? { ...set, clearing: false, editing: true, error: `Still logged. ${action.error}` }
                : set
    }
}

export function trainSetsReducer(state: TrainSet[], action: SetAction | BadgesAction): TrainSet[] {
    if (action.type === 'badges') {
        return state.map(set => (set.status === 'saved' ? { ...set, isPr: action.badges[set.id] ?? set.isPr } : set))
    }
    return state.map(set => (set.id === action.id ? change(set, action) : set))
}

const isChanged = (set: TrainSet) => set.weightText !== set.base.weight || set.repsText !== set.base.reps

/** Numbers typed but not sent, or an error about them: something to undo. */
export const canUndo = (set: TrainSet) => !set.clearing && (isChanged(set) || set.error !== null)

/** What the tick of a set does. One being saved waits, so a double tap does not take it back. */
export function tickAction(set: TrainSet): 'save' | 'clear' | 'wait' {
    if (set.status === 'saving' || set.clearing) return 'wait'
    return set.status === 'saved' && !isChanged(set) ? 'clear' : 'save'
}

/** The sentence under a set that is not saved. */
export function failureText(set: TrainSet): string | null {
    if (set.status !== 'failed' || set.clearing) return null
    const [what, todo] =
        set.failure !== null ? [`Not saved. ${set.failure}`, 'Tap the tick to try again.']
        : set.savedAs ? [`Not saved yet. The saved set is ${textLabel(set.savedAs)}.`, 'Tap the tick to replace it.']
        : ['Not saved yet.', 'Tap the tick to save it.']
    return set.editing ? what : `${what} ${todo}`
}

/**
 * The day a save belongs to. Trying the same numbers again keeps the day they were first sent on;
 * changed numbers are a new tap.
 */
export function dayToSend(set: TrainSet, read: { reps: number; weight: number }, today: string): string {
    const sent = textsOf(read.weight, read.reps)
    const same = sent.weight === set.base.weight && sent.reps === set.base.reps
    return same && isUnsaved(set) && set.day ? set.day : today
}

type SetRead = { ok: true; reps: number; weight: number } | { ok: false; error: string }

export function readSet(set: Pick<TrainSet, 'weightText' | 'repsText'>): SetRead {
    const weight = parseDecimal(set.weightText)
    if (weight === null) return { ok: false, error: 'Enter the weight as a number, like 62.5.' }
    const reps = parseDecimal(set.repsText)
    if (reps === null) return { ok: false, error: 'Enter the reps as a whole number.' }
    const problem = validateSet(reps, weight)
    return problem ? { ok: false, error: problem } : { ok: true, reps, weight }
}

/** One press of plus or minus. A field with no number in it starts from the planned one. */
export function stepText(text: string, by: number, planned: number): string {
    const value = parseDecimal(text)
    return num(value === null ? planned : Math.max(0, value + by))
}

export function setLabel(set: TrainSet): string {
    if (set.weightText.trim() === '' && set.repsText.trim() === '') return 'Not logged'
    return textLabel({ weight: set.weightText, reps: set.repsText })
}

/** The server has not confirmed these numbers, and he still wants them. */
export const isUnsaved = (set: TrainSet) => !set.clearing && (set.status === 'saving' || set.status === 'failed')
export const hasUnsavedSets = (sets: TrainSet[]) => sets.some(isUnsaved)

type Finish = { ok: true; unlogged: number } | { ok: false; reason: string; item?: number }

/** Whether the session can be finished. `item` is the lift with the set that is in the way. */
export function canFinish(sets: TrainSet[]): Finish {
    const blocked = (test: (set: TrainSet) => boolean, reason: string): Finish | null => {
        const set = sets.find(test)
        return set ? { ok: false, reason, item: set.item } : null
    }
    const unlogged = sets.filter(s => s.status === 'planned').length
    return blocked(s => s.status === 'failed' && !s.clearing, 'A set is not saved. Tap its tick to try again before you finish.')
        ?? blocked(s => s.status === 'saving' || s.clearing, 'A set is still being saved. Wait a moment.')
        // An error is a change too: numbers that cannot be read, or a set that could not be cleared.
        ?? blocked(canUndo, 'You changed a set but did not tick it. Tick it, or undo the change.')
        ?? (unlogged === sets.length ? { ok: false, reason: NOTHING_LOGGED } : { ok: true, unlogged })
}

/** The lift to show first: the first one with a set still to do. */
export const firstOpenItem = (sets: TrainSet[]): number =>
    (sets.find(s => s.status !== 'saved') ?? sets[0])?.item ?? 0

/** Why Finish was refused, as long as that is still true. */
export function refusal(refused: boolean, sets: TrainSet[]): string | null {
    const check = canFinish(sets)
    return refused && !check.ok ? check.reason : null
}

/** Asked once before finishing early, or null when every set is logged. */
export function finishQuestion(sets: TrainSet[]): string | null {
    const left = sets.filter(s => s.status === 'planned')
    if (left.length === 0) return null
    const question = `You have ${left.length} ${left.length === 1 ? 'set' : 'sets'} left. Finish anyway?`
    // Only the counting set decides: a lift with that one done moves, whatever else is left.
    return left.some(s => s.progresses)
        ? `${question} A lift keeps its weight if the set that counts is not done.`
        : question
}

type Correction =
    | { ok: true; changes: { id: string; reps: number; weightKg: number }[] }
    | { ok: false; errors: Record<string, string> }

/** Only the sets whose numbers changed, or the reason each unreadable one was refused. */
export function correctionFrom(sets: TrainSet[]): Correction {
    const errors: Record<string, string> = {}
    const changes: { id: string; reps: number; weightKg: number }[] = []
    for (const set of sets.filter(isChanged)) {
        const read = readSet(set)
        if (!read.ok) errors[set.id] = read.error
        else if (read.weight !== parseDecimal(set.base.weight) || read.reps !== parseDecimal(set.base.reps)) {
            changes.push({ id: set.id, reps: read.reps, weightKg: read.weight })
        }
    }
    return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, changes }
}
