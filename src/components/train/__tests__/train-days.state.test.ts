import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import { addDays } from '@/lib/train/dates'
import type { Domain, ProgramDefinition } from '@/lib/train/format'
import { planSessions, type SessionMove } from '@/lib/train/schedule'
import type { TrainHome, TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import { changedDays, groupPrograms, nothingLeft, sameDays, spokenDay, toggleDay, weekStrip } from '../train-days.state'

const MON = '2026-12-14'
const TUE = '2026-12-15'
const WED = '2026-12-16'
const THU = '2026-12-17'
const SUN = '2026-12-20'

const program = (enrolmentId: string, domain: Domain) => ({ enrolmentId, domain, name: enrolmentId }) as TrainHomeProgram
const lift = program('madcow', 'strength')
const row = program('pete', 'rower')
const run = program('couch', 'run')
const DEFS = { strength: getProgram('madcow-5x5'), rower: getProgram('pete-plan', 1), run: getProgram('nhs-couch-to-5k') } as Record<Domain, ProgramDefinition>

type Home = Pick<TrainHome, 'programs' | 'plan' | 'finished' | 'daysKnown'>
type Setup = {
    today: string
    programs?: TrainHomeProgram[]
    days?: Partial<Record<Domain, number[]>>
    moves?: Partial<Record<Domain, SessionMove[]>>
    done?: [date: string, domain: Domain][]
    /** Logged with "Finished? No": the session stays next. */
    undone?: [date: string, domain: Domain][]
    daysKnown?: boolean
}
/** The home page as the server sends it, with its plan made by the real planner. */
function home({ today, programs = [lift, row], days = { strength: [1, 3, 5], rower: [2, 4] }, moves = {}, done = [], undone = [], daysKnown = true }: Setup): Home {
    const plan = programs.flatMap(({ enrolmentId, domain }) =>
        planSessions({
            def: DEFS[domain], state: { cursor: 0 }, days: days[domain] ?? [], moves: moves[domain] ?? [],
            finishedOn: [...done, ...undone].filter(d => d[1] === domain).map(d => d[0]), today, until: addDays(today, 56),
        }).map(s => ({ ...s, enrolmentId, domain })),
    ).sort((a, b) => a.date.localeCompare(b.date))
    const finished = [
        ...done.map(([date, domain]) => ({ date, domain, completed: true })),
        ...undone.map(([date, domain]) => ({ date, domain, completed: false })),
    ] as Home['finished']
    return { programs, plan, finished, daysKnown }
}

describe('weekStrip', () => {
    const strip = (s: Setup) => weekStrip(home(s), s.today)
    const texts = (s: Setup) => strip(s).map(d => d.items.map(i => i.text + (i.done ? ' done' : i.notFinished ? ' not finished' : '')).join(', '))

    it('what was done, what is planned, and today', () => {
        expect(strip({ today: WED, done: [[MON, 'strength'], [TUE, 'rower']] })).toEqual([
            { label: 'Mon', isToday: false, items: [{ domain: 'strength', text: 'Lift', done: true }] },
            { label: 'Tue', isToday: false, items: [{ domain: 'rower', text: 'Row', done: true }] },
            { label: 'Wed', isToday: true, items: [{ domain: 'strength', text: 'Lift', done: false }] },
            { label: 'Thu', isToday: false, items: [{ domain: 'rower', text: 'Row', done: false }] },
            { label: 'Fri', isToday: false, items: [{ domain: 'strength', text: 'Lift', done: false }] },
            { label: 'Sat', isToday: false, items: [] },
            { label: 'Sun', isToday: false, items: [] },
        ])
    })
    it('a day that went by without its session is empty, because the session has moved on', () => {
        expect(texts({ today: WED })).toEqual(['', '', 'Lift', 'Row', 'Lift', '', ''])
    })
    it('a moved session is on its new day', () => {
        expect(texts({ today: MON, moves: { strength: [{ from: WED, to: TUE }], rower: [{ from: THU, to: SUN }] } }))
            .toEqual(['Lift', 'Lift, Row', '', '', 'Lift', '', 'Row'])
    })
    it('two kinds on one day keep the order of the domains, however the programs come', () => {
        expect(texts({ today: WED, programs: [row, lift], days: { strength: [3], rower: [3] } })[2]).toBe('Lift, Row')
    })
    it('something done on a day it was not planned for shows with its tick', () => {
        expect(texts({ today: SUN, done: [[SUN, 'rower']] })[6]).toBe('Row done')
    })
    it('a session logged as not finished shows its day, with no tick and not as done', () => {
        const s = { today: WED, programs: [lift], days: { strength: [3, 5] }, undone: [[WED, 'strength']] } as Setup
        expect(texts(s)).toEqual(['', '', 'Lift not finished', '', 'Lift', '', ''])
        expect(strip(s)[2].items).toEqual([{ domain: 'strength', text: 'Lift', done: false, notFinished: true }])
        expect(texts({ ...s, days: { strength: [1, 3, 5] }, undone: [[MON, 'strength']] })[0]).toBe('Lift not finished')
    })
    it('a not finished session does not hide a finished one on the same day', () => {
        const both = strip({ today: WED, undone: [[MON, 'strength']], done: [[MON, 'strength']] })[0].items
        expect(both).toEqual([{ domain: 'strength', text: 'Lift', done: true }])
    })
    it('two sessions of one kind on one day are one tick', () => {
        expect(texts({ today: WED, done: [[MON, 'strength'], [MON, 'strength']] })[0]).toBe('Lift done')
    })
    it('days kept for a kind with no active program are not planned, but what was done still shows', () => {
        expect(texts({ today: WED, programs: [row], done: [[MON, 'strength']] })).toEqual(['Lift done', '', '', 'Row', '', '', ''])
    })
    it('a week across a year end ticks the right day, and nothing from the weeks around it', () => {
        expect(texts({ today: '2027-01-01', days: {}, done: [['2026-12-24', 'rower'], ['2026-12-31', 'rower']] }))
            .toEqual(['', '', '', 'Row done', '', '', ''])
    })
})

describe('spokenDay', () => {
    it.each([
        ['planned today', { today: WED }, 2, 'Wednesday, today: lifting planned'],
        ['done', { today: WED, done: [[MON, 'strength']] }, 0, 'Monday: lifting done'],
        ['nothing', { today: WED }, 5, 'Saturday: nothing planned'],
        ['running', { today: WED, done: [[MON, 'run']] }, 0, 'Monday: running done'],
        ['running planned', { today: WED, programs: [run], days: { run: [3] } }, 2, 'Wednesday, today: running planned'],
        [
            'two kinds', { today: TUE, days: { strength: [2], rower: [2] }, done: [[TUE, 'strength']] }, 1,
            'Tuesday, today: lifting done, rowing planned',
        ],
    ] as [string, Setup, number, string][])('%s', (_, setup, i, sentence) => {
        expect(spokenDay(weekStrip(home(setup), setup.today)[i])).toBe(sentence)
    })
})

describe('spokenDay, not finished', () => {
    it('never says done for a session logged as not finished', () => {
        const setup: Setup = { today: THU, programs: [lift, run], days: { strength: [1, 3, 5], run: [4] }, undone: [[THU, 'run']], done: [[THU, 'strength']] }
        const day = weekStrip(home(setup), THU)[3]
        expect(spokenDay(day)).toBe('Thursday, today: lifting done, running not finished')
        expect(spokenDay({ ...day, items: [{ domain: 'run', text: 'Run', done: false }] })).toBe('Thursday, today: running planned')
    })
})

describe('nothingLeft', () => {
    const say = (s: Setup) => nothingLeft(home(s), s.today)
    it('is done when every session today was completed', () => {
        expect(say({ today: WED, done: [[WED, 'strength']] })).toBe('Today\'s training is done.')
        expect(say({ today: WED, done: [[WED, 'strength'], [WED, 'rower']] })).toBe('Today\'s training is done.')
    })
    it('says how much is done, as a percentage, when only some of today was completed', () => {
        expect(say({ today: WED, done: [[WED, 'strength']], undone: [[WED, 'rower']] })).toBe('Today\'s training is 50% done.')
        expect(say({ today: WED, done: [[WED, 'strength']], undone: [[WED, 'rower'], [WED, 'run']] })).toBe('Today\'s training is 33% done.')
        expect(say({ today: WED, done: [[WED, 'strength'], [WED, 'rower']], undone: [[WED, 'run']] })).toBe('Today\'s training is 67% done.')
    })
    it('says the session is still next when today only has not finished ones', () => {
        expect(say({ today: WED, undone: [[WED, 'strength']] })).toBe('Not finished today. That session is still next.')
    })
    it('says nothing is planned when nothing was logged', () => {
        expect(say({ today: WED })).toBe('Nothing planned for today.')
        expect(say({ today: WED, done: [[MON, 'strength']], undone: [[TUE, 'rower']] })).toBe('Nothing planned for today.')
    })
})

describe('groupPrograms', () => {
    const groups = (s: Setup) => groupPrograms(home(s), s.today)
    const forToday = (p: TrainHomeProgram, extra: string | null = null) => ({ program: p, extra })

    it('plain when no active program has days', () => {
        const plain = { mode: 'plain', offerDays: true }
        expect(groups({ today: WED, days: {} })).toEqual(plain)
        expect(groups({ today: WED, programs: [row], days: { strength: [1] } })).toEqual(plain)
    })
    it('offers to pick days only when there is a program, and only when it is known that he has none', () => {
        expect(groups({ today: WED, programs: [] })).toEqual({ mode: 'plain', offerDays: false })
        expect(groups({ today: WED, days: {}, daysKnown: false })).toEqual({ mode: 'plain', offerDays: false })
    })
    it('today\'s program, and the other with its next day', () => {
        expect(groups({ today: WED })).toEqual({
            mode: 'days', today: [forToday(lift)], other: [{ program: row, next: 'Thu' }], note: null,
        })
    })
    it('two kinds on one day are both for today, in the order home gives them', () => {
        expect(groups({ today: WED, programs: [row, lift], days: { strength: [3], rower: [3] } }))
            .toMatchObject({ today: [forToday(row), forToday(lift)], other: [] })
    })
    it('on a steady day the card opens with the steady session', () => {
        const days = { rower: [2, 3, 5] }
        expect(groups({ today: WED, programs: [row], days })).toMatchObject({ today: [forToday(row, 'steady')] })
        expect(groups({ today: TUE, programs: [row], days })).toMatchObject({ today: [forToday(row)] })
    })
    it('a session moved to today is for today, and one moved away is not', () => {
        const moves = { strength: [{ from: WED, to: THU }], rower: [{ from: THU, to: WED }] }
        expect(groups({ today: WED, moves })).toMatchObject({ today: [forToday(row)], other: [{ program: lift, next: 'Thu' }] })
    })
    it('a program with no days is under another day, with no next', () => {
        expect(groups({ today: WED, days: { strength: [3] } })).toMatchObject({
            today: [forToday(lift)], other: [{ program: row, next: null }],
        })
    })
    it('once finished it moves to another day, and the note says so', () => {
        expect(groups({ today: WED, done: [[WED, 'strength']] })).toEqual({
            mode: 'days', today: [], note: 'Today\'s training is done.',
            other: [{ program: lift, next: 'Fri' }, { program: row, next: 'Thu' }],
        })
    })
    it('with one of two finished, the other is still for today', () => {
        expect(groups({ today: WED, days: { strength: [3], rower: [3] }, done: [[WED, 'strength']] }))
            .toMatchObject({ today: [forToday(row)], other: [{ program: lift, next: 'Wed' }], note: null })
    })
    it('a session finished on another day changes nothing today', () => {
        expect(groups({ today: WED, done: [[MON, 'strength']] })).toMatchObject({ today: [forToday(lift)] })
    })
    it('nothing planned today, unless something was finished anyway', () => {
        expect(groups({ today: SUN })).toMatchObject({ today: [], note: 'Nothing planned for today.' })
        expect(groups({ today: SUN, done: [[SUN, 'rower']] })).toMatchObject({ today: [], note: 'Today\'s training is done.' })
    })
    it('next goes round the week, and gives the date when the weekday alone would mean a sooner day', () => {
        const next = (strength: number[], today: string, moves: SessionMove[] = []) => {
            const g = groups({ today, programs: [lift], days: { strength }, moves: { strength: moves }, done: [[today, 'strength']] })
            return g.mode === 'days' ? g.other[0].next : 'plain'
        }
        expect(next([1, 3], THU)).toBe('Mon')
        expect(next([4], THU)).toBe('Thu')
        expect(next([1, 7], SUN)).toBe('Mon')
        expect(next([4], THU, [{ from: '2026-12-24', to: '2026-12-26' }])).toBe('Sat 26 Dec')
    })
})

describe('the picker', () => {
    it('a tap adds a day in its place, and a second tap takes it away', () => {
        expect(toggleDay([1, 5], 3)).toEqual([1, 3, 5])
        expect(toggleDay([1, 3, 5], 3)).toEqual([1, 5])
        expect(toggleDay([], 7)).toEqual([7])
    })
    it('the start form sends days only when he changed them', () => {
        expect(changedDays([1, 3], [1, 3])).toBeUndefined()
        expect(changedDays([], [])).toBeUndefined()
        expect(changedDays([1], [1, 3])).toEqual([1])
        expect(changedDays([], [1, 3])).toEqual([])
    })
    it('days that could not be read are never sent', () => {
        expect(changedDays([], null)).toBeUndefined()
        expect(changedDays([1], null)).toBeUndefined()
    })
    it('knows whether anything changed', () => {
        expect(sameDays([1, 3], [1, 3])).toBe(true)
        expect(sameDays([1, 3], [1])).toBe(false)
        expect(sameDays([1, 3], [1, 4])).toBe(false)
        expect(sameDays([], [])).toBe(true)
    })
})
