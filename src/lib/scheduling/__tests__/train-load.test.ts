import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { ProgramDefinition } from '@/lib/train/format'
import { trainSessionLoad, trainWeekLoad } from '../train-load'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition
const MON = '2026-12-14'

describe('trainSessionLoad, Concept2', () => {
    const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
    it('a test is a Test row', () => {
        expect(trainSessionLoad(c2, 'w1-d1')).toMatchObject({ totalLoad: 7 })
    })
    it('timed intervals and a steady row score as intervals and steady', () => {
        expect(trainSessionLoad(c2, 'w1-d2')).toMatchObject({ totalLoad: 6 })
        expect(trainSessionLoad(c2, 'w1-steady')).toMatchObject({ totalLoad: 4 })
    })
})

describe('trainSessionLoad, running', () => {
    const run = { ...pete, domain: 'run' } as ProgramDefinition
    it('a steady run is a moderate run on the legs', () => {
        const load = trainSessionLoad(run, 'steady')
        expect(load).toMatchObject({ modality: 'CARDIO', totalLoad: 4 })
        expect(load.primaryMuscleGroups).toContain('lower_body')
    })
})

describe('trainSessionLoad', () => {
    it.each(pete.sessions.map(s => s.key).concat('hard-distance'))('%s is a hard row', key => {
        expect(trainSessionLoad(pete, key)).toMatchObject({
            modality: 'CARDIO', totalLoad: 6, cnsLoad: 4, muscularLoad: 4, isHighIntensity: true, primaryMuscleGroups: ['upper_body'],
        })
    })
    it('steady is a moderate row', () => {
        expect(trainSessionLoad(pete, 'steady')).toMatchObject({
            sessionName: 'Steady distance', modality: 'CARDIO', totalLoad: 4, cnsLoad: 2, muscularLoad: 3, isHighIntensity: false,
        })
    })
    it('version 2 scores its steady rows moderate and its hard row hard', () => {
        const v2 = getProgram('pete-plan', 2) as ProgramDefinition
        expect(trainSessionLoad(v2, 'w1-steady-a')).toMatchObject({ modality: 'CARDIO', isHighIntensity: false })
        expect(trainSessionLoad(v2, 'w1-hard')).toMatchObject({ modality: 'CARDIO', isHighIntensity: true })
    })
    it('lifting is scored from the lifts in the session', () => {
        expect(trainSessionLoad(madcow, 'a')).toMatchObject({
            sessionName: 'A, medium', modality: 'LIFTING', totalLoad: 7, cnsLoad: 5, muscularLoad: 6,
            primaryMuscleGroups: ['quads', 'chest', 'back'], isLowerBodyDominant: true, isUpperBodyDominant: true,
        })
        expect(trainSessionLoad(madcow, 'b').primaryMuscleGroups).toEqual(['quads', 'shoulders', 'hamstrings'])
    })
    it('counts every set', () => {
        const longer = structuredClone(madcow)
        longer.sessions[0].slots.push(structuredClone(longer.sessions[0].slots[0]), structuredClone(longer.sessions[0].slots[0]))
        expect(trainSessionLoad(longer, 'a').totalLoad).toBe(8) // 25 sets
    })
    it('no word in a name changes the load', () => {
        const renamed = structuredClone(pete)
        renamed.sessions[0].name = 'Recovery test, easy'
        expect(trainSessionLoad(renamed, 'w1-speed')).toEqual({
            ...trainSessionLoad(pete, 'w1-speed'), sessionName: 'Recovery test, easy',
        })
    })
    it('refuses a session the program does not have', () => {
        expect(() => trainSessionLoad(pete, 'a')).toThrow('unknown session "a" in pete-plan')
    })
})

describe('trainWeekLoad', () => {
    it('adds up the week from Monday, and gives no advice about what meets on a day', () => {
        const week = trainWeekLoad(MON, [
            { date: MON, def: madcow, sessionKey: 'a' },
            { date: '2026-12-15', def: madcow, sessionKey: 'b' },
            { date: '2026-12-15', def: pete, sessionKey: 'w1-speed' },
            { date: '2026-12-20', def: pete, sessionKey: 'steady' },
            { date: '2026-12-13', def: pete, sessionKey: 'steady' },
            { date: '2026-12-21', def: pete, sessionKey: 'steady' },
        ])
        expect(week.map(d => [d.date, d.dayOfWeek, d.totalLoad, d.status])).toEqual([
            [MON, 'Mon', 7, 'heavy'],
            ['2026-12-15', 'Tue', 13, 'overloaded'],
            ['2026-12-16', 'Wed', 0, 'rest'],
            ['2026-12-17', 'Thu', 0, 'rest'],
            ['2026-12-18', 'Fri', 0, 'rest'],
            ['2026-12-19', 'Sat', 0, 'rest'],
            ['2026-12-20', 'Sun', 4, 'moderate'],
        ])
        expect(week[1].sessions.map(s => s.sessionName)).toEqual(['B, light', 'Week 1 speed: 8 x 500 m'])
        expect(week.flatMap(d => d.conflicts)).toEqual([])
    })
    it('a week over a year end has seven days', () => {
        const week = trainWeekLoad('2026-12-28', [{ date: '2027-01-01', def: madcow, sessionKey: 'c' }])
        expect(week).toHaveLength(7)
        expect(week[4]).toMatchObject({ date: '2027-01-01', dayOfWeek: 'Fri', totalLoad: 7 })
    })
})
