import { describe, expect, it } from 'vitest'
import { CATALOGUE, getProgram } from '../catalogue'
import { recommend, type Athlete } from '../coaches'
import { programSchema, type ProgramState, type SessionDef, type SessionResult } from '../format'
import type { Loading } from '../loading'
import { advance, nextSessionKey, prescribe, start } from '../runner'
import { addDays } from '../dates'
import { planSessions } from '../schedule'
import { programShortName } from '@/components/train/program-text'

const def = getProgram('higdon-intermediate-5k')!
const LOADING: Loading = { step: 2.5, min: 20 }

/** One word per session: km easy/fast/long, 400s, tempo minutes, test, race. */
const summary = (s: SessionDef): string => {
  const slot = s.slots[0]
  if (slot.kind === 'test') return slot.label
  if (slot.kind !== 'pieces') throw new Error('unexpected slot')
  const first = slot.pieces[0]
  if (first.seconds !== undefined) return `${first.seconds / 60}min`
  if (first.meters === 400) return `${slot.pieces.length}x400`
  const km = (first.meters as number) / 1000
  return `${km}${s.key.endsWith('-long') ? 'long' : s.hard ? 'fast' : 'easy'}`
}

const TABLE: string[][] = [
  ['4.8easy', '5x400', '4.8easy', '4.8easy', '8.1long'],
  ['4.8easy', '30min', '4.8easy', '4.8fast', '8.1long'],
  ['4.8easy', '6x400', '4.8easy', '6.4easy', '9.7long'],
  ['4.8easy', '35min', '4.8easy', 'test'],
  ['4.8easy', '7x400', '4.8easy', '6.4fast', '9.7long'],
  ['4.8easy', '40min', '4.8easy', '8.1easy', '11.3long'],
  ['4.8easy', '8x400', '4.8easy', '8.1fast', '11.3long'],
  ['4.8easy', '30min', '3.2easy', 'race'],
]

const runThrough = (target?: number) => {
  let st: ProgramState = start(def, { bests: {}, rowed: [], targetFiveK: target ?? null })
  const seen: Record<string, ReturnType<typeof prescribe>> = {}
  let last: string[] = []
  for (let i = 0; i < 38; i++) {
    const key = nextSessionKey(def, st)
    expect(key).toBe(def.sessions[i].key)
    const rx = prescribe(def, st, { variant: 'full', loading: LOADING })
    seen[key] = rx
    const isTest = rx.items[0].kind === 'test'
    const result: SessionResult = isTest
      ? { kind: 'cardio', finished: true, avgPace: null, seconds: 1650, meters: 5000 }
      : { kind: 'cardio', finished: true, avgPace: null, seconds: null, meters: null }
    const out = advance(def, st, rx, result, '2026-12-19')
    st = out.state
    last = out.reasons
  }
  return { st, last, seen }
}

