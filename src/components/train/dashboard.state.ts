import { DOMAINS } from '@/lib/actions/train-programs.helpers'
import {
    PLAN_DAYS,
    type TrainFinishedItem,
    type TrainHome,
    type TrainHomeProgram,
    type TrainPlanItem,
} from '@/lib/actions/train-sessions.helpers'
import { MONTH_NAMES } from '@/components/dashboard/month-grid'
import type { DayLoadSummary } from '@/lib/scheduling/load-scoring'
import { trainWeekLoad } from '@/lib/scheduling/train-load'
import { getProgram } from '@/lib/train/catalogue'
import { addDays, daysBetween, isoWeekday, mondayOf } from '@/lib/train/dates'
import type { Domain, Prescription } from '@/lib/train/format'
import { outlineSession, programShortName, type SessionOutline } from './program-text'
import { nothingLeft, shortDay, WEEKDAYS } from './train-days.state'
import { missesSentence } from './train-home.state'

/** What the programs' dashboard shows: today, the week ahead, the calendar, the load, and where a session may move. */

/** Names a planned session: the program, and the date its picked days gave it. Moving does not change it. */
export type SessionRef = Pick<TrainPlanItem, 'enrolmentId' | 'from'>
export const sessionId = ({ enrolmentId, from }: SessionRef) => `${enrolmentId}:${from}`

const titleOf = (program: string, session: string) => `${program}: ${session}`

/** "Friday 18 December". */
export function fullDate(date: string): string {
    const [, month, day] = date.split('-').map(Number)
    return `${WEEKDAYS[isoWeekday(date) - 1]} ${day} ${MONTH_NAMES[month - 1]}`
}

type TodaySessions = {
    /** `extra`: the optional session today is for, when the program's queue does not need the day. */
    cards: { program: TrainHomeProgram; extra: string | null }[]
    finished: { workoutId: string; title: string; completed: boolean }[]
    /** Said when nothing is left to do. */
    note: string | null
}

export function todaySessions(home: TrainHome, today: string): TodaySessions {
    const cards = home.programs.flatMap(program => {
        const session = home.plan.find(s => s.enrolmentId === program.enrolmentId && s.date === today)
        return session ? [{ program, extra: session.extra ? session.sessionKey : null }] : []
    })
    return {
        cards,
        finished: home.finished
            .filter(s => s.date === today)
            .map(s => ({ workoutId: s.workoutId, title: titleOf(finishedProgram(s), s.name), completed: s.completed })),
        note: cards.length > 0 ? null : nothingLeft(home, today),
    }
}

/** What he should look at on the Train page, in one line. Its offers cannot be taken while a session is open. */
export function needsHim(
    { restart, drops, timeOffNote }: Pick<TrainHomeProgram, 'restart' | 'drops' | 'timeOffNote'>,
    sessionOpen: boolean,
): string | null {
    if (!sessionOpen && restart) return `You have not done this for ${restart.days} days. You can start over.`
    if (!sessionOpen && drops.length > 0) return `${missesSentence(drops[0])} You can drop the weight.`
    return timeOffNote
}

/**
 * What a planned session holds. Only a program's next session has weights or paces: those after it
 * depend on how it goes.
 */
export type SessionInside = { numbers: Prescription } | { outline: SessionOutline }

export function insideSession(home: TrainHome, { enrolmentId, sessionKey, isNext }: TrainPlanItem): SessionInside | null {
    const program = home.programs.find(p => p.enrolmentId === enrolmentId)
    if (!program) return null
    if (isNext) return { numbers: program.full }
    const def = getProgram(program.programKey, program.programVersion)
    const session = def && [...def.sessions, ...def.optional].find(s => s.key === sessionKey)
    return session ? { outline: outlineSession(def, session) } : null
}

type UpcomingSession = {
    session: TrainPlanItem
    title: string
    /** "Fri", and in full for a screen reader. */
    day: string
    fullDay: string
    inside: SessionInside | null
}

/** The seven days after today, in date order. */
export function upcomingWeek(home: TrainHome, today: string): UpcomingSession[] {
    return home.plan.flatMap(session => {
        const ahead = daysBetween(today, session.date)
        const program = home.programs.find(p => p.enrolmentId === session.enrolmentId)
        if (!program || ahead < 1 || ahead > 7) return []
        return [{
            session,
            title: titleOf(program.name, session.name),
            day: shortDay(isoWeekday(session.date)),
            fullDay: fullDate(session.date),
            inside: insideSession(home, session),
        }]
    })
}

export const programsWithoutDays = (home: TrainHome): TrainHomeProgram[] =>
    home.programs.filter(p => home.days[p.domain].length === 0)

