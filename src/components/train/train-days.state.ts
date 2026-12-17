import type { TrainHome, TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import { DOMAINS } from '@/lib/actions/train-programs.helpers'
import { addDays, isoWeekday, mondayOf } from '@/lib/train/dates'
import type { Domain } from '@/lib/train/format'
import { DOMAIN_ACTIVITY, DOMAIN_SHORT } from './program-text'

/** The week strip, what is for today, and the day picker. Days are 1 (Monday) to 7 (Sunday). */

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const shortDay = (day: number) => WEEKDAYS[day - 1].slice(0, 3)

/** The end of a link that should open a program's page at its day picker. */
export const DAYS_HASH = '#days'

type Home = Pick<TrainHome, 'programs' | 'days' | 'doneThisWeek' | 'daysKnown'>

type StripItem = { domain: Domain; text: string; planned: boolean; done: boolean }
export type StripDay = { label: string; isToday: boolean; items: StripItem[] }

/** Monday to Sunday of this week: what is planned for the active programs, and what was finished. */
export function weekStrip(home: Home, today: string): StripDay[] {
    const monday = mondayOf(today)
    return WEEKDAYS.map((_, i) => {
        const day = i + 1
        const date = addDays(monday, i)
        const items = DOMAINS.map(domain => ({
            domain,
            text: DOMAIN_SHORT[domain],
            planned: home.days[domain].includes(day) && home.programs.some(p => p.domain === domain),
            done: home.doneThisWeek.some(d => d.domain === domain && d.date === date),
        }))
        return { label: shortDay(day), isToday: date === today, items: items.filter(item => item.planned || item.done) }
    })
}

/** "Wednesday, today: lifting planned". A day that went by without its session still reads as planned. */
export function spokenDay({ label, isToday, items }: StripDay): string {
    const name = WEEKDAYS.find(d => d.startsWith(label))
    const what = items.map(item => `${DOMAIN_ACTIVITY[item.domain]} ${item.done ? 'done' : 'planned'}`)
    return `${name}${isToday ? ', today' : ''}: ${what.join(', ') || 'nothing planned'}`
}

/** The next picked day after this weekday, going round the week: "Thu". Null when none is picked. */
function nextDay(days: number[], weekday: number): string | null {
    const next = days.find(d => d > weekday) ?? days[0]
    return next === undefined ? null : shortDay(next)
}

type ProgramGroups =
    /** `offerDays`: he has a program and is known to have no days for it, so they are worth suggesting. */
    | { mode: 'plain'; offerDays: boolean }
    | {
        mode: 'days'
        today: TrainHomeProgram[]
        other: { program: TrainHomeProgram; next: string | null }[]
        /** Said in place of the cards when there are none for today. */
        note: string | null
    }

export function groupPrograms(home: Home, today: string): ProgramGroups {
    if (home.programs.every(p => home.days[p.domain].length === 0)) {
        return { mode: 'plain', offerDays: home.daysKnown && home.programs.length > 0 }
    }

    const weekday = isoWeekday(today)
    const doneToday = home.doneThisWeek.filter(d => d.date === today).map(d => d.domain)
    const isForToday = (p: TrainHomeProgram) => home.days[p.domain].includes(weekday) && !doneToday.includes(p.domain)

    const forToday = home.programs.filter(isForToday)
    const nothingLeft = doneToday.length > 0 ? 'Today\'s training is done.' : 'Nothing planned for today.'
    return {
        mode: 'days',
        today: forToday,
        other: home.programs
            .filter(p => !isForToday(p))
            .map(program => ({ program, next: nextDay(home.days[program.domain], weekday) })),
        note: forToday.length > 0 ? null : nothingLeft,
    }
}

/** Takes the day away if it was picked, adds it in its place if not. */
export const toggleDay = (days: number[], day: number): number[] =>
    days.includes(day) ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b)

/** Both lists sorted, as saved days and toggleDay give them. */
export const sameDays = (a: number[], b: number[]): boolean => a.length === b.length && a.every((d, i) => d === b[i])

/** What the start form sends: the days he changed, or nothing when he left them or they could not be read. */
export const changedDays = (picked: number[], saved: number[] | null): number[] | undefined =>
    saved === null || sameDays(picked, saved) ? undefined : picked