describe('Hal Higdon Intermediate 5K', () => {
  it('parses and is set up as an eight-week run program that asks for a target', () => {
    expect(() => programSchema.parse(def)).not.toThrow()
    expect(def).toMatchObject({
      key: 'higdon-intermediate-5k', version: 1, name: 'Hal Higdon Intermediate 5K', domain: 'run', author: 'Hal Higdon',
      level: 'intermediate', goals: ['fitness', 'endurance'], coreDaysPerWeek: 5, maxDaysPerWeek: 5,
      kit: [], weeks: 8, startRows: false, askTargetFiveK: true,
      timeOff: { kind: 'none' }, optional: [], lifts: {}, dropOffer: null,
    })
    expect(def.licence).toEqual({
      kind: 'reserved',
      note: '© Hal Higdon, LLC. All rights reserved. For personal use; ask Hal Higdon, LLC before any public release.',
      attribution: null,
    })
    expect(programShortName('higdon-intermediate-5k')).toBe('HH')
  })

  it('writes out 38 sessions that match the table, four in weeks 4 and 8', () => {
    expect(def.sessions).toHaveLength(38)
    for (let n = 1; n <= 8; n++) {
      expect(def.sessions.filter((s) => s.week === n).map(summary)).toEqual(TABLE[n - 1])
    }
    expect(def.sessions.filter((s) => s.week === 4)).toHaveLength(4)
    expect(def.sessions.filter((s) => s.week === 8)).toHaveLength(4)
  })

  it('keys, names and hardness', () => {
    const by = (k: string) => def.sessions.find((s) => s.key === k)!
    expect(def.sessions.slice(0, 5).map((s) => [s.key, s.name, s.hard])).toEqual([
      ['w1-easy-a', 'Week 1: 4.8 km easy', false],
      ['w1-speed', 'Week 1: 5 x 400 m', true],
      ['w1-easy-b', 'Week 1: 4.8 km easy', false],
      ['w1-sat', 'Week 1: 4.8 km easy', false],
      ['w1-long', 'Week 1: 8.1 km long run', false],
    ])
    expect(by('w2-speed')).toMatchObject({ name: 'Week 2: 30 min tempo', hard: true })
    expect(by('w2-sat')).toMatchObject({ name: 'Week 2: 4.8 km fast', hard: true })
    expect(by('w3-sat').name).toBe('Week 3: 6.4 km easy')
    expect(by('w8-easy-b').name).toBe('Week 8: 3.2 km easy')
    expect(by('w6-long').name).toBe('Week 6: 11.3 km long run')
    expect(by('w4-test')).toMatchObject({ name: 'Week 4: 5K test', hard: true, restDaysBefore: 2 })
    expect(by('w8-race')).toMatchObject({ name: 'Week 8: 5K race', hard: true, restDaysBefore: 2 })
    expect(by('w4-test').slots[0]).toEqual({ kind: 'test', meters: 5000, label: 'test', note: 'Run it as a race.' })
    expect(by('w8-race').slots[0]).toEqual({ kind: 'test', meters: 5000, label: 'race', note: 'Run it as a race.' })
    expect(def.sessions.filter((s) => s.restDaysBefore !== undefined)).toHaveLength(2)
  })

  it('has the source notes, and 400s with 400 m recoveries and race pace', () => {
    const slot = (k: string) => def.sessions.find((s) => s.key === k)!.slots[0]
    expect(slot('w1-easy-a')).toMatchObject({ note: 'At an easy pace: you should be able to talk with a training partner. Walk if you need to.' })
    expect(slot('w1-long')).toMatchObject({ note: 'At a comfortable pace, not worrying about speed or distance.' })
    expect(slot('w2-sat')).toMatchObject({ note: 'Somewhat faster than on an easy day.' })
    expect(slot('w2-speed')).toMatchObject({
      note: 'A continuous run: start easy and build in the middle to near 10K race pace. Go by feel, not your watch.',
      pieces: [{ seconds: 1800, restSec: 0 }],
    })
    expect((slot('w2-speed') as { showRacePace?: true }).showRacePace).toBeUndefined()
    const reps = slot('w3-speed')
    expect(reps).toMatchObject({
      kind: 'pieces',
      showRacePace: true,
      note: 'Warm up: jog 1.6 to 3.2 km, stretch, and run a few 100 m sprints. Run each 400 m hard, faster than your race pace for the 5K, then jog or walk 400 m to recover.',
    })
    if (reps.kind !== 'pieces') throw new Error('unexpected slot')
    expect(reps.pieces).toHaveLength(6)
    expect(reps.pieces.slice(0, 5).every((p) => p.meters === 400 && p.restSec === 0 && p.recoveryMeters === 400)).toBe(true)
    expect(reps.pieces[5]).toEqual({ meters: 400, restSec: 0 })
  })

  it('has its rules and the rules we added', () => {
    expect(def.rules).toHaveLength(7)
    expect(def.rules[0]).toBe('When the schedule says run, run at an easy pace: you should be able to talk.')
    expect(def.gaps).toHaveLength(6)
    expect(def.gaps[2]).toBe('A run you stop early still counts and the plan moves on. A test or race you stop stays next, and an unfinished race does not end the program.')
  })

  it('runs from the first run to the finish', () => {
    const { st, last } = runThrough()
    expect(st.finished).toBe(true)
    expect(last[last.length - 1]).toBe('That was the last session of Hal Higdon Intermediate 5K. Program finished.')
  })

  it('with a 28:00 target the 400s show race pace 5:36, the tempo run does not', () => {
    const { seen } = runThrough(1680)
    const item = (k: string) => seen[k].items[0]
    expect(item('w1-speed')).toMatchObject({ kind: 'pieces', sport: 'run', racePace: 336 })
    expect(item('w2-speed')).toMatchObject({ kind: 'pieces', racePace: null })
    expect(item('w1-easy-a')).toMatchObject({ racePace: null })
  })

  it('without a target nothing shows a race pace', () => {
    const { seen } = runThrough()
    expect(seen['w1-speed'].items[0]).toMatchObject({ racePace: null })
  })

  it('an unfinished race stays next and does not end the program', () => {
    let st: ProgramState = { ...start(def, { bests: {}, rowed: [] }), cursor: 37 }
    const rx = prescribe(def, st, { variant: 'full', loading: LOADING })
    const out = advance(def, st, rx, { kind: 'cardio', finished: false, avgPace: null, seconds: null, meters: null }, '2026-12-19')
    st = out.state
    expect(st.finished).toBeFalsy()
    expect(nextSessionKey(def, st)).toBe('w8-race')
  })

  it('Tue, Wed, Thu, Sat, Sun: the week 4 test waits for Sunday after Thursday\'s run', () => {
    const test = def.sessions.findIndex((s) => s.key === 'w4-test')
    const plan = planSessions({
      def, state: { cursor: test, lastSessionOn: '2026-12-17' }, days: [2, 3, 4, 6, 7], moves: [],
      finishedOn: ['2026-12-17'], today: '2026-12-19', until: '2026-12-27',
    })
    expect(plan.slice(0, 2).map((s) => `${s.date} ${s.sessionKey}`)).toEqual(['2026-12-20 w4-test', '2026-12-22 w5-easy-a'])
  })

  it('never offers a move at the edge of the plan that would push the next session', () => {
    // The production window is 56 days; the session after w8-easy-b (the race) falls just outside it.
    const args = { def, state: { cursor: 0 }, days: [1, 3, 5, 6, 7], moves: [], finishedOn: [], today: '2026-12-22' }
    const plan = planSessions({ ...args, until: '2027-02-16' })
    const edge = plan.find((s) => s.sessionKey === 'w8-easy-b')!
    expect(edge.date).toBe('2027-02-14')
    const full = planSessions({ ...args, until: '2027-06-01' })
    const race = full.find((s) => s.sessionKey === 'w8-race')!
    for (let d = addDays(edge.date, 1); d <= edge.latest; d = addDays(d, 1)) {
      const after = planSessions({ ...args, moves: [{ from: edge.from, to: d }], until: '2027-06-01' })
      expect(after.find((s) => s.sessionKey === 'w8-race')?.date).toBe(race.date)
    }
    // The cut is unchanged: nothing past the window is shown.
    expect(plan.every((s) => s.date <= '2027-02-16')).toBe(true)
  })

  it('is recommended to an intermediate runner', () => {
    const athlete: Athlete = {
      levels: { strength: 'intermediate', rower: 'intermediate', run: 'intermediate' },
      goals: ['fitness'],
      daysPerWeek: 5,
      sessionMinutes: 45,
      kit: [],
      history: [],
    }
    const rec = recommend('run', athlete, CATALOGUE).find((r) => r.programKey === 'higdon-intermediate-5k')
    expect(rec?.verdict).toBe('recommended')
  })
})
