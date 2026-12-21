import { describe, it, expect } from 'vitest'
import { start, nextSessionKey, prescribe, advance, currentWeek, optionalNow, usesCardioSlots, repeatWeek } from '../runner'
import { programSchema } from '../format'
import type { ProgramDefinition } from '../format'
import { shapeKey } from '../runner-cardio'
import { paceReason } from '../runner-rower'
import { clock } from '../numbers'
import type { Loading } from '../loading'
import type { ProgramState, SessionResult } from '../format'
import { timedRowerProgram as def } from './fixtures/timed-rower-program'
import { runWalkProgram, WEEK_1_BLOCKS } from './fixtures/run-walk-program'
import { raceRestProgram } from './fixtures/race-rest-program'

const LOADING: Loading = { step: 2.5, min: 20 }
const fresh = (): ProgramState => start(def, { bests: {}, rowed: [] })
const rx = (st: ProgramState, sessionKey?: string, variant: 'full' | 'short' = 'full') =>
  prescribe(def, st, { sessionKey, variant, loading: LOADING })
const item = (st: ProgramState, key: string) => rx(st, key).items[0]
const rowed = (avgPace: number, seconds = 960, meters = 2000): SessionResult => ({
  kind: 'cardio',
  finished: true,
  avgPace,
  seconds,
  meters,
})
const testDone: SessionResult = rowed(112.5, 450, 2000)
const notDone: SessionResult = { kind: 'cardio', finished: false, avgPace: null, seconds: null, meters: null }
const run = (st: ProgramState, key: string, result: SessionResult, variant: 'full' | 'short' = 'full') =>
  advance(def, st, rx(st, key, variant), result, '2026-12-19')

