import { describe, expect, it } from 'vitest'
import type { Domain } from '@/lib/train/format'
import type { TrainHome, TrainHomeProgram } from '@/lib/actions/train-sessions.helpers'
import { changedDays, groupPrograms, sameDays, spokenDay, toggleDay, weekStrip } from '../train-days.state'

const MON = '2026-12-14'
const WED = '2026-12-16'
const THU = '2026-12-17'
const SUN = '2026-12-20'

const program = (enrolmentId: string, domain: Domain) => ({ enrolmentId, domain, name: enrolmentId }) as TrainHomeProgram
const lift = program('madcow', 'strength')
const row = program('pete', 'rower')

type Home = Pick<TrainHome, 'programs' | 'days' | 'doneThisWeek' | 'daysKnown'>
const home = (over: Partial<Home> = {}): Home => ({
    programs: [lift, row], days: { strength: [1, 3, 5], rower: [2, 4] }, doneThisWeek: [], daysKnown: true, ...over,
})
const done = (date: string, domain: Domain) => ({ date, domain })

describe('weekStrip', () => {
    it('the week as designed: what is planned, what is done, and today', () => {
        const strip = weekStrip(home({ doneThisWeek: [done(MON, 'strength'), done('2026-12-15', 'rower')] }), WED)
        const planned = (domain: Domain, text: string, isDone = false) => ({ domain, text, planned: true, done: isDone })
        expect(strip).toEqual([
            { label: 'Mon', isToday: false, items: [planned('strength', 'Lift', true)] },
            { label: 'Tue', isToday: false, items: [planned('rower', 'Row', true)] },
            { label: 'Wed', isToday: true, items: [planned('strength', 'Lift')] },
            { label: 'Thu', isToday: false, items: [planned('rower', 'Row')] },
            { label: 'Fri', isToday: false, items: [planned('strength', 'Lift')] },
            { label: 'Sat', isToday: false, items: [] },
            { label: 'Sun', isToday: false, items: [] },
        ])
    })
    it('two kinds on one day keep the order of the domains, however the programs come', () => {
        const strip = weekStrip(home({ programs: [row, lift], days: { strength: [3], rower: [3] } }), WED)
        expect(strip[2].items.map(i => i.text)).toEqual(['Lift', 'Row'])
    })
    it('something done on a day it was not planned for shows with its tick', () => {
        const strip = weekStrip(home({ doneThisWeek: [done(SUN, 'rower')] }), SUN)
        expect(strip[6]).toEqual({
            label: 'Sun', isToday: true, items: [{ domain: 'rower', text: 'Row', planned: false, done: true }],
        })
    })
    it('two sessions of one kind on one day are one tick', () => {
        const strip = weekStrip(home({ doneThisWeek: [done(MON, 'strength'), done(MON, 'strength')] }), WED)
        expect(strip[0].items).toHaveLength(1)
    })
    it('days kept for a kind with no active program are not planned, but what was done still shows', () => {
        const strip = weekStrip(home({ programs: [row], doneThisWeek: [done(MON, 'strength')] }), WED)
        expect(strip[0].items).toEqual([{ domain: 'strength', text: 'Lift', planned: false, done: true }])
        expect(strip[2].items).toEqual([])
    })
    it('a week across a year end ticks the right day', () => {
        const strip = weekStrip(home({ doneThisWeek: [done('2026-12-31', 'rower')] }), '2027-01-01')
        expect(strip.map(d => d.items.some(i => i.done))).toEqual([false, false, false, true, false, false, false])
        expect(strip[4].isToday).toBe(true)
    })
})

describe('spokenDay', () => {
    const say = (over: Partial<Home>, today: string, i: number) => spokenDay(weekStrip(home(over), today)[i])
    it.each([
        ['planned today', {}, 2, 'Wednesday, today: lifting planned'],
        ['done', { doneThisWeek: [done(MON, 'strength')] }, 0, 'Monday: lifting done'],
        ['nothing', {}, 5, 'Saturday: nothing planned'],
        [
            'two kinds', { days: { strength: [2], rower: [2] }, doneThisWeek: [done('2026-12-15', 'strength')] }, 1,
            'Tuesday: lifting done, rowing planned',
        ],
    ] as [string, Partial<Home>, number, string][])('%s', (_, over, i, sentence) => {
        expect(say(over, WED, i)).toBe(sentence)
    })
})

describe('groupPrograms', () => {
    it('plain when no active program has days', () => {
        const plain = { mode: 'plain', offerDays: true }
        expect(groupPrograms(home({ days: { strength: [], rower: [] } }), WED)).toEqual(plain)
        expect(groupPrograms(home({ programs: [row], days: { strength: [1], rower: [] } }), WED)).toEqual(plain)
    })
    it('offers to pick days only when there is a program, and only when it is known that he has none', () => {
        const none = { strength: [], rower: [] }
        expect(groupPrograms(home({ programs: [] }), WED)).toEqual({ mode: 'plain', offerDays: false })
        expect(groupPrograms(home({ days: none, daysKnown: false }), WED)).toEqual({ mode: 'plain', offerDays: false })
    })
    it('today\'s program, and the other with its next day', () => {
        expect(groupPrograms(home(), WED)).toEqual({
            mode: 'days', today: [lift], other: [{ program: row, next: 'Thu' }], note: null,
        })
    })
    it('two kinds on one day are both for today, in the order home gives them', () => {
        const both = home({ programs: [row, lift], days: { strength: [3], rower: [3] } })
        expect(groupPrograms(both, WED)).toMatchObject({ today: [row, lift], other: [] })
    })
    it('a program with no days is under another day, with no next', () => {
        expect(groupPrograms(home({ days: { strength: [3], rower: [] } }), WED)).toMatchObject({
            today: [lift], other: [{ program: row, next: null }],
        })
    })
    it('once finished it moves to another day, and the note says so', () => {
        expect(groupPrograms(home({ doneThisWeek: [done(WED, 'strength')] }), WED)).toEqual({
            mode: 'days', today: [], note: 'Today\'s training is done.',
            other: [{ program: lift, next: 'Fri' }, { program: row, next: 'Thu' }],
        })
    })
    it('with one of two finished, the other is still for today', () => {
        const both = home({ days: { strength: [3], rower: [3] }, doneThisWeek: [done(WED, 'strength')] })
        expect(groupPrograms(both, WED)).toMatchObject({ today: [row], other: [{ program: lift, next: 'Wed' }], note: null })
    })
    it('a session finished on another day changes nothing today', () => {
        expect(groupPrograms(home({ doneThisWeek: [done(MON, 'strength')] }), WED)).toMatchObject({ today: [lift] })
    })
    it('nothing planned today, unless something was finished anyway', () => {
        expect(groupPrograms(home(), SUN)).toMatchObject({ today: [], note: 'Nothing planned for today.' })
        expect(groupPrograms(home({ doneThisWeek: [done(SUN, 'rower')] }), SUN)).toMatchObject({
            today: [], note: 'Today\'s training is done.',
        })
    })
    it('next goes round the week', () => {
        const next = (strength: number[], today: string) => {
            const g = groupPrograms(home({ programs: [lift], days: { strength, rower: [] }, doneThisWeek: [done(today, 'strength')] }), today)
            return g.mode === 'days' ? g.other[0].next : 'plain'
        }
        expect(next([1, 3], THU)).toBe('Mon')
        expect(next([4], THU)).toBe('Thu')
        expect(next([1, 7], SUN)).toBe('Mon')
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
