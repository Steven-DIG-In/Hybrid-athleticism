import { describe, it, expect } from 'vitest'
import { CATALOGUE, getProgram } from '@/lib/train/catalogue'
import { kettlebellProgram } from '@/lib/train/__tests__/fixtures/kettlebell-program'
import { start, prescribe } from '@/lib/train/runner'
import { runWalkProgram, RUN_3_BLOCKS, WEEK_1_BLOCKS } from '@/lib/train/__tests__/fixtures/run-walk-program'
import {
    DOMAIN_ACTIVITY,
    DOMAIN_LABELS,
    DOMAIN_SHORT,
    LEVEL_LABELS,
    NEXT_WEIGHT_EXPLANATION,
    backLabel,
    daysLabel,
    describeDistance,
    describeIntervals,
    describePieces,
    describeRunWalk,
    licenceLine,
    shapeLabel,
    describePrescribed,
    describeSession,
    formatRest,
    loadErrorSentence,
    outlineSession,
    programNotes,
    programShortName,
    safeReturnTo,
    summarisePrescribed,
    verdictLabel,
    ESTIMATE_NOTE,
    FOLLOW_AS_WRITTEN,
    TIP_FROM,
    commitment,
    minutesText,
    shortOnTimeTips,
    spanText,
    warmUpLine,
} from '../program-text'

const madcow = () => getProgram('madcow-5x5')!
const pete = () => getProgram('pete-plan', 1)!
const sessionOf = (def: ReturnType<typeof madcow>, key: string) =>
    [...def.sessions, ...def.optional].find((s) => s.key === key)!

describe('intervals', () => {
    it('formats rests as m:ss', () => {
        expect(formatRest(210)).toBe('3:30')
        expect(formatRest(90)).toBe('1:30')
        expect(formatRest(300)).toBe('5:00')
    })

    it('groups equal pieces and ignores the empty rest after the last', () => {
        const reps = sessionOf(pete(), 'w1-speed').slots[0]
        if (reps.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(reps.reps)).toEqual(['8 × 500 m, 3:30 rest'])
        const endurance = sessionOf(pete(), 'w1-endurance').slots[0]
        if (endurance.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(endurance.reps)).toEqual(['5 × 1,500 m, 5:00 rest'])
    })

    it('lists a pyramid in order', () => {
        const s = sessionOf(pete(), 'w2-speed').slots[0]
        if (s.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(s.reps)).toEqual([
            '250 m, 1:30 rest',
            '500 m, 3:00 rest',
            '750 m, 4:30 rest',
            '1,000 m, 6:00 rest',
            '750 m, 4:30 rest',
            '500 m, 3:00 rest',
            '250 m',
        ])
    })

    it('lists unequal pieces one by one', () => {
        const s = sessionOf(pete(), 'w3-endurance').slots[0]
        if (s.kind !== 'intervals') throw new Error('not intervals')
        expect(describeIntervals(s.reps)).toEqual(['3,000 m, 5:00 rest', '2,500 m, 5:00 rest', '2,000 m'])
    })
})

describe('distance', () => {
    it('gives the range, stroke rate and note', () => {
        const s = sessionOf(pete(), 'steady').slots[0]
        if (s.kind !== 'distance') throw new Error('not distance')
        expect(describeDistance(s)).toEqual([
            '8 to 15 km',
            '22 to 25 strokes a minute',
            'At least 10 seconds per 500 m slower than your endurance intervals.',
        ])
    })

    it('says "or more" with no top end and omits a missing stroke rate', () => {
        const s = sessionOf(pete(), 'hard-distance').slots[0]
        if (s.kind !== 'distance') throw new Error('not distance')
        expect(describeDistance(s)).toEqual(['5 km or more', 'Faster than steady. No set target.'])
    })

    it('writes a half kilometre as 7.5, and equal ends as one number', () => {
        expect(describeDistance({ minMeters: 7500, maxMeters: 7500, strokeRate: null, note: '' })[0]).toBe('7.5 km')
    })
})