/** The days a session may move to. Not past the last day that is planned: it would vanish from the calendar. */
export function allowedDays({ date, earliest, latest }: TrainPlanItem, today: string): string[] {
    const lastShown = addDays(today, PLAN_DAYS)
    const last = latest < lastShown ? latest : lastShown
    const days: string[] = []
    for (let day = earliest; day <= last; day = addDays(day, 1)) if (day !== date) days.push(day)
    return days
}

/**
 * What a dragged session is marked with. Its own type, not text: the AI planner's calendar on the same
 * page takes any dropped text for one of its own sessions, and drags its own as text.
 */
export const DRAG_TYPE = 'application/x-train-session'
export const isTrainDrag = (types: readonly string[]) => types.includes(DRAG_TYPE)

export const movingSentence = (title: string, allowed: string[]) =>
    allowed.length > 0 ? `Moving ${title}. Choose a day.` : `${title}. No free day to move it to.`

/** The home page with a session on its new day already, until the server has answered. */
export function withMove(home: TrainHome, moving: SessionRef, to: string): TrainHome {
    const plan = home.plan.map(s => (sessionId(s) === sessionId(moving) ? { ...s, date: to } : s))
    // Ties keep the order of the programs, as the server gives them.
    const place = (s: TrainPlanItem) => home.programs.findIndex(p => p.enrolmentId === s.enrolmentId)
    return { ...home, plan: plan.sort((a, b) => a.date.localeCompare(b.date) || place(a) - place(b)) }
}

export type CalendarSession = {
    id: string
    domain: Domain
    /** "MC", where there is no room for "MC: A, medium". */
    short: string
    wide: string
    /** "Madcow 5x5, A, medium, Friday 18 December". */
    label: string
    /** The workout to open, when it is logged. */
    doneId: string | null
    /** Set when it was logged as not finished: it links to its page, but has no tick. */
    notFinished?: true
    /** The session in the plan, when it is still to do. Only these can be moved. */
    planned: TrainPlanItem | null
}

/** A finished session may be of a program, or a version of one, that is no longer in the app. */
function finishedProgram({ programKey, programVersion }: TrainFinishedItem): string {
    return (getProgram(programKey, programVersion) ?? getProgram(programKey))?.name ?? programKey
}

/** The sessions of each date, finished and planned. */
export function calendarSessions(home: TrainHome): Map<string, CalendarSession[]> {
    const finished = home.finished.map(s => {
        const short = programShortName(s.programKey)
        return {
            date: s.date,
            id: s.workoutId,
            domain: s.domain,
            short,
            wide: titleOf(short, s.name),
            label: `${finishedProgram(s)}, ${s.name}, ${fullDate(s.date)}, ${s.completed ? 'done' : 'not finished'}`,
            doneId: s.workoutId,
            planned: null,
            ...(s.completed ? {} : { notFinished: true as const }),
        }
    })
    const planned = home.plan.flatMap(s => {
        const program = home.programs.find(p => p.enrolmentId === s.enrolmentId)
        if (!program) return []
        return [{
            date: s.date,
            id: sessionId(s),
            domain: s.domain,
            short: program.shortName,
            wide: titleOf(program.shortName, s.name),
            label: `${program.name}, ${s.name}, ${fullDate(s.date)}`,
            doneId: null,
            planned: s,
        }]
    })

    const byDate = new Map<string, CalendarSession[]>()
    const inOrder = [...finished, ...planned].sort((a, b) => DOMAINS.indexOf(a.domain) - DOMAINS.indexOf(b.domain))
    for (const { date, ...session } of inOrder) byDate.set(date, [...(byDate.get(date) ?? []), session])
    return byDate
}

/** Whether a month with this last day has days that are not planned yet. */
export const pastTheEnd = (lastDay: string, today: string) => lastDay > addDays(today, PLAN_DAYS)

/** This week for the load bar. A session of a program that is no longer in the app has no score, so it is left out. */
export function weekLoad(home: TrainHome, today: string): DayLoadSummary[] {
    const planned = home.plan.flatMap(({ date, sessionKey, enrolmentId }) => {
        const program = home.programs.find(p => p.enrolmentId === enrolmentId)
        return program ? [{ date, sessionKey, programKey: program.programKey, programVersion: program.programVersion }] : []
    })
    const sessions = [...home.finished, ...planned].flatMap(({ date, sessionKey, programKey, programVersion }) => {
        const def = getProgram(programKey, programVersion)
        const known = def && [...def.sessions, ...def.optional].some(s => s.key === sessionKey)
        return known ? [{ date, def, sessionKey }] : []
    })
    return trainWeekLoad(mondayOf(today), sessions)
}