describe('cardio runner', () => {
  it('starts with no rows and an empty pace memory', () => {
    expect(fresh()).toEqual({ cursor: 0, lifts: {}, paces: {}, rowed: [], lastSessionOn: null, shapes: {} })
  })

  it('a finished test records its time and moves on', () => {
    const out = run(fresh(), 'w1-test', testDone)
    expect(out.state.lastTest).toEqual({ meters: 2000, seconds: 450 })
    expect(out.state.cursor).toBe(1)
    expect(out.reasons).toEqual(['2,000 m test: 7:30.0, 1:52.5 per 500 m.'])
  })

  it('first intervals aim at the latest test pace', () => {
    const st = run(fresh(), 'w1-test', testDone).state
    const i = item(st, 'w1-a')
    expect(i).toMatchObject({
      kind: 'pieces',
      sport: 'row',
      targetPace: 112.5,
      why: 'First time at this workout: your 2,000 m test pace, 1:52.5.',
    })
  })

  it('intervals with no test and no memory have no target', () => {
    expect(item(fresh(), 'w1-a')).toMatchObject({
      targetPace: null,
      why: 'First time: row at a pace you can hold to the end. Your average sets the target for next time.',
    })
  })

  it('finished intervals are remembered by shape, not by session', () => {
    const st = run(fresh(), 'w1-a', rowed(110)).state
    expect(st.shapes?.['t240/r120']).toEqual({ pace: 110, reps: 4 })
    expect(item(st, 'w2-a')).toMatchObject({
      targetPace: 110,
      why: 'More pieces than last time: hold your average, 1:50.0.',
    })
  })

  it('the same shape and reps asks to beat it', () => {
    const st = run(fresh(), 'w1-a', rowed(110)).state
    const again = run(st, 'w1-a', rowed(109)).state
    expect(item(st, 'w1-a')).toMatchObject({
      targetPace: 110,
      why: 'Same workout as last time: aim to beat your average, 1:50.0.',
    })
    expect(again.shapes?.['t240/r120']).toEqual({ pace: 109, reps: 4 })
  })

  it('fewer pieces aim at the last average', () => {
    const st = run(fresh(), 'w2-a', rowed(111)).state
    expect(item(st, 'w1-a')).toMatchObject({
      targetPace: 111,
      why: 'Aim at your average from last time, 1:51.0.',
    })
  })

  it('stopped early moves on and keeps the target', () => {
    const st = run(fresh(), 'w1-a', rowed(110)).state
    const out = run(st, 'w1-a', notDone)
    expect(out.state.cursor).toBe(st.cursor + 1)
    expect(out.state.shapes).toEqual(st.shapes)
    expect(out.reasons).toEqual(['Done. You stopped early, so your target stays at 1:50.0.'])
    expect(run(fresh(), 'w1-a', notDone).reasons).toEqual(['Done. You stopped early.'])
  })

  it('a stopped test stays next and records nothing', () => {
    const out = run(fresh(), 'w1-test', notDone)
    expect(out.state.cursor).toBe(0)
    expect(out.state.lastTest).toBeUndefined()
    expect(out.reasons).toEqual(['Not finished, so this session is still next.'])
  })

  it('stopped early on the last session finishes the program', () => {
    const last = { ...def, sessions: [def.sessions[0], def.sessions[1]] }
    const st = { ...start(last, { bests: {}, rowed: [] }), cursor: 1 }
    const out = advance(last, st, prescribe(last, st, { variant: 'full', loading: LOADING }), notDone, '2026-12-19')
    expect(out.state.cursor).toBe(2)
    expect(out.state.finished).toBe(true)
    expect(out.reasons).toEqual(['Done. You stopped early.', `That was the last session of ${def.name}. Program finished.`])
  })

  it('a stopped optional session says it does not move the program', () => {
    const st = run(fresh(), 'w1-steady', rowed(125, 1000, 5000)).state
    const out = run(st, 'w1-steady', notDone)
    expect(out.state.cursor).toBe(0)
    expect(out.reasons).toEqual(['Done. You stopped early, so your target stays at 2:05.0. It does not move your program.'])
    expect(run(fresh(), 'w1-steady', notDone).reasons).toEqual(['Done. You stopped early. It does not move your program.'])
  })

  it('an optional steady row writes the single memory and never moves the queue', () => {
    const st = run(fresh(), 'w1-steady', rowed(125, 1000, 5000)).state
    expect(st.cursor).toBe(0)
    expect(st.shapes?.single).toEqual({ pace: 125, reps: 1 })
    const out = run(fresh(), 'w1-steady', rowed(125, 1000, 5000))
    expect(out.reasons).toEqual(['Average 2:05.0. That is your target next time. It does not move your program.'])
  })

  it('every single piece shares one memory', () => {
    const st = run(fresh(), 'w1-steady', rowed(125, 1000, 5000)).state
    expect(item(st, 'w2-steady')).toMatchObject({
      targetPace: 125,
      why: 'Aim at your average from your last steady row, 2:05.0.',
    })
  })

  it('a first steady row has no target, even after a test', () => {
    const st = run(fresh(), 'w1-test', testDone).state
    expect(item(st, 'w1-steady')).toMatchObject({ targetPace: null })
  })

  it('a test slot shows the last time, or says what the time is for', () => {
    expect(item(fresh(), 'w1-test')).toMatchObject({
      kind: 'test',
      lastPace: null,
      why: 'Your time sets the pace for the interval sessions that follow.',
    })
    const st = run(fresh(), 'w1-test', testDone).state
    expect(item(st, 'w2-test')).toMatchObject({
      lastPace: 112.5,
      why: 'Last time: 7:30.0, 1:52.5 per 500 m.',
    })
  })

  it('the last core session finishes the plan', () => {
    const st = { ...fresh(), cursor: 3 }
    const out = run(st, 'w2-test', testDone)
    expect(out.state.cursor).toBe(4)
    expect(out.state.finished).toBe(true)
    expect(out.reasons[out.reasons.length - 1]).toBe('That was the last session of Timed Rower. Program finished.')
  })

  it('an unfinished last session does not finish the plan', () => {
    const out = run({ ...fresh(), cursor: 3 }, 'w2-test', notDone)
    expect(out.state.cursor).toBe(3)
    expect(out.state.finished).toBeUndefined()
  })

  it('a rough day keeps the session next and sets nothing', () => {
    const p = rx(fresh(), undefined, 'short')
    expect(p.items).toEqual([{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }])
    expect(p.hard).toBe(false)
    const out = advance(def, fresh(), p, { kind: 'untimed' }, '2026-12-19')
    expect(out.state.cursor).toBe(0)
    expect(out.state.shapes).toEqual({})
    expect(out.state.lastSessionOn).toBe('2026-12-19')
    expect(out.reasons).toEqual(['Easy row done. Your planned session is still next.'])
  })

  it('a prescription carries its week, and the queue never wraps', () => {
    expect(rx(fresh()).week).toBe(1)
    expect(rx(fresh(), 'w2-a').week).toBe(2)
    expect(nextSessionKey(def, { ...fresh(), cursor: 4 })).toBe('w2-test')
  })

  it('optional sessions follow the week of the last finished core session', () => {
    for (const cursor of [0, 1, 2]) {
      expect(optionalNow(def, { ...fresh(), cursor }).map((s) => s.key)).toEqual(['w1-steady'])
    }
    expect(optionalNow(def, { ...fresh(), cursor: 3 }).map((s) => s.key)).toEqual(['w2-steady'])
    expect(optionalNow(def, { ...fresh(), cursor: 4, finished: true })).toEqual([])
    expect(currentWeek(def, fresh())).toBe(1)
    expect(currentWeek(def, { ...fresh(), cursor: 3 })).toBe(2)
  })
})