describe('ramps and whole sessions', () => {
    const slots = (def: ReturnType<typeof madcow>, key: string) =>
        describeSession(def, sessionOf(def, key)).blocks.map((b) => [b.title, b.lines])
    const FIVE_UP = [
        '50% \u00d7 5',
        '62.5% \u00d7 5',
        '75% \u00d7 5',
        '87.5% \u00d7 5',
        '100% \u00d7 5 (the set that counts)',
    ]
    const FOUR_UP = ['62.5% \u00d7 5', '75% \u00d7 5', '87.5% \u00d7 5', '100% \u00d7 5 (the set that counts)']
    const TRIPLE = [
        '50% \u00d7 5 of your current weight',
        '62.5% \u00d7 5 of your current weight',
        '75% \u00d7 5 of your current weight',
        '87.5% \u00d7 5 of your current weight',
        '100% \u00d7 3 of your next weight',
        '75% \u00d7 8 of your current weight',
    ]

    it('writes every slot of Madcow A', () => {
        expect(slots(madcow(), 'a')).toEqual([
            ['Back Squat: 5 sets of 5, building up to your next weight', FIVE_UP],
            ['Bench Press: 5 sets of 5, building up to your next weight', FIVE_UP],
            ['Barbell Row: 5 sets of 5, building up to your next weight', FIVE_UP],
        ])
    })

    it('writes every slot of Madcow B, with a top below 100% named as a share', () => {
        expect(slots(madcow(), 'b')).toEqual([
            [
                'Back Squat: 4 sets of 5, building up to 75% of your current weight',
                ['50% \u00d7 5', '62.5% \u00d7 5', '75% \u00d7 5', '75% \u00d7 5'],
            ],
            ['Overhead Press: 4 sets of 5, building up to your next weight', FOUR_UP],
            ['Deadlift: 4 sets of 5, building up to your next weight', FOUR_UP],
        ])
    })

    it('writes every slot of Madcow C, naming each weight where a slot mixes them', () => {
        expect(slots(madcow(), 'c')).toEqual([
            ['Back Squat: 6 sets, building up to your next weight', TRIPLE],
            ['Bench Press: 6 sets, building up to your next weight', TRIPLE],
            ['Barbell Row: 6 sets, building up to your next weight', TRIPLE],
        ])
    })

    it('never mentions weeks', () => {
        for (const def of [madcow(), kettlebellProgram]) {
            for (const s of [...def.sessions, ...def.optional]) {
                expect(JSON.stringify(describeSession(def, s))).not.toMatch(/week/i)
            }
        }
    })

    it('writes every slot of the kettlebell program', () => {
        const up = (reps: number) => ['60% \u00d7 ' + reps, '80% \u00d7 ' + reps, '100% \u00d7 ' + reps + ' (the set that counts)']
        expect(slots(kettlebellProgram, 'press-day')).toEqual([
            ['Kettlebell Press: 3 sets of 5, building up to your next weight', up(5)],
        ])
        expect(slots(kettlebellProgram, 'squat-day')).toEqual([
            ['Goblet Squat: 3 sets of 8, building up to your next weight', up(8)],
        ])
    })

    it('explains the next weight once, for programs with lifts only', () => {
        expect(programNotes(madcow())).toEqual([NEXT_WEIGHT_EXPLANATION])
        expect(programNotes(kettlebellProgram)).toEqual([NEXT_WEIGHT_EXPLANATION])
        expect(programNotes(pete())).toEqual([])
        expect(NEXT_WEIGHT_EXPLANATION).toBe(
            'Your next weight is the one you are working towards. Get every rep in the set that counts, at the weight shown, and it goes up.'
        )
    })

    it('tags hard days and carries the session name', () => {
        const a = describeSession(madcow(), sessionOf(madcow(), 'a'))
        expect(a.name).toBe('A, medium')
        expect(a.hard).toBe(true)
        expect(describeSession(madcow(), sessionOf(madcow(), 'b')).hard).toBe(false)
    })

    it('writes a rower session as intervals', () => {
        const s = describeSession(pete(), sessionOf(pete(), 'w1-speed'))
        expect(s.blocks).toEqual([{ title: null, lines: ['8 × 500 m, 3:30 rest'] }])
    })
})

