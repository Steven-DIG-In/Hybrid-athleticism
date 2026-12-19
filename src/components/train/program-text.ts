import {
    type Domain,
    type Level,
    type Licence,
    type Piece,
    type PrescribedItem,
    type ProgramDefinition,
    type RampSet,
  type RunWalkBlock,
    type SessionDef,
    type Slot,
} from '@/lib/train/format'
import type { Recommendation } from '@/lib/train/coaches'
import { clock, metres, num } from '@/lib/train/numbers'
import { formatPace } from '@/lib/train/runner-rower'
import { NO_CONNECTION } from '@/components/workout/blank-session.state'

/**
 * The words on the Train screens, written from a program's own definition so that any future
 * program reads correctly, not just the first two. Kept out of the .tsx so Vitest can run it.
 */

export const LEVEL_LABELS: Record<Level, string> = {
    beginner: 'Beginner',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
}

/** A domain's own name with a capital: "Strength", "Rower", "Running". */
export const DOMAIN_LABELS: Record<Domain, string> = { strength: 'Strength', rower: 'Rower', run: 'Running' }

/** What a session of each kind is called where there is little room, as in the week strip. */
export const DOMAIN_SHORT: Record<Domain, string> = { strength: 'Lift', rower: 'Row', run: 'Run' }

/** The same inside a sentence: "Days for lifting", "rowing planned". */
export const DOMAIN_ACTIVITY: Record<Domain, string> = { strength: 'lifting', rower: 'rowing', run: 'running' }

const PROGRAM_SHORT: Record<string, string> = { 'madcow-5x5': 'MC', 'pete-plan': 'PP', 'concept2-2k-12-week': 'C2', 'nhs-couch-to-5k': 'C5', 'higdon-intermediate-5k': 'HH' }

/** A program where there is room for two letters only, as on a phone's calendar. Its initials until it has its own. */
export const programShortName = (key: string): string =>
    PROGRAM_SHORT[key] ?? key.split('-').map((word) => word[0]).join('').toUpperCase()

const VERDICT_LABELS: Record<Recommendation['verdict'], string> = {
    recommended: 'Recommended',
    fits: 'Also fits',
    'not-now': 'Not a fit right now',
}
export const verdictLabel = (verdict: Recommendation['verdict']) => VERDICT_LABELS[verdict]

export function daysLabel(p: { coreDaysPerWeek: number; maxDaysPerWeek: number }): string {
    if (p.coreDaysPerWeek === p.maxDaysPerWeek) {
        return `${p.coreDaysPerWeek} ${p.coreDaysPerWeek === 1 ? 'day' : 'days'} a week`
    }
    return `${p.coreDaysPerWeek} to ${p.maxDaysPerWeek} days a week`
}

export const minutesLabel = (minutes: number) => `About ${minutes} minutes`

/** A dropped connection arrives as "No connection"; a screen shows a sentence. */
export function loadErrorSentence(error: string): string {
    return error === NO_CONNECTION
        ? 'Could not reach the server. Check your connection and try again.'
        : error
}

/** Where to go after saving settings: only inside Train, so a link cannot send him elsewhere. */
export function safeReturnTo(raw: string | string[] | undefined): string {
    if (typeof raw !== 'string') return '/train'
    if (raw === '/train') return raw
    return raw.startsWith('/train/') && !raw.startsWith('//') ? raw : '/train'
}

const km = (m: number) => num(m / 1000)

