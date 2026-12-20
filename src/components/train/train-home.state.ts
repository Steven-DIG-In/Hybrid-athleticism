import type { EnrolmentPage, TrainHome, TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import { daysBetween } from '@/lib/train/dates'
import type { Domain, Prescription, ProgramDefinition, ProgramState } from '@/lib/train/format'
import { isPlates, maxLoadable, platesText, roundToLoadable } from '@/lib/train/loading'
import { clock, metres, num, runDistance } from '@/lib/train/numbers'
import { canRepeatWeek, currentWeek, nextSessionKey, usesCardioSlots } from '@/lib/train/runner'
import { formatPace } from '@/lib/train/runner-rower'
import { applyTimeOff } from '@/lib/train/time-off'
import { shapeLabel } from './program-text'
import { shortDate } from './start-form.state'

/** The words and numbers of the home screen and the program page. */

type Drop = TrainHomeProgram['drops'][number]

/** Counted in calendar days. A day after today (he flew west) reads as today. */
export function lastDoneSentence(lastSessionOn: string | null, today: string): string {
    if (lastSessionOn === null) return 'Not started yet.'
    const days = daysBetween(lastSessionOn, today)
    if (days <= 0) return 'Last done today.'
    return days === 1 ? 'Last done yesterday.' : `Last done ${days} days ago.`
}

/** The Start button of a session. Read aloud it also says which session. */
export function startLabels(session: string, starting: boolean) {
    const text = starting ? 'Starting...' : 'Start'
    return { text, spoken: `${text} ${session}` }
}

/** The button back to the session the queue is at. `extra` is the optional session today is planned for, if any. */
export const queuedSessionLabel = (extra: string | null) =>
    extra === null ? 'Show the planned session' : 'Show the interval session'

/** Only lifts reopen at 90% of the last weights; the other kinds of training start from their first session. */
export const restartSentence = (days: number, domain: Domain = 'strength') =>
    `You have not done this for ${days} days. ${domain === 'strength' ? 'Start over at 90% of your last weights?' : 'Start over from the first session?'}`

const COUNTS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

/** The offer stays open after the third miss, so the count is the real one. */
export const missesSentence = (d: Drop) =>
    `${COUNTS[d.misses] ?? d.misses} ${d.misses === 1 ? 'miss' : 'misses'} in a row on ${d.name.toLowerCase()}.`
export const dropSentence = (d: Drop) => `${missesSentence(d)} Drop from ${num(d.from)} to ${num(d.to)} kg?`

/** Names of hidden offers. They are kept in memory only, so loading the page shows them again. */
export const restartKey = (enrolmentId: string) => `restart:${enrolmentId}`
export const dropKey = (enrolmentId: string, d: Drop) => `drop:${enrolmentId}:${d.lift}:${d.from}`

export function resumeSentence(home: Pick<TrainHome, 'openEnrolmentId' | 'programs' | 'paused'>): string {
    const name = [...home.programs, ...home.paused].find(p => p.enrolmentId === home.openEnrolmentId)?.name
    const open = name ? `${name}: you have a session open.` : 'You have a session open.'
    return `${open} Finish or discard it before you start another.`
}

const STATUS: Record<string, string> = { active: 'Active', paused: 'Paused', stopped: 'Stopped', finished: 'Finished' }
export const statusLabel = (status: string) => STATUS[status] ?? status
/** Whether a program can still be trained, paused or stopped. */
export const isLive = (status: string) => status === 'active' || status === 'paused'

/** 2026-10-12 -> "12 Oct", with the year when it is not this one. */
export function dayLabel(date: string, today: string): string {
    if (!date) return ''
    const year = date.slice(0, 4)
    return year === today.slice(0, 4) ? shortDate(date) : `${shortDate(date)} ${year}`
}

/** "Madcow 5x5, 3 Nov to 14 Dec". */
export function pastLabel(p: Pick<TrainHome['past'][number], 'name' | 'startedOn' | 'endedOn'>, today: string): string {
    const from = dayLabel(p.startedOn, today)
    return p.endedOn ? `${p.name}, ${from} to ${dayLabel(p.endedOn, today)}` : `${p.name}, from ${from}`
}

/** "Week 2 of 12" for a program that has weeks, else "Cycle 3". */
export const weekLabel = (rx: Pick<Prescription, 'week' | 'cycle'>, weeks: number | null): string =>
    rx.week !== undefined && weeks !== null ? `Week ${rx.week} of ${weeks}` : `Cycle ${rx.cycle}`

/** Where he is in a program that ends, or null for one that does not. */
export function progressLine(def: ProgramDefinition, state: ProgramState, status: string): string | null {
    if (def.weeks === undefined) return null
    if (status === 'finished' || state.finished) return `Finished all ${def.weeks} weeks.`
    const next = def.sessions.find(s => s.key === nextSessionKey(def, state))
    return `Week ${next?.week ?? currentWeek(def, state)} of ${def.weeks}.${next ? ` Next: ${next.name}.` : ''}`
}

/** Each lift's next top weight, or the target pace of each session in the cycle, as the home screen shows them. */
export function currentNumbers(
    { def, state, status, loading }: Pick<EnrolmentPage, 'def' | 'state' | 'status' | 'loading'>,
    today: string,
): { rows: { label: string; value: string; detail?: string }[]; note: string | null } {
    const now = isLive(status) ? applyTimeOff(def, state, today) : { state, reason: null }
    if (usesCardioSlots(def)) {
        const { lastTest, shapes, targetFiveK } = now.state
        return {
            note: now.reason,
            rows: [
                ...(targetFiveK ? [{ label: 'Target 5K', value: `${clock(targetFiveK)} (${clock(targetFiveK / 5)} per km)` }] : []),
                ...(lastTest
                    ? [def.domain === 'run'
                        ? { label: `Last ${runDistance(lastTest.meters)}`, value: clock(lastTest.seconds) }
                        : { label: `${metres(lastTest.meters)} test`, value: formatPace(lastTest.seconds) }]
                    : []),
                ...Object.entries(shapes ?? {}).map(([key, m]) => ({
                    label: shapeLabel(key),
                    value: `${formatPace(m.pace)} per 500 m`,
                })),
            ],
        }
    }
    if (def.domain === 'rower') {
        return {
            note: now.reason,
            rows: def.sessions.map(s => {
                const pace = now.state.paces[s.key]
                return { label: s.name, value: pace === undefined ? 'Not set yet' : `${formatPace(pace)} per 500 m` }
            }),
        }
    }
    return {
        note: now.reason,
        rows: Object.entries(def.lifts).map(([key, lift]) => {
            const next = now.state.lifts[key].next
            const shown = roundToLoadable(next, loading, key)
            const max = isPlates(loading) ? maxLoadable(loading, key) : null
            const stop = max !== null && next > max + 1e-9
            const detail = stop ? `Your plates stop at ${num(max)} kg.` : platesText(shown, loading, key)
            return { label: lift.name, value: `${num(shown)} kg`, ...(detail ? { detail } : {}) }
        }),
    }
}

/** True of restartInputs: lifts reopen at 90%; a rower keeps only its entered rows, slowed for time off. */
export const restartQuestion = (def: ProgramDefinition) =>
    def.weeks !== undefined
        ? def.domain === 'run'
            ? 'Start over from week 1? Your history stays.'
            : 'Start over from week 1? Your targets are cleared; your history stays.'
        : usesCardioSlots(def)
        ? 'Start over from the first session? Your history stays.'
        : def.domain === 'rower'
        ? 'Start over from the first session? Your targets are cleared. New ones come from the rows you entered at the start, slowed for any full weeks away.'
        : 'Start over at 90% of your last weights?'

export const stopQuestion = (name: string) =>
    `Stop ${name}? Its history stays. You can start it again from the catalogue.`

/** The week he could go back to, or null: only for a program that allows it, still live, started, not finished. */
export function repeatWeekOffer(page: Pick<EnrolmentPage, 'def' | 'state' | 'status'>): { week: number } | null {
    const { def, state, status } = page
    if (!isLive(status) || !canRepeatWeek(def, state)) return null
    return { week: currentWeek(def, state) }
}

export const repeatQuestion = (week: number) => `Go back to the first run of week ${week}? Nothing you logged changes.`