describe('describePrescribed', () => {
    const LOADING = { step: 2.5, min: 20 }

    it('lists a lift with its weights and marks the top set', () => {
        const def = madcow()
        const state = start(def, { bests: { squat: 85, bench: 60, row: 60, press: 40, deadlift: 100 }, rowed: [] })
        const rx = prescribe(def, state, { variant: 'full', loading: LOADING })
        const text = describePrescribed(rx.items[0])
        expect(text.title).toBe('Back Squat')
        expect(text.lines.at(-1)).toBe('77.5 kg × 5 (top set)')
        expect(text.why).toBe(rx.items[0].why)
    })

    it('gives intervals a target and rests', () => {
        const def = pete()
        const state = start(def, { bests: {}, rowed: [{ meters: 10000, seconds: 2476.9 }] })
        const rx = prescribe(def, state, { variant: 'full', loading: LOADING })
        const text = describePrescribed(rx.items[0])
        expect(text.lines).toEqual(['8 × 500 m, 3:30 rest', 'Target: 2:03.8 per 500 m'])
    })

    it('describes easy rowing and a distance limit', () => {
        expect(describePrescribed({ kind: 'easy', minutes: 15, why: 'w' }).lines).toEqual(['15 minutes, easy'])
        const d = describePrescribed({
            kind: 'distance', minMeters: 8000, maxMeters: 15000, strokeRate: [22, 25], noFasterThan: 132, why: 'w',
        })
        expect(d.lines).toEqual(['8 to 15 km', '22 to 25 strokes a minute', 'No faster than 2:12.0 per 500 m'])
    })
})