/** 210 -> "3:30". */
export function formatRest(sec: number): string {
    const total = Math.round(sec)
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

type Rep = { meters: number; restSec: number }

/**
 * One line per run of equal pieces: "8 × 500 m, 3:30 rest". The rest after the last piece never
 * happens, so it is ignored when matching and never printed. Unequal pieces (a pyramid) stay in order.
 */
export function describeIntervals(reps: Rep[]): string[] {
    const groups: { meters: number; restSec: number; count: number }[] = []
    reps.forEach((rep, i) => {
        const isLast = i === reps.length - 1
        const prev = groups[groups.length - 1]
        const sameAsPrev = prev && prev.meters === rep.meters && (isLast || prev.restSec === rep.restSec)
        if (sameAsPrev) prev.count += 1
        else groups.push({ meters: rep.meters, restSec: isLast ? 0 : rep.restSec, count: 1 })
    })
    return groups.map((g) => {
        const piece = g.count > 1 ? `${g.count} \u00d7 ${metres(g.meters)}` : metres(g.meters)
        return g.restSec > 0 ? `${piece}, ${formatRest(g.restSec)} rest` : piece
    })
}

/** A run's distance: 4800 -> "4.8 km", 5000 -> "5 km"; under a kilometre, "400 m". */
export const runDistance = (m: number) => (m >= 1000 ? `${num(Math.round(m / 100) / 10)} km` : metres(m))

/**
 * One line per run of equal pieces: "4 × 4:00, 2:00 rest", "5,000 m", "30:00". As with intervals,
 * the rest after the last piece never happens and is not printed.
 */
export function describePieces(pieces: Piece[], sport: 'row' | 'run' = 'row'): string[] {
    const distance = sport === 'run' ? runDistance : metres
    const size = (p: Piece) => (p.meters !== undefined ? distance(p.meters) : formatRest(p.seconds ?? 0))
    const groups: { piece: Piece; restSec: number; recoveryMeters: number; count: number }[] = []
    pieces.forEach((piece, i) => {
        const isLast = i === pieces.length - 1
        const recoveryMeters = isLast ? 0 : piece.recoveryMeters ?? 0
        const prev = groups[groups.length - 1]
        const same =
            prev && size(prev.piece) === size(piece) && (isLast || (prev.restSec === piece.restSec && prev.recoveryMeters === recoveryMeters))
        if (same) prev.count += 1
        else groups.push({ piece, restSec: isLast ? 0 : piece.restSec, recoveryMeters, count: 1 })
    })
    return groups.map((g) => {
        const text = g.count > 1 ? `${g.count} \u00d7 ${size(g.piece)}` : size(g.piece)
        if (g.recoveryMeters > 0) return `${text}, ${distance(g.recoveryMeters)} jog or walk to recover`
        return g.restSec > 0 ? `${text}, ${formatRest(g.restSec)} rest` : text
    })
}

const blockWord = (b: RunWalkBlock) => {
    // A label that already names the block ("Warm-up walk") is not given the word twice.
    if (!b.label) return b.kind === 'run' ? 'Run' : 'Walk'
    return b.label.toLowerCase().endsWith(b.kind) ? b.label : `${b.label} ${b.kind}`
}

const sameBlock = (a: RunWalkBlock, b: RunWalkBlock) => a.kind === b.kind && a.seconds === b.seconds && !a.label && !b.label

/**
 * One line per block: "Warm-up walk 5:00", "Run 20:00". Unlabelled run and walk pairs that repeat are one line:
 * "Run 1:00, walk 1:30: 7 times". The total comes last.
 */
export function describeRunWalk(blocks: RunWalkBlock[]): string[] {
    const lines: string[] = []
    let i = 0
    while (i < blocks.length) {
        let grouped = false
        for (const size of [2, 4]) {
            const group = blocks.slice(i, i + size)
            if (group.length < size || group.some((b) => b.label)) continue
            let count = 1
            while (
                i + (count + 1) * size <= blocks.length &&
                group.every((b, k) => sameBlock(b, blocks[i + count * size + k]))
            ) {
                count += 1
            }
            if (count < 2) continue
            const words = group.map((b) => `${b.kind} ${clock(b.seconds)}`).join(', ')
            lines.push(`${words.replace(/^./, (c) => c.toUpperCase())}: ${count} times`)
            i += count * size
            grouped = true
            break
        }
        if (grouped) continue
        lines.push(`${blockWord(blocks[i])} ${clock(blocks[i].seconds)}`)
        i += 1
    }
    return [...lines, `Total ${clock(blocks.reduce((total, b) => total + b.seconds, 0))}`]
}

/** What a pace memory key stands for: "t240/r120" is 4:00 pieces with 2:00 rest; "single" every steady row. */
export function shapeLabel(key: string): string {
    if (key === 'single') return 'Steady rows'
    const m = /^([tm])(\d+)\/(r|rm)(\d+)$/.exec(key)
    if (!m) return key
    const size = m[1] === 't' ? formatRest(Number(m[2])) : metres(Number(m[2]))
    return m[3] === 'rm' ? `${size} pieces, ${metres(Number(m[4]))} recovery` : `${size} pieces, ${formatRest(Number(m[4]))} rest`
}

const LICENCE_LINES: Record<Licence['kind'], string> = {
    open: 'Open licence.',
    personal: 'For personal use only.',
    reserved: 'All rights reserved: for personal use only.',
    unclear: 'Licence unclear.',
    unchecked: 'Licence not checked yet.',
}
export const licenceLine = (l: Licence): string => LICENCE_LINES[l.kind]

type DistanceLike = { minMeters: number; maxMeters: number | null; strokeRate: [number, number] | null }

/** "5 to 10 km" or "5 km or more", then the stroke rate if there is one. */
function distanceLines(d: DistanceLike): string[] {
    const range =
        d.maxMeters === null
            ? `${km(d.minMeters)} km or more`
            : d.maxMeters === d.minMeters
              ? `${km(d.minMeters)} km`
              : `${km(d.minMeters)} to ${km(d.maxMeters)} km`
    return d.strokeRate ? [range, `${d.strokeRate[0]} to ${d.strokeRate[1]} strokes a minute`] : [range]
}

export function describeDistance(slot: DistanceLike & { note: string }): string[] {
    return [...distanceLines(slot), ...(slot.note ? [slot.note] : [])]
}

const pct = (fraction: number) => `${num(fraction * 100)}%`
const basisOf = (set: RampSet) => (set.of === 'next' ? 'your next weight' : 'your current weight')

/** Said once on a program with lifts. True of advanceLifting: making the progressing set raises `next`. */
export const NEXT_WEIGHT_EXPLANATION =
    'Your next weight is the one you are working towards. Get every rep in the set that counts, at the weight shown, and it goes up.'

export const programNotes = (def: ProgramDefinition): string[] =>
    Object.keys(def.lifts).length > 0 ? [NEXT_WEIGHT_EXPLANATION] : []

/** "Train" at the home screen, "Back" anywhere else. */
export const backLabel = (returnTo: string) => (returnTo === '/train' ? 'Train' : 'Back')

type TextBlock = { title: string | null; lines: string[] }
type SessionText = { key: string; name: string; hard: boolean; blocks: TextBlock[] }

/** "5 sets of 5", or "6 sets" when the reps differ. */
const countSets = (sets: { reps: number }[]) =>
    sets.every((s) => s.reps === sets[0].reps) ? `${sets.length} sets of ${sets[0].reps}` : `${sets.length} sets`

function describeRamp(def: ProgramDefinition, slot: Extract<Slot, { kind: 'ramp' }>): TextBlock {
    const sets = slot.sets
    const top = sets.reduce((best, s) => (s.fraction > best.fraction ? s : best), sets[0])
    const mixed = new Set(sets.map((s) => s.of)).size > 1
    return {
        title: `${def.lifts[slot.lift].name}: ${countSets(sets)}, building up to ${top.fraction < 1 ? `${pct(top.fraction)} of ` : ''}${basisOf(top)}`,
        lines: sets.map(
            (s) =>
                `${pct(s.fraction)} × ${s.reps}` +
                (mixed ? ` of ${basisOf(s)}` : '') +
                (s.progresses ? ' (the set that counts)' : '')
        ),
    }
}

export function describeSession(def: ProgramDefinition, session: SessionDef): SessionText {
    const sport = def.domain === 'run' ? 'run' : 'row'
    const distance = sport === 'run' ? runDistance : metres
    const blocks = session.slots.map((slot): TextBlock => {
        if (slot.kind === 'ramp') return describeRamp(def, slot)
        if (slot.kind === 'intervals') return { title: null, lines: describeIntervals(slot.reps) }
        if (slot.kind === 'distance') return { title: null, lines: describeDistance(slot) }
        if (slot.kind === 'pieces') return { title: null, lines: [...describePieces(slot.pieces, sport), ...(slot.note ? [slot.note] : [])] }
        if (slot.kind === 'run-walk') return { title: null, lines: describeRunWalk(slot.blocks) }
        return { title: null, lines: [distance(slot.meters), ...(slot.note ? [slot.note] : [])] }
    })
    return { key: session.key, name: session.name, hard: session.hard, blocks }
}

type PrescribedText = { title: string; lines: string[]; why: string }

/** A prescription item as sets, weights, rests and target; the `why` line stays separate. */
export function describePrescribed(item: PrescribedItem): PrescribedText {
    switch (item.kind) {
        case 'lift':
            return {
                title: item.exerciseName,
                lines: item.sets.map((s) => `${num(s.weight)} kg × ${s.reps}${s.progresses ? ' (top set)' : ''}`),
                why: item.why,
            }
        case 'intervals':
            return {
                title: 'Intervals',
                lines: [...describeIntervals(item.reps), `Target: ${formatPace(item.targetPace)} per 500 m`],
                why: item.why,
            }
        case 'distance':
            return {
                title: 'Distance',
                lines: [
                    ...distanceLines(item),
                    ...(item.noFasterThan !== null ? [`No faster than ${formatPace(item.noFasterThan)} per 500 m`] : []),
                ],
                why: item.why,
            }
        case 'easy':
            return { title: item.sport === 'walk' ? 'Easy walk' : item.sport === 'run' ? 'Easy run' : 'Easy row', lines: [`${item.minutes} minutes, easy`], why: item.why }
        case 'run-walk':
            return { title: 'Run and walk', lines: describeRunWalk(item.blocks), why: item.why }
        case 'pieces':
            return {
                title: item.pieces.length > 1 ? 'Intervals' : item.sport === 'run' ? 'Run' : 'Steady',
                lines: [
                    ...describePieces(item.pieces, item.sport === 'run' ? 'run' : 'row'),
                    ...(item.racePace != null ? [`Your 5K race pace: ${clock(item.racePace)} per km. Run these faster.`] : []),
                    ...(item.targetPace !== null ? [`Target: ${formatPace(item.targetPace)} per 500 m`] : []),
                    ...(item.note ? [item.note] : []),
                ],
                // A run's reason is its note, which is already a line: say it once.
                why: item.why === item.note ? '' : item.why,
            }
        case 'test':
            return {
                title: item.label === 'race' ? 'Race' : 'Test',
                lines: [(item.sport === 'run' ? runDistance : metres)(item.meters), ...(item.note ? [item.note] : [])],
                why: item.why,
            }
    }
}

/** The same, with a lift on one line, so that a whole session and its Start button fit on the home screen. */
export function summarisePrescribed(item: PrescribedItem): PrescribedText {
    const text = describePrescribed(item)
    if (item.kind !== 'lift') return text
    return { ...text, lines: [`${countSets(item.sets)}, up to ${num(Math.max(...item.sets.map((s) => s.weight)))} kg`] }
}

export type SessionOutline = { items: { title: string; lines: string[] }[]; note: string | null }

/** "4 sets of 5, 1 set of 3, 1 set of 8": each run of equal sets in order. */
function setsInOrder(sets: { reps: number }[]): string {
    const runs: { reps: number; count: number }[] = []
    for (const { reps } of sets) {
        const last = runs.at(-1)
        if (last?.reps === reps) last.count += 1
        else runs.push({ reps, count: 1 })
    }
    return runs.map((r) => `${r.count} ${r.count === 1 ? 'set' : 'sets'} of ${r.reps}`).join(', ')
}

/** What is in a session further on, whose weights or pace are not known yet. */
export function outlineSession(def: ProgramDefinition, session: SessionDef): SessionOutline {
    const items = session.slots.map((slot) => {
        if (slot.kind === 'ramp') return { title: def.lifts[slot.lift].name, lines: [setsInOrder(slot.sets)] }
        if (slot.kind === 'intervals') return { title: 'Intervals', lines: describeIntervals(slot.reps) }
        if (slot.kind === 'distance') return { title: 'Distance', lines: describeDistance(slot) }
        if (slot.kind === 'pieces') {
            return {
                title: slot.pieces.length > 1 ? 'Intervals' : def.domain === 'run' ? 'Run' : 'Steady',
                lines: [...describePieces(slot.pieces, def.domain === 'run' ? 'run' : 'row'), ...(slot.note ? [slot.note] : [])],
            }
        }
        if (slot.kind === 'run-walk') return { title: 'Run and walk', lines: describeRunWalk(slot.blocks) }
        return {
            title: slot.label === 'race' ? 'Race' : 'Test',
            lines: [(def.domain === 'run' ? runDistance : metres)(slot.meters), ...(slot.note ? [slot.note] : [])],
        }
    })
    const has = (kind: Slot['kind']) => session.slots.some((slot) => slot.kind === kind)
    const note = has('ramp')
        ? 'The weights depend on your sessions before this one.'
        : has('intervals') || (has('pieces') && def.domain === 'rower')
          ? 'The target pace depends on your rows before this one.'
          : null
    return { items, note }
}