describe('shapeKey', () => {
  it('names the shape from the first piece', () => {
    expect(shapeKey([{ seconds: 240, restSec: 120 }, { seconds: 240, restSec: 0 }])).toBe('t240/r120')
    expect(shapeKey([{ meters: 500, restSec: 120 }, { meters: 500, restSec: 0 }])).toBe('m500/r120')
    expect(shapeKey([{ meters: 5000, restSec: 0 }])).toBe('single')
  })
})

describe('wording helpers', () => {
  it('clock', () => {
    expect(clock(336)).toBe('5:36')
    expect(clock(1665)).toBe('27:45')
    expect(clock(3750)).toBe('1:02:30')
  })
  it('paceReason', () => {
    expect(paceReason(110, null)).toBe('Average 1:50.0. That is your target next time.')
    expect(paceReason(109, 110)).toBe('Average 1:49.0, faster than your 1:50.0 target. That is your new target.')
    expect(paceReason(110, 110)).toBe('Average 1:50.0, right on target. Same target next time.')
    expect(paceReason(111, 110)).toBe('Average 1:51.0, slower than your 1:50.0 target. Next time you aim for 1:51.0.')
  })
})

describe('run and walk programs', () => {
  const rdef = runWalkProgram
  const rfresh = (): ProgramState => start(rdef, { bests: {}, rowed: [] })
  const rrx = (st: ProgramState, sessionKey?: string, variant: 'full' | 'short' = 'full') =>
    prescribe(rdef, st, { sessionKey, variant, loading: LOADING })
  const rrun = (st: ProgramState, key: string, result: SessionResult, variant: 'full' | 'short' = 'full') =>
    advance(rdef, st, rrx(st, key, variant), result, '2026-12-19')
  const ran = (seconds = 1710, meters: number | null = null): SessionResult => ({
    kind: 'cardio',
    finished: true,
    avgPace: null,
    seconds,
    meters,
  })

  it('a run program uses cardio slots and starts empty', () => {
    expect(usesCardioSlots(rdef)).toBe(true)
    expect(rfresh()).toEqual({ cursor: 0, lifts: {}, paces: {}, rowed: [], lastSessionOn: null, shapes: {} })
  })

  it('prescribes the blocks, the total and no pace', () => {
    expect(rrx(rfresh()).items).toEqual([
      {
        kind: 'run-walk',
        sport: 'run',
        blocks: WEEK_1_BLOCKS,
        totalSec: 1710,
        targetPace: null,
        why: 'Run and walk for the times shown. Your watch or a timer keeps the time.',
      },
    ])
  })

  it('a finished run/walk moves on', () => {
    const out = rrun(rfresh(), 'w1-a', ran())
    expect(out.state.cursor).toBe(1)
    expect(out.state.lastSessionOn).toBe('2026-12-19')
    expect(out.reasons).toEqual(['Done. That moves you on to the next session.'])
  })

  it('a stopped run/walk moves on', () => {
    const out = rrun(rfresh(), 'w1-a', notDone)
    expect(out.state.cursor).toBe(1)
    expect(out.reasons).toEqual(['Done. You stopped early.'])
  })

  it('single and multi-piece runs carry no target, finished or not', () => {
    expect(rrx(rfresh(), 'w1-easy').items[0]).toMatchObject({ kind: 'pieces', sport: 'run', targetPace: null })
    expect(rrx(rfresh(), 'w1-reps').items[0]).toMatchObject({ kind: 'pieces', sport: 'run', targetPace: null })
    const core = structuredClone(rdef)
    core.sessions[0].slots = [{ kind: 'pieces', pieces: [{ meters: 3000, restSec: 0 }], note: '' }]
    const st = start(core, { bests: {}, rowed: [] })
    const out = advance(core, st, prescribe(core, st, { variant: 'full', loading: LOADING }), ran(900, 3000), '2026-12-19')
    expect(out.state.cursor).toBe(1)
    expect(out.state.shapes).toEqual({})
    expect(out.reasons).toEqual(['Done. That moves you on to the next session.'])
  })

  it('a finished 5K test records the time and moves on', () => {
    const st = { ...rfresh(), cursor: 3 }
    const out = rrun(st, 'w3-test', ran(1500, 5000))
    expect(out.state.lastTest).toEqual({ meters: 5000, seconds: 1500 })
    expect(out.reasons[0]).toBe('5K test: 25:00.')
  })

  it('a race says race', () => {
    const race = structuredClone(rdef)
    race.sessions[3].slots = [{ kind: 'test', meters: 5000, label: 'race', note: '' }]
    const st = { ...start(race, { bests: {}, rowed: [] }), cursor: 3 }
    const out = advance(race, st, prescribe(race, st, { sessionKey: 'w3-test', variant: 'full', loading: LOADING }), ran(1500, 5000), '2026-12-19')
    expect(out.reasons[0]).toBe('5K race: 25:00.')
  })

  it('a run test with no earlier time says the time is kept', () => {
    const st = { ...rfresh(), cursor: 3 }
    expect(rrx(st, 'w3-test').items[0].why).toBe(
      'Run at a pace you can hold to the end. Your time is kept to compare next time.'
    )
  })

  it('a test asks for the last time shown per km', () => {
    const st = { ...rfresh(), cursor: 3, lastTest: { meters: 5000, seconds: 1500 } }
    expect(rrx(st, 'w3-test').items[0]).toMatchObject({ kind: 'test', sport: 'run', lastPace: 300 })
    expect(rrx(st, 'w3-test').items[0].why).toBe('Last time: 25:00, 5:00 per km.')
  })

  it('an optional run says it does not move the program, and nothing else', () => {
    const out = rrun(rfresh(), 'w1-extra', ran())
    expect(out.state.cursor).toBe(0)
    expect(out.reasons).toEqual(['Done. It does not move your program.'])
    expect(rrun(rfresh(), 'w1-easy', ran(900, 3000)).reasons).toHaveLength(1)
  })

  it('the last session ends the plan', () => {
    const st = { ...rfresh(), cursor: 2 }
    const out = rrun(st, 'w3-a', ran(1800))
    // w3-a is not the last core session; the test is
    expect(out.state.finished).toBeUndefined()
    const last = rrun({ ...rfresh(), cursor: 3 }, 'w3-test', ran(1500, 5000))
    expect(last.state.cursor).toBe(4)
    expect(last.state.finished).toBe(true)
    expect(last.reasons).toEqual(['5K test: 25:00.', 'That was the last session of Run Walk Fixture. Program finished.'])
  })

  it('the short version of a run/walk session is a brisk walk, not a run, and moves nothing', () => {
    const short = rrx(rfresh(), 'w1-a', 'short')
    expect(short.items).toEqual([
      { kind: 'easy', sport: 'walk', minutes: 15, why: 'Short version: 15 minutes of brisk walking.' },
    ])
    const out = rrun(rfresh(), 'w1-a', ran(900), 'short')
    expect(out.state.cursor).toBe(0)
    expect(out.reasons).toEqual(['Easy walk done. Your planned session is still next.'])
  })

  it('a continuous run session keeps its easy-run short version', () => {
    expect(rrx(rfresh(), 'w3-test', 'short').items).toEqual([
      { kind: 'easy', sport: 'run', minutes: 15, why: 'Short version: 15 easy minutes.' },
    ])
    expect(rrun(rfresh(), 'w3-test', ran(900), 'short').reasons).toEqual(['Easy run done. Your planned session is still next.'])
  })

  it('a rower still has a short version without a sport', () => {
    expect(rx(fresh(), 'w1-a', 'short').items).toEqual([{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }])
  })
})