describe('card labels', () => {
    it('writes days a week, and a range when core and max differ', () => {
        expect(daysLabel({ coreDaysPerWeek: 3, maxDaysPerWeek: 3 })).toBe('3 days a week')
        expect(daysLabel({ coreDaysPerWeek: 2, maxDaysPerWeek: 6 })).toBe('2 to 6 days a week')
        expect(daysLabel({ coreDaysPerWeek: 1, maxDaysPerWeek: 1 })).toBe('1 day a week')
    })
    it('words verdicts, levels and domains', () => {
        expect(verdictLabel('recommended')).toBe('Recommended')
        expect(verdictLabel('fits')).toBe('Also fits')
        expect(verdictLabel('not-now')).toBe('Not a fit right now')
        expect(LEVEL_LABELS).toEqual({ beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' })
        expect(DOMAIN_LABELS).toEqual({ strength: 'Strength', rower: 'Rower', run: 'Running' })
        expect(DOMAIN_SHORT).toEqual({ strength: 'Lift', rower: 'Row', run: 'Run' })
        expect(DOMAIN_ACTIVITY).toEqual({ strength: 'lifting', rower: 'rowing', run: 'running' })
    })
})

describe('error sentences', () => {
    it('turns a dropped connection into a sentence', () => {
        expect(loadErrorSentence('No connection')).toBe('Could not reach the server. Check your connection and try again.')
    })
    it('passes a real message through', () => {
        expect(loadErrorSentence('Could not save. Try again.')).toBe('Could not save. Try again.')
    })
})

describe('backLabel', () => {
    it('says Train for the Train home and Back anywhere else', () => {
        expect(backLabel('/train')).toBe('Train')
        expect(backLabel('/train/programs/abc')).toBe('Back')
    })
})

describe('safeReturnTo', () => {
    it('keeps paths inside Train and defaults to /train', () => {
        expect(safeReturnTo('/train/programs/abc')).toBe('/train/programs/abc')
        expect(safeReturnTo('/train')).toBe('/train')
        for (const bad of [undefined, '', 'https://evil.com', '//evil.com', '/dashboard', '/trainer', ['a']]) {
            expect(safeReturnTo(bad as string | undefined)).toBe('/train')
        }
    })
})

describe('summarisePrescribed', () => {
    const lift = (sets: { reps: number; weight: number; progresses: boolean }[]) =>
        ({ kind: 'lift' as const, lift: 'squat', exerciseName: 'Back Squat', why: 'Starting weight.', sets })
    const set = (weight: number, reps: number) => ({ weight, reps, progresses: false })

    it('puts a lift on one line with its heaviest weight', () => {
        expect(summarisePrescribed(lift([set(37.5, 5), set(57.5, 5), set(77.5, 5)]))).toEqual({
            title: 'Back Squat', lines: ['3 sets of 5, up to 77.5 kg'], why: 'Starting weight.',
        })
    })
    it('leaves the reps out when they differ, and finds a top set that is not last', () => {
        expect(summarisePrescribed(lift([set(67.5, 5), set(80, 3), set(57.5, 8)])).lines).toEqual(['3 sets, up to 80 kg'])
    })
    it('keeps a row as it is', () => {
        const easy = { kind: 'easy' as const, minutes: 15, why: 'Easy today.' }
        expect(summarisePrescribed(easy)).toEqual(describePrescribed(easy))
    })
})

describe('programShortName', () => {
    it('is two letters for the programs there are, and no two share one', () => {
        expect(programShortName('madcow-5x5')).toBe('MC')
        expect(programShortName('pete-plan')).toBe('PP')
        expect(new Set(CATALOGUE.map(p => programShortName(p.key))).size).toBe(CATALOGUE.length)
    })
    it('a program nobody named yet gets its initials', () => {
        expect(programShortName('kettlebell-basics')).toBe('KB')
    })
})

describe('outlineSession', () => {
    const outline = (def: ReturnType<typeof madcow>, key: string) => outlineSession(def, sessionOf(def, key))

    it('lifts as sets and reps, with no weights', () => {
        expect(outline(madcow(), 'a')).toEqual({
            items: ['Back Squat', 'Bench Press', 'Barbell Row'].map((title) => ({ title, lines: ['5 sets of 5'] })),
            note: 'The weights depend on your sessions before this one.',
        })
    })
    it('sets of different reps in their order', () => {
        expect(outline(madcow(), 'c').items[0].lines).toEqual(['4 sets of 5, 1 set of 3, 1 set of 8'])
    })
    it('intervals with their rests, and no target', () => {
        expect(outline(pete(), 'w1-speed')).toEqual({
            items: [{ title: 'Intervals', lines: ['8 \u00d7 500 m, 3:30 rest'] }],
            note: 'The target pace depends on your rows before this one.',
        })
    })
    it('a steady row needs no note', () => {
        expect(outline(pete(), 'steady')).toEqual({
            items: [{
                title: 'Distance',
                lines: ['8 to 15 km', '22 to 25 strokes a minute', 'At least 10 seconds per 500 m slower than your endurance intervals.'],
            }],
            note: null,
        })
    })
    it('says something for every session of every program', () => {
        for (const def of CATALOGUE) {
            for (const session of [...def.sessions, ...def.optional]) {
                const { items } = outlineSession(def, session)
                expect(items.length).toBeGreaterThan(0)
                expect(items.every((i) => i.title && i.lines.length > 0)).toBe(true)
            }
        }
    })
})

describe('timed pieces, tests and licences', () => {
    const c2 = () => getProgram('concept2-2k-12-week')!
    const four = Array.from({ length: 4 }, (_, i) => ({ seconds: 240, restSec: i === 3 ? 0 : 120 }))
    const item = (over: object) => ({ kind: 'pieces', sport: 'row', pieces: four, targetPace: null, note: '', why: 'w', ...over }) as never

    it('describes pieces', () => {
        expect(describePieces(four)).toEqual(['4 \u00d7 4:00, 2:00 rest'])
        expect(describePieces([{ meters: 5000, restSec: 0 }])).toEqual(['5,000 m'])
        expect(describePieces([{ seconds: 1800, restSec: 0 }])).toEqual(['30:00'])
    })
    it('describes recovery by distance', () => {
        const reps = Array.from({ length: 5 }, (_, i) => ({ meters: 400, restSec: 0, ...(i < 4 ? { recoveryMeters: 400 } : {}) }))
        expect(describePieces(reps)).toEqual(['5 \u00d7 400 m, 400 m jog or walk to recover'])
        expect(shapeLabel('m400/rm400')).toBe('400 m pieces, 400 m recovery')
    })
    it('shows race pace for information only', () => {
        const reps = [{ meters: 400, restSec: 0 }]
        expect(describePrescribed(item({ sport: 'run', pieces: reps, racePace: 336 })).lines)
            .toEqual(['400 m', 'Your 5K race pace: 5:36 per km. Run these faster.'])
        expect(describePrescribed(item({ sport: 'run', pieces: reps, racePace: null })).lines).toEqual(['400 m'])
    })
    it('describes prescribed pieces and tests', () => {
        expect(describePrescribed(item({ targetPace: 112.5 }))).toEqual({
            title: 'Intervals', lines: ['4 \u00d7 4:00, 2:00 rest', 'Target: 1:52.5 per 500 m'], why: 'w',
        })
        expect(describePrescribed(item({ pieces: [{ meters: 5000, restSec: 0 }], note: 'Even.' })).title).toBe('Steady')
        const test = { kind: 'test', sport: 'row', meters: 2000, label: 'test', lastPace: null, note: 'Row it evenly.', why: 'w' }
        expect(describePrescribed(test as never)).toEqual({ title: 'Test', lines: ['2,000 m', 'Row it evenly.'], why: 'w' })
        expect(describePrescribed({ ...test, label: 'race' } as never).title).toBe('Race')
    })
    it('outlines Concept2: a note for pieces, none for a test', () => {
        const def = c2()
        const timed = outlineSession(def, def.sessions[1])
        expect(timed.note).toBe('The target pace depends on your rows before this one.')
        const test = outlineSession(def, def.sessions[0])
        expect(test.note).toBeNull()
        expect(test.items[0].title).toBe('Test')
    })
    it('names the shapes', () => {
        expect(shapeLabel('t240/r120')).toBe('4:00 pieces, 2:00 rest')
        expect(shapeLabel('single')).toBe('Steady rows')
    })
    it('says each licence', () => {
        const l = (kind: string) => licenceLine({ kind, note: 'n', attribution: null } as never)
        expect(['open', 'personal', 'reserved', 'unclear', 'unchecked'].map(l)).toEqual([
            'Open licence.', 'For personal use only.', 'All rights reserved: for personal use only.',
            'Licence unclear.', 'Licence not checked yet.',
        ])
    })
})

describe('run and walk text', () => {
    it('week 1 groups the repeated pairs and keeps the labels', () => {
        expect(describeRunWalk(WEEK_1_BLOCKS)).toEqual([
            'Warm-up walk 5:00', 'Run 1:00, walk 1:30: 7 times', 'Run 1:00', 'Cool-down walk 5:00', 'Total 28:30',
        ])
    })
    it('one long run is one line', () => {
        expect(describeRunWalk(RUN_3_BLOCKS)).toEqual(['Warm-up walk 5:00', 'Run 20:00', 'Cool-down walk 5:00', 'Total 30:00'])
    })
    it('groups a repeated set of four, and does not group a pair that happens once', () => {
        const set = [
            { kind: 'run' as const, seconds: 90 }, { kind: 'walk' as const, seconds: 90 },
            { kind: 'run' as const, seconds: 180 }, { kind: 'walk' as const, seconds: 180 },
        ]
        expect(describeRunWalk([...set, ...set])).toEqual(['Run 1:30, walk 1:30, run 3:00, walk 3:00: 2 times', 'Total 18:00'])
        expect(describeRunWalk(set.slice(0, 2))).toEqual(['Run 1:30', 'Walk 1:30', 'Total 3:00'])
    })
    it('does not say the kind twice when the label already does', () => {
        expect(describeRunWalk([{ kind: 'walk', seconds: 300, label: 'Warm-up walk' }])[0]).toBe('Warm-up walk 5:00')
    })
    it('describes a run/walk session, its prescription and its outline', () => {
        const session = runWalkProgram.sessions[0]
        expect(describeSession(runWalkProgram, session).blocks[0].lines).toEqual(describeRunWalk(WEEK_1_BLOCKS))
        const rx = prescribe(runWalkProgram, start(runWalkProgram, { bests: {}, rowed: [] }), { variant: 'full', loading: { step: 2.5, min: 20 } })
        expect(describePrescribed(rx.items[0])).toEqual({
            title: 'Run and walk',
            lines: describeRunWalk(WEEK_1_BLOCKS),
            why: 'Run and walk for the times shown. Your watch or a timer keeps the time.',
        })
        expect(outlineSession(runWalkProgram, session)).toEqual({
            items: [{ title: 'Run and walk', lines: describeRunWalk(WEEK_1_BLOCKS) }],
            note: null,
        })
    })
    it('a run has no rows note, and an easy run is not an easy row', () => {
        expect(outlineSession(runWalkProgram, runWalkProgram.optional[1]).note).toBeNull()
        expect(describePrescribed({ kind: 'easy', sport: 'run', minutes: 15, why: 'w' }).title).toBe('Easy run')
        expect(describePrescribed({ kind: 'easy', minutes: 15, why: 'w' }).title).toBe('Easy row')
        expect(describePrescribed({ kind: 'easy', sport: 'walk', minutes: 15, why: 'w' }).title).toBe('Easy walk')
    })
})

describe('runs read as runs (Higdon)', () => {
    const higdon = () => getProgram('higdon-intermediate-5k')!
    const loading = { step: 2.5, min: 20 }
    const rxFor = (key: string) => prescribe(higdon(), start(higdon(), { bests: {}, rowed: [] }), { sessionKey: key, variant: 'full', loading })
    const find = (pred: (s: { slots: { kind: string; pieces?: { meters?: number }[]; note?: string }[] }) => boolean) =>
        higdon().sessions.find((s) => pred(s as never))!
    const runPiece = (km: number, note = 'Easy.') =>
        ({ kind: 'pieces', sport: 'run', pieces: [{ meters: km, restSec: 0 }], targetPace: null, racePace: null, note, why: note }) as never

    it('shows the note once on a run piece', () => {
        const text = describePrescribed(runPiece(4800, 'Walk if you need to.'))
        const all = [...text.lines, text.why].filter((l) => l === 'Walk if you need to.')
        expect(all).toHaveLength(1)
    })
    it('shows the note once on every Higdon piece', () => {
        for (const session of [...higdon().sessions, ...higdon().optional]) {
            const rx = prescribe(higdon(), start(higdon(), { bests: {}, rowed: [] }), { sessionKey: session.key, variant: 'full', loading })
            for (const item of rx.items) {
                if (item.kind !== 'pieces' || !item.note) continue
                const text = describePrescribed(item)
                expect([...text.lines, text.why].filter((l) => l === item.note)).toHaveLength(1)
            }
        }
    })
    it('keeps a rower pace reason apart from the note', () => {
        const row = { kind: 'pieces', sport: 'row', pieces: [{ meters: 5000, restSec: 0 }], targetPace: null, note: 'Even.', why: 'First time: row at a pace.' } as never
        expect(describePrescribed(row)).toMatchObject({ lines: ['5,000 m', 'Even.'], why: 'First time: row at a pace.' })
    })
    it('shows run distances in km, rowers in metres', () => {
        const d = (m: number) => describePieces([{ meters: m, restSec: 0 }], 'run')
        expect([d(4800), d(8100), d(5000), d(11300), d(400), d(999)]).toEqual([['4.8 km'], ['8.1 km'], ['5 km'], ['11.3 km'], ['400 m'], ['999 m']])
        expect(describePieces([{ meters: 5000, restSec: 0 }])).toEqual(['5,000 m'])
        const reps = Array.from({ length: 5 }, (_, i) => ({ meters: 400, restSec: 0, ...(i < 4 ? { recoveryMeters: 400 } : {}) }))
        expect(describePieces(reps, 'run')).toEqual(['5 \u00d7 400 m, 400 m jog or walk to recover'])
        expect(describePrescribed(runPiece(4800)).lines[0]).toBe('4.8 km')
    })
    it('shows a run test in km and a rower test in metres', () => {
        const test = { kind: 'test', sport: 'run', meters: 5000, label: 'test', lastPace: null, note: '', why: 'w' }
        expect(describePrescribed(test as never).lines[0]).toBe('5 km')
        expect(describePrescribed({ ...test, sport: 'row', meters: 2000 } as never).lines[0]).toBe('2,000 m')
    })
    it('titles a single run piece Run, several Intervals, a rower piece Steady', () => {
        expect(describePrescribed(runPiece(4800)).title).toBe('Run')
        const many = { ...(runPiece(400) as object), pieces: [{ meters: 400, restSec: 0 }, { meters: 400, restSec: 0 }] } as never
        expect(describePrescribed(many).title).toBe('Intervals')
    })
    it('outlines and describes a Higdon session in km, once, as a Run', () => {
        const session = find((s) => s.slots.some((x) => x.kind === 'pieces' && x.pieces?.length === 1 && x.pieces[0].meters === 4800))
        const outline = outlineSession(higdon(), session as never)
        expect(outline.items[0].title).toBe('Run')
        expect(outline.items[0].lines[0]).toBe('4.8 km')
        expect(describeSession(higdon(), session as never).blocks[0].lines[0]).toBe('4.8 km')
        expect(rxFor(session.key as never).items[0]).toMatchObject({ kind: 'pieces' })
    })
})

const line = (text: string, estimate = false) => ({ text, estimate })

describe('commitment', () => {
    it('writes spans and minutes', () => {
        expect(spanText([5, 10])).toBe('5 to 10')
        expect(spanText([5, 5])).toBe('5')
        expect(spanText([0, 15])).toBe('up to 15')
        expect(spanText([2.5, 4])).toBe('2.5 to 4')
        expect(minutesText([1, 1])).toBe('1 minute')
        expect(minutesText([0, 15])).toBe('up to 15 minutes')
    })
    it('writes the commitment of every program, marking our estimates', () => {
        const withWarmUp = (s: string) => `${s} minutes a session, with warm-up and cool-down`
        expect(commitment(getProgram('madcow-5x5')!)).toEqual([
            line('3 days a week'), line(withWarmUp('55 to 80'), true), line('About 2.5 to 4 hours a week', true), line('No set end'),
        ])
        expect(commitment(getProgram('pete-plan')!)).toEqual([
            line('6 days a week'), line(withWarmUp('30 to 80'), true), line('About 4 to 7 hours a week', true), line('No set end'),
        ])
        expect(commitment(getProgram('pete-plan', 1)!)).toEqual([
            line('2 to 6 days a week', true), line(withWarmUp('30 to 80'), true), line('About 1.5 to 7.5 hours a week', true), line('No set end'),
        ])
        expect(commitment(getProgram('concept2-2k-12-week')!)).toEqual([
            line('3 to 4 days a week'), line(withWarmUp('17 to 65'), true), line('About 1 to 3.5 hours a week', true), line('Runs for 12 weeks'),
        ])
        expect(commitment(getProgram('nhs-couch-to-5k')!)).toEqual([
            line('3 days a week'), line(withWarmUp('25 to 40')), line('About 1 to 2 hours a week'), line('Runs for 9 weeks'),
        ])
        expect(commitment(getProgram('higdon-intermediate-5k')!)).toEqual([
            line('5 days a week'), line(withWarmUp('25 to 85'), true), line('About 2 to 5 hours a week', true), line('Runs for 8 weeks'),
        ])
    })
    it('marks the hours a week as our estimate when the days are, even if the times are the source\'s', () => {
        const madcow = getProgram('madcow-5x5')!
        const def = { ...madcow, estimated: ['days' as const] }
        const lines = commitment(def)
        expect(lines[0].estimate).toBe(true)
        expect(lines[1].estimate).toBe(false)
        expect(lines[2].estimate).toBe(true)
        expect(lines[3].estimate).toBe(false)
    })
    it('marks a length the source does not give, and says hour for one', () => {
        const madcow = getProgram('madcow-5x5')!
        const def = { ...madcow, weeks: 6, estimated: ['length' as const], time: { ...madcow.time, weekHours: [0.5, 1] as [number, number] } }
        expect(commitment(def)[2]).toEqual(line('About 0.5 to 1 hour a week'))
        expect(commitment(def)[3]).toEqual(line('Runs for 6 weeks', true))
    })
})

describe('warm-up and short on time', () => {
    it('writes the warm-up line of every program', () => {
        expect(warmUpLine(getProgram('madcow-5x5')!)).toEqual(line('Warm up for 5 to 10 minutes, and cool down for 5 to 10 minutes.', true))
        expect(warmUpLine(getProgram('pete-plan')!)).toEqual(line('Warm up for up to 15 minutes, and cool down for 5 minutes.', true))
        expect(warmUpLine(getProgram('concept2-2k-12-week')!)).toEqual(line('Warm up for 5 to 10 minutes, and cool down for 5 minutes.', true))
        expect(warmUpLine(getProgram('nhs-couch-to-5k')!)).toEqual(line('Warm up for 5 minutes, and cool down for 5 minutes.'))
        expect(warmUpLine(getProgram('higdon-intermediate-5k')!)).toEqual(line('Warm up for up to 25 minutes, and cool down for 5 to 10 minutes.', true))
    })
    it('labels whose advice each tip is', () => {
        expect(TIP_FROM).toEqual({ source: 'From the source', ours: 'Our advice', app: 'In the app' })
        expect(ESTIMATE_NOTE).toBe('(our estimate)')
        expect(FOLLOW_AS_WRITTEN).toBe('These programs work best followed as written.')
    })
    it('ends every short-on-time list with the app tip that a session waits', () => {
        for (const def of CATALOGUE) {
            const tips = shortOnTimeTips(def)
            expect(tips.slice(0, -1)).toEqual(def.shortOnTime)
            expect(tips.at(-1)).toEqual({ text: 'No time today? Your next planned session waits for your next training day. Nothing is marked missed.', from: 'app' })
        }
    })
})
