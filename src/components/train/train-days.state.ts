import type { TrainHome, TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import { DOMAINS } from '@/lib/actions/train-programs.helpers'
import { addDays, daysBetween, isoWeekday, mondayOf } from '@/lib/train/dates'
import type { Domain } from '@/lib/train/format'
import { DOMAIN_ACTIVITY, DOMAIN_SHORT } from './program-text'
import { shortDate } from './start-form.state'

/** The week strip, what is for today, and the day picker. Days are 1 (Monday) to 7 (Sunday). */

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const shortDay = (day: number) => WEEKDAYS[day - 1].slice(0, 3)

/** The end of a link that should open a program's page at its day picker. */
export const DAYS_HASH = '#days'

type Home = Pick<TrainHome, 'programs' | 'plan' | 'finished' | 'daysKnown'>

/** `notFinished`: a test or race logged as stopped, and nothing completed of this kind that day. */
type StripItem = { domain: Domain; text: string; done: boolean; notFinished?: true }
export type StripDay = { label: string; isToday: boolean; items: StripItem[] }

/**
 * Monday to Sunday of this week: what was finished, and what is planned from today on. A day that
 * went by without its session is empty, because the session has moved on.
 */
export function weekStrip(home: Home, today: string): StripDay[] {
    const monday = mondayOf(today)
    return WEEKDAYS.map((_, i) => {
        const date = addDays(monday, i)
        const items = DOMAINS.flatMap(domain => {
            const isHere = (s: { date: string; domain: Domain }) => s.date === date && s.domain === domain
            const here = home.finished.filter(isHere)
            const done = here.some(s => s.completed)
            // A stopped test or race is not done: it shows as not finished, and the plan still shows what is next.
            const notFinished = !done && here.length > 0
            if (!done && !notFinished && !home.plan.some(isHere)) return []
            return [{ domain, text: DOMAIN_SHORT[domain], done, ...(notFinished ? { notFinished: true as const } : {}) }]
        })
        return { label: shortDay(i + 1), isToday: date === today, items }
    })
}

/** "Wednesday, today: lifting planned". */
export function spokenDay({ label, isToday, items }: StripDay): string {
    const name = WEEKDAYS.find(d => d.startsWith(label))
    const what = items.map(item => `${DOMAIN_ACTIVITY[item.domain]} ${item.done ? 'done' : item.notFinished ? 'not finished' : 'planned'}`)
    return `${name}${isToday ? ', today' : ''}: ${what.join(', ') || 'nothing planned'}`
}

/** "Thu", or "Sat 26 Dec" when it is more than a week away and "Sat" would be read as the one before. */
const nextLabel = (date: string, today: string): string =>
    shortDay(isoWeekday(date)) + (daysBetween(today, date) > 7 ? ` ${shortDate(date)}` : '')

type ProgramGroups =
    /** `offerDays`: he has a program and is known to have no days for it, so they are worth suggesting. */
    | { mode: 'plain'; offerDays: boolean }
    | {
        mode: 'days'
        /** `extra`: the optional session today is for, when the program's queue does not need the day. */
        today: { program: TrainHomeProgram; extra: string | null }[]
        /** `next`: its next day, or null when no days are picked. */
        other: { program: TrainHomeProgram; next: string | null }[]
        /** Said in place of the cards when there are none for today. */
        note: string | null
    }

/** Said when there is no session left for today. */
export const nothingLeft = (home: Pick<TrainHome, 'finished'>, today: string) =>
    nothingLeftToday(home.finished.filter(s => s.date === today))

function nothingLeftToday(today: Pick<TrainHome['finished'][number], 'completed'>[]): string {
    if (today.length === 0) return 'Nothing planned for today.'
    const done = today.filter(s => s.completed).length
    if (done === 0) return 'Not finished today. That session is still next.'
    if (done === today.length) return 'Today\'s training is done.'
    return `Today's training is ${Math.round((done / today.length) * 100)}% done.`
}

export function groupPrograms(home: Home, today: string): ProgramGroups {
    if (home.plan.length === 0) return { mode: 'plain', offerDays: home.daysKnown && home.programs.length > 0 }

    const forToday: Extract<ProgramGroups, { mode: 'days' }>['today'] = []
    const other: Extract<ProgramGroups, { mode: 'days' }>['other'] = []
    for (const program of home.programs) {
        // The plan is in date order, so this is its next session.
        const next = home.plan.find(s => s.enrolmentId === program.enrolmentId)
        if (next?.date === today) forToday.push({ program, extra: next.extra ? next.sessionKey : null })
        else other.push({ program, next: next ? nextLabel(next.date, today) : null })
    }
    return { mode: 'days', today: forToday, other, note: forToday.length > 0 ? null : nothingLeft(home, today) }
}

/** Takes the day away if it was picked, adds it in its place if not. */
export const toggleDay = (days: number[], day: number): number[] =>
    days.includes(day) ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b)

/** Both lists sorted, as saved days and toggleDay give them. */
export const sameDays = (a: number[], b: number[]): boolean => a.length === b.length && a.every((d, i) => d === b[i])

/** What the start form sends: the days he changed, or nothing when he left them or they could not be read. */
export const changedDays = (picked: number[], saved: number[] | null): number[] | undefined =>
    saved === null || sameDays(picked, saved) ? undefined : picked