describe('repeat this week', () => {
  const sessions = [1, 2].flatMap((week) =>
    [1, 2, 3].map((n) => ({ ...runWalkProgram.sessions[0], key: `w${week}-r${n}`, name: `Week ${week} run ${n}`, week })),
  )
  const base: ProgramDefinition = { ...runWalkProgram, weeks: 2, sessions, optional: [], extraByWeek: undefined }
  const rep: ProgramDefinition = { ...base, repeatWeek: true }
  const at = (cursor: number): ProgramState => ({
    ...start(rep, { bests: {}, rowed: [] }),
    cursor,
    lastSessionOn: '2026-12-18',
    shapes: { 'x/y': { pace: 300, reps: 2 } },
  })

  it('goes back to the first run of the week just worked on', () => {
    expect(repeatWeek(rep, at(4)).cursor).toBe(3)
    expect(repeatWeek(rep, at(5)).cursor).toBe(3)
  })
  it('a finished week goes back to its own first run', () => {
    expect(repeatWeek(rep, at(3)).cursor).toBe(0)
    expect(repeatWeek(rep, at(6)).cursor).toBe(3)
  })
  it('changes nothing but the cursor', () => {
    const before = at(4)
    const after = repeatWeek(rep, before)
    expect(after).toEqual({ ...before, cursor: 3 })
    expect(after.lastSessionOn).toBe('2026-12-18')
    expect(after.shapes).toEqual(before.shapes)
  })
  it('has nothing to repeat at the start', () => {
    expect(() => repeatWeek(rep, at(0))).toThrow('nothing to repeat')
  })
  it('throws when the plan is finished', () => {
    expect(() => repeatWeek(rep, { ...at(6), finished: true })).toThrow('nothing to repeat')
  })
  it('throws for a program without the flag', () => {
    expect(() => repeatWeek(base, at(4))).toThrow('this program has no week to repeat')
  })
  it('the flag needs weeks', () => {
    const bad = { ...rep, weeks: undefined, sessions: sessions.map((s) => ({ ...s, week: undefined })) }
    expect(programSchema.safeParse(bad).success).toBe(false)
    expect(programSchema.safeParse(rep).success).toBe(true)
  })
})

