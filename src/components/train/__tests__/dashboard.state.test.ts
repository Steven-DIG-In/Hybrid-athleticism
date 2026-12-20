import { describe, expect, it } from 'vitest'
import { DOMAINS } from '@/lib/actions/train-programs.helpers'
import { PLAN_DAYS, type TrainFinishedItem, type TrainHome, type TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import { getProgram } from '@/lib/train/catalogue'
import { addDays } from '@/lib/train/dates'
import type { Domain, Prescription, ProgramDefinition } from '@/lib/train/format'
import { planSessions, type SessionMove } from '@/lib/train/schedule'
import {
    allowedDays,
    calendarSessions,
    DRAG_TYPE,
    fullDate,
    insideSession,
    isTrainDrag,
    movingSentence,
    needsHim,
    pastTheEnd,
    programsWithoutDays,
    sessionId,
    todaySessions,
    upcomingWeek,
    weekLoad,
    withMove,
} from '../dashboard.state'

const MON = '2026-12-14'
const TUE = '2026-12-15'
const WED = '2026-12-16'
const THU = '2026-12-17'
const FRI = '2026-12-18'
const SAT = '2026-12-19'
const SUN = '2026-12-20'

const rx = (sessionKey: string) => ({ sessionKey }) as Prescription
const program = (def: ProgramDefinition, enrolmentId: string, shortName: string) => ({
    enrolmentId, domain: def.domain, name: def.name, shortName, programKey: def.key, programVersion: def.version,
    full: rx(def.sessions[0].key), optional: def.optional.map(s => rx(s.key)), timeOffNote: null, restart: null, drops: [],
}) as unknown as TrainHomeProgram
const DEFS: Record<Domain, ProgramDefinition> = { strength: getProgram('madcow-5x5')!, rower: getProgram('pete-plan', 1)!, run: getProgram('nhs-couch-to-5k')! }
const lift = program(DEFS.strength, 'e1', 'MC')
const row = program(DEFS.rower, 'e2', 'PP')

type Setup = {
    today: string
    programs?: TrainHomeProgram[]
    days?: Partial<Record<Domain, number[]>>
    moves?: Partial<Record<Domain, SessionMove[]>>
    done?: TrainFinishedItem[]
}
const done = (date: string, domain: Domain, sessionKey: string, over: Partial<TrainFinishedItem> = {}): TrainFinishedItem => {
    const def = DEFS[domain]
    return {
        date, domain, sessionKey, enrolmentId: domain === 'strength' ? 'e1' : 'e2', programKey: def.key, programVersion: def.version,
        name: [...def.sessions, ...def.optional].find(s => s.key === sessionKey)?.name ?? sessionKey, workoutId: `w-${date}-${domain}`, completed: true, ...over,
    }
}
/** The home page as the server sends it, with its plan made by the real planner. */
function home({ today, programs = [lift, row], days = { strength: [1, 3, 5], rower: [2, 4] }, moves = {}, done: finished = [] }: Setup) {
    const plan = programs.flatMap(({ enrolmentId, domain }) =>
        planSessions({
            def: DEFS[domain], state: { cursor: 0 }, days: days[domain] ?? [], moves: moves[domain] ?? [],
            finishedOn: finished.filter(d => d.domain === domain).map(d => d.date), today, until: addDays(today, PLAN_DAYS),
        }).map(s => ({ ...s, enrolmentId, domain })),
    ).sort((a, b) => a.date.localeCompare(b.date))
    const picked = Object.fromEntries(DOMAINS.map(d => [d, days[d] ?? []]))
    return { programs, plan, finished, days: picked, daysKnown: true } as unknown as TrainHome
}
const planned = (h: TrainHome, date: string, enrolmentId = 'e1') =>
    h.plan.find(s => s.date === date && s.enrolmentId === enrolmentId)!

describe('todaySessions', () => {
    const today = (s: Setup) => todaySessions(home(s), s.today)

    it('every session planned for today, and none of tomorrow', () => {
        const both = today({ today: WED, days: { strength: [3, 5], rower: [3] } })
        expect(both.cards).toEqual([{ program: lift, extra: null }, { program: row, extra: null }])
        expect(both.note).toBeNull()
        expect(today({ today: WED }).cards).toEqual([{ program: lift, extra: null }])
    })
    it('an extra day opens with its optional session', () => {
        expect(today({ today: WED, programs: [row], days: { rower: [2, 3, 5] } }).cards).toEqual([{ program: row, extra: 'steady' }])
    })
    it('what was finished today, by its full name', () => {
        const t = today({ today: WED, done: [done(MON, 'rower', 'steady'), done(WED, 'strength', 'a')] })
        expect(t.finished).toEqual([{ workoutId: `w-${WED}-strength`, title: 'Madcow 5x5: A, medium', completed: true }])
        expect(t.cards).toEqual([])
        expect(t.note).toBe('Today\'s training is done.')
    })
    it('a session logged as not finished is listed, marked, and says the session is still next', () => {
        const t = today({ today: WED, done: [done(WED, 'strength', 'a', { completed: false })] })
        expect(t.finished).toEqual([{ workoutId: `w-${WED}-strength`, title: 'Madcow 5x5: A, medium', completed: false }])
        expect(t.note).toBe('Not finished today. That session is still next.')
    })
    it('with one of two finished, the other is still to do and nothing says it is done', () => {
        const t = today({ today: WED, days: { strength: [3], rower: [3] }, done: [done(WED, 'strength', 'a')] })
        expect(t).toMatchObject({ cards: [{ program: row }], finished: [{ title: 'Madcow 5x5: A, medium' }], note: null })
    })
    it('nothing planned, also when no days are picked at all', () => {
        expect(today({ today: SUN })).toEqual({ cards: [], finished: [], note: 'Nothing planned for today.' })
        expect(today({ today: WED, days: {} }).note).toBe('Nothing planned for today.')
        expect(today({ today: WED, days: {}, done: [done(WED, 'strength', 'a')] }).note).toBe('Today\'s training is done.')
    })
})

describe('needsHim', () => {
    const drop = { lift: 'squat', name: 'Back Squat', from: 100, to: 90, misses: 2 }
    const says = (over: Partial<TrainHomeProgram>, open = false) => needsHim({ ...lift, ...over }, open)

    it('nothing to say', () => expect(says({})).toBeNull())
    it('one line for each kind, the restart first', () => {
        expect(says({ timeOffNote: 'Two weeks away.' })).toBe('Two weeks away.')
        expect(says({ drops: [drop] })).toBe('Two misses in a row on back squat. You can drop the weight.')
        expect(says({ timeOffNote: 'x', drops: [drop], restart: { days: 30 } }))
            .toBe('You have not done this for 30 days. You can start over.')
    })
    it('offers wait while a session is open, as on the Train page; the note stays', () => {
        expect(says({ restart: { days: 30 }, drops: [drop] }, true)).toBeNull()
        expect(says({ restart: { days: 30 }, timeOffNote: 'Two weeks away.' }, true)).toBe('Two weeks away.')
    })
})

describe('insideSession', () => {
    const shown = home({ today: THU, days: { strength: [4, 6, 7], rower: [2, 3, 5] } })
    const inside = (key: string) => insideSession(shown, shown.plan.find(s => s.sessionKey === key && !s.isNext)!)

    it('the next session of a program has its numbers', () => {
        expect(insideSession(shown, shown.plan[0])).toEqual({ numbers: lift.full })
    })
    it('later ones have their exercises, sets and reps', () => {
        expect(inside('b')).toMatchObject({ outline: { items: [{ title: 'Back Squat' }, { title: 'Overhead Press' }, { title: 'Deadlift' }] } })
        expect(inside('w1-endurance')).toMatchObject({ outline: { items: [{ title: 'Intervals' }] } })
    })
    it('so does an extra day', () => {
        expect(inside('steady')).toMatchObject({ outline: { items: [{ title: 'Distance' }], note: null } })
    })
    it('a program that is gone has nothing to show', () => {
        expect(insideSession({ ...shown, programs: [] }, shown.plan[0])).toBeNull()
    })
})

describe('upcomingWeek', () => {
    const list = (s: Setup) => upcomingWeek(home(s), s.today).map(u => `${u.day} ${u.title}${u.inside && 'numbers' in u.inside ? ' *' : ''}`)

    it('the seven days after today in date order, with numbers only for each program\'s next session', () => {
        expect(list({ today: WED })).toEqual([
            'Thu The Pete Plan: Week 1 speed: 8 x 500 m *',
            'Fri Madcow 5x5: B, light',
            'Mon Madcow 5x5: C, heavy',
            'Tue The Pete Plan: Week 1 endurance: 5 x 1,500 m',
            'Wed Madcow 5x5: A, medium',
        ])
    })
    it('the seventh day is in, the eighth is not', () => {
        expect(list({ today: THU, programs: [lift], days: { strength: [4, 5] } })).toEqual([
            'Fri Madcow 5x5: B, light', 'Thu Madcow 5x5: C, heavy',
        ])
    })
    it('a moved session is on its new day', () => {
        expect(list({ today: WED, programs: [lift], moves: { strength: [{ from: FRI, to: SAT }] } })[0]).toBe('Sat Madcow 5x5: B, light')
    })
    it('carries the full day for a screen reader', () => {
        expect(upcomingWeek(home({ today: WED }), WED)[0].fullDay).toBe('Thursday 17 December')
    })
})

describe('programsWithoutDays', () => {
    it('only those with no days picked', () => {
        expect(programsWithoutDays(home({ today: WED }))).toEqual([])
        expect(programsWithoutDays(home({ today: WED, days: { strength: [1] } }))).toEqual([row])
    })
})

describe('allowedDays', () => {
    const allowed = (s: Setup, date: string, enrolmentId = 'e1') => {
        const h = home(s)
        return allowedDays(planned(h, date, enrolmentId), s.today)
    }
    it('from today, between the sessions around it, and never the day it is on', () => {
        expect(allowed({ today: TUE }, WED)).toEqual([TUE, THU])
        expect(allowed({ today: MON }, WED)).toEqual([TUE, THU])
    })
    it('days of another program are open to it', () => {
        expect(allowed({ today: WED }, THU, 'e2')).toEqual([WED, FRI, SAT, SUN, '2026-12-21'])
    })
    it('none when the days around it are taken', () => {
        expect(allowed({ today: MON, programs: [lift], days: { strength: [1, 2, 3, 4, 5, 6, 7] } }, WED)).toEqual([])
    })
    it('never past the last day shown, where it would vanish', () => {
        const h = home({ today: MON, programs: [lift], days: { strength: [1] } })
        const last = h.plan[h.plan.length - 1]
        expect(last.date).toBe(addDays(MON, PLAN_DAYS))
        expect(allowedDays(last, MON).every(d => d < last.date)).toBe(true)
    })
})

describe('withMove', () => {
    it('shows the session on its new day, in date order, and changes nothing else', () => {
        const h = home({ today: MON })
        const moved = withMove(h, { enrolmentId: 'e1', from: WED }, THU)
        expect(planned(moved, THU)).toEqual({ ...planned(h, WED), date: THU })
        expect(moved.plan.map(s => s.date)).toEqual(moved.plan.map(s => s.date).sort())
        expect(moved.plan).toHaveLength(h.plan.length)
        expect(planned(h, WED)).toBeDefined()
    })
    it('back again gives the same plan', () => {
        const h = home({ today: MON })
        const id = { enrolmentId: 'e1', from: WED }
        expect(withMove(withMove(h, id, THU), id, WED).plan).toEqual(h.plan)
    })
    it('a session that is no longer there changes nothing', () => {
        const h = home({ today: MON })
        expect(withMove(h, { enrolmentId: 'e1', from: SUN }, THU).plan).toEqual(h.plan)
    })
})

describe('calendarSessions', () => {
    const on = (s: Setup, date: string) => calendarSessions(home(s)).get(date) ?? []

    it('a planned session with its short, wide and full names', () => {
        const h = home({ today: WED })
        expect(calendarSessions(h).get(FRI)).toEqual([{
            id: sessionId(planned(h, FRI)), domain: 'strength', short: 'MC', wide: 'MC: B, light',
            label: 'Madcow 5x5, B, light, Friday 18 December', doneId: null, planned: planned(h, FRI),
        }])
    })
    it('a finished one is a link to what was done, and cannot be moved', () => {
        expect(on({ today: WED, done: [done(MON, 'strength', 'a')] }, MON)).toEqual([{
            id: `w-${MON}-strength`, domain: 'strength', short: 'MC', wide: 'MC: A, medium',
            label: 'Madcow 5x5, A, medium, Monday 14 December, done', doneId: `w-${MON}-strength`, planned: null,
        }])
    })
    it('a session logged as not finished is still a link, but is not marked done', () => {
        expect(on({ today: WED, done: [done(MON, 'strength', 'a', { completed: false })] }, MON)).toEqual([{
            id: `w-${MON}-strength`, domain: 'strength', short: 'MC', wide: 'MC: A, medium',
            label: 'Madcow 5x5, A, medium, Monday 14 December, not finished', doneId: `w-${MON}-strength`, planned: null, notFinished: true,
        }])
    })
    it('two kinds on one day are both there, lifting first', () => {
        expect(on({ today: WED, days: { strength: [3], rower: [3] } }, WED).map(s => s.short)).toEqual(['MC', 'PP'])
        expect(on({ today: WED, days: { strength: [3], rower: [3] }, done: [done(WED, 'rower', 'steady')] }, WED).map(s => s.short))
            .toEqual(['MC', 'PP'])
    })
    it('a program that is gone keeps its stored name', () => {
        const old = done(MON, 'strength', 'x9', { programKey: 'old-plan', programVersion: 1, name: 'Day nine' })
        expect(on({ today: WED, done: [old] }, MON)).toMatchObject([
            { short: 'OP', wide: 'OP: Day nine', label: 'old-plan, Day nine, Monday 14 December, done' },
        ])
        const version = done(MON, 'strength', 'a', { programVersion: 99, name: 'a' })
        expect(on({ today: WED, done: [version] }, MON)).toMatchObject([{ wide: 'MC: a', label: 'Madcow 5x5, a, Monday 14 December, done' }])
    })
    it('an id stays with the session when it moves, so focus does too', () => {
        const h = home({ today: MON })
        const moved = withMove(h, { enrolmentId: 'e1', from: WED }, THU)
        expect(calendarSessions(moved).get(THU)!.map(s => s.id)).toContain(calendarSessions(h).get(WED)![0].id)
    })
})

describe('weekLoad', () => {
    const totals = (s: Setup) => weekLoad(home(s), s.today).map(d => d.totalLoad)

    it('this week, Monday to Sunday, finished and planned', () => {
        const week = weekLoad(home({ today: WED, done: [done(MON, 'strength', 'a')] }), WED)
        expect(week.map(d => d.date)).toEqual([MON, TUE, WED, THU, FRI, SAT, SUN])
        expect(week.map(d => d.sessions.map(s => s.modality).join())).toEqual(['LIFTING', '', 'LIFTING', 'CARDIO', 'LIFTING', '', ''])
    })
    it('a session weighs the same before and after it is done', () => {
        const days = { strength: [3] }
        expect(totals({ today: WED, days, done: [done(WED, 'strength', 'a')] })[2]).toBe(totals({ today: WED, days })[2])
    })
    it('what it does not know is left out, and never breaks the rest', () => {
        const strange = [
            done(MON, 'strength', 'gone'),
            done(TUE, 'strength', 'a', { programKey: 'old-plan' }),
            done(TUE, 'rower', 'steady', { programVersion: 99 }),
        ]
        expect(totals({ today: WED, days: { rower: [4] }, done: strange })).toEqual([0, 0, 0, 6, 0, 0, 0])
    })
})

describe('isTrainDrag', () => {
    it('only a session dragged from the programs\' calendar', () => {
        expect(isTrainDrag([DRAG_TYPE])).toBe(true)
        expect(isTrainDrag(['text/plain'])).toBe(false) // a session of the AI planner
        expect(isTrainDrag(['Files'])).toBe(false)
        expect(isTrainDrag([])).toBe(false)
    })
    it('is in lower case, as browsers give types back', () => expect(DRAG_TYPE).toBe(DRAG_TYPE.toLowerCase()))
})

describe('the words', () => {
    it('a full date', () => {
        expect(fullDate(FRI)).toBe('Friday 18 December')
        expect(fullDate('2027-01-03')).toBe('Sunday 3 January')
    })
    it('what is being moved, or that it cannot be', () => {
        expect(movingSentence('The Pete Plan: Week 1 speed', [THU])).toBe('Moving The Pete Plan: Week 1 speed. Choose a day.')
        expect(movingSentence('The Pete Plan: Week 1 speed', [])).toBe('The Pete Plan: Week 1 speed. No free day to move it to.')
    })
    it('a month that goes past the last planned day says so', () => {
        expect(pastTheEnd('2027-01-31', WED)).toBe(false)
        expect(pastTheEnd('2027-02-10', WED)).toBe(false)
        expect(pastTheEnd('2027-02-28', WED)).toBe(true)
    })
})