describe('recovery by distance and race pace', () => {
  const LOAD: Loading = { step: 2.5, min: 20 }
  const rest = raceRestProgram
  const repsPieces = () => {
    const slot = rest.sessions[0].slots[0]
    if (slot.kind !== 'pieces') throw new Error('fixture')
    return slot.pieces
  }
  const first = (st: ProgramState) => prescribe(rest, st, { sessionKey: 'reps', variant: 'full', loading: LOAD }).items[0]

  it('the shape key names the recovery distance', () => {
    expect(shapeKey(repsPieces())).toBe('m400/rm400')
    expect(shapeKey([{ meters: 400, restSec: 60 }, { meters: 400, restSec: 0 }])).toBe('m400/r60')
  })
  it('race pace is the target 5K over five, in seconds per km', () => {
    const st = start(rest, { bests: {}, rowed: [], targetFiveK: 1680 })
    expect(st.targetFiveK).toBe(1680)
    expect(first(st)).toMatchObject({ kind: 'pieces', sport: 'run', racePace: 336, targetPace: null })
  })
  it('without a target there is no race pace, and the state holds none', () => {
    const st = start(rest, { bests: {}, rowed: [] })
    expect('targetFiveK' in st).toBe(false)
    expect(first(st)).toMatchObject({ racePace: null, targetPace: null })
    expect(first(start(rest, { bests: {}, rowed: [], targetFiveK: null }))).toMatchObject({ racePace: null })
  })
  it('a slot without showRacePace shows none even with a target', () => {
    const st = start(rest, { bests: {}, rowed: [], targetFiveK: 1680 })
    const easy = prescribe(rest, st, { sessionKey: 'easy', variant: 'full', loading: LOAD }).items[0]
    expect(easy).toMatchObject({ racePace: null })
  })
  it('race pace changes nothing when the session is done', () => {
    const st = start(rest, { bests: {}, rowed: [], targetFiveK: 1680 })
    const rx0 = prescribe(rest, st, { sessionKey: 'reps', variant: 'full', loading: LOAD })
    const out = advance(rest, st, rx0, rowed(100), '2026-12-19')
    expect(out.state.targetFiveK).toBe(1680)
    expect(out.state.shapes).toEqual({})
    expect(out.state.cursor).toBe(1)
  })
})
