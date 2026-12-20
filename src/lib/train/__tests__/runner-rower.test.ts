import { describe, it, expect } from 'vitest'
import { getProgram } from '../catalogue'
import { start, nextSessionKey, prescribe, advance } from '../runner'
import { firstPace, formatPace } from '../runner-rower'
import { applyTimeOff } from '../time-off'
import type { Loading } from '../loading'
import { programSchema, programStateSchema, type ProgramState, type RowedPiece, type SessionResult } from '../format'

const pete = () => getProgram('pete-plan', 1)!
const pete2 = () => getProgram('pete-plan', 2)!
const LOADING: Loading = { step: 2.5, min: 20 }
const tenK: RowedPiece = { meters: 10000, seconds: 2476.9 }
const fiveK: RowedPiece = { meters: 5000, seconds: 1190 }
const ROWED = [fiveK, tenK]

const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === 'object') {
    Object.values(o).forEach(deepFreeze)
    Object.freeze(o)
  }
  return o
}

const fresh = (): ProgramState => start(pete(), { bests: {}, rowed: ROWED })
const withPaces = (paces: Record<string, number>, cursor = 0): ProgramState => ({
  ...fresh(),
  cursor,
  paces,
})
const rx = (st: ProgramState, sessionKey?: string, variant: 'full' | 'short' = 'full') =>
  prescribe(pete(), st, { sessionKey, variant, loading: LOADING })
const done = (avgPace: number | null, finished = true): SessionResult => ({
  kind: 'intervals',
  avgPace,
  finished,
})

describe('firstPace', () => {
  it('uses the shortest piece at least as long as the session', () => {
    expect(firstPace([fiveK, tenK], 4000)).toBe(119)
  })
  it('rounds to 0.1 s per 500 m (2476.9 s over 10 km is 123.845)', () => {
    expect(firstPace([fiveK, tenK], 7500)).toBe(123.8)
  })
  it('falls back to the longest piece when none is long enough', () => {
    expect(firstPace([fiveK], 7500)).toBe(119)
  })
  it('does not depend on the order the pieces were entered', () => {
    expect(firstPace([tenK, fiveK], 4000)).toBe(119)
  })
  it('accepts a piece exactly as long as the session', () => {
    expect(firstPace([fiveK, tenK], 5000)).toBe(119)
  })
})

describe('formatPace', () => {
  it('formats m:ss.t', () => {
    expect(formatPace(117.3)).toBe('1:57.3')
    expect(formatPace(125)).toBe('2:05.0')
  })
  it('rounds before splitting, so no 60.0 seconds', () => {
    expect(formatPace(119.96)).toBe('2:00.0')
  })
})

describe('rower runner: start and queue', () => {
  it('starts at the first session with no lifts and no paces', () => {
    const st = fresh()
    expect(st).toEqual({ cursor: 0, lifts: {}, paces: {}, rowed: ROWED, lastSessionOn: null })
    expect(nextSessionKey(pete(), st)).toBe('w1-speed')
  })
  it('throws when no rowed distances are given', () => {
    expect(() => start(pete(), { bests: {}, rowed: [] })).toThrow()
  })
})

describe('rower runner: prescribe intervals', () => {
  it('first w1-speed: eight 500s at the pace from the 5 km', () => {
    const p = rx(fresh())
    expect(p.sessionKey).toBe('w1-speed')
    expect(p.hard).toBe(true)
    expect(p.optional).toBe(false)
    expect(p.variant).toBe('full')
    expect(p.items).toHaveLength(1)
    const item = p.items[0]
    if (item.kind !== 'intervals') throw new Error('expected intervals')
    expect(item.reps).toHaveLength(8)
    expect(item.reps.every((r) => r.meters === 500)).toBe(true)
    expect(item.reps.map((r) => r.restSec)).toEqual([210, 210, 210, 210, 210, 210, 210, 0])
    expect(item.targetPace).toBe(119)
    expect(item.why).toBe('First time: a pace you know you can hold, from your 5,000 m.')
  })
  it('names the 10 km when the session is longer than the 5 km', () => {
    const item = rx(fresh(), 'w1-endurance').items[0]
    if (item.kind !== 'intervals') throw new Error('expected intervals')
    expect(item.targetPace).toBe(123.8)
    expect(item.why).toBe('First time: a pace you know you can hold, from your 10,000 m.')
  })
  it('repeat: targets the stored average and says so', () => {
    const item = rx(withPaces({ 'w1-speed': 118.2 })).items[0]
    if (item.kind !== 'intervals') throw new Error('expected intervals')
    expect(item.targetPace).toBe(118.2)
    expect(item.why).toBe('Hold your last average, 1:58.2, then row the last one as fast as you can.')
  })
  it('first time means no stored pace for that session key, not for any key', () => {
    const item = rx(withPaces({ 'w1-speed': 118.2 }), 'w2-speed').items[0]
    if (item.kind !== 'intervals') throw new Error('expected intervals')
    expect(item.why.startsWith('First time')).toBe(true)
  })
  it('the pyramid rests 1:30 per 250 m rowed, none after the last', () => {
    const item = rx(fresh(), 'w2-speed').items[0]
    if (item.kind !== 'intervals') throw new Error('expected intervals')
    expect(item.reps.map((r) => r.restSec)).toEqual([90, 180, 270, 360, 270, 180, 0])
    expect(item.targetPace).toBe(119) // 4,000 m total, so the 5 km piece
  })
  it('carries the loading through', () => {
    expect(rx(fresh()).loading).toEqual(LOADING)
  })
})

describe('rower runner: short version', () => {
  it('is one easy item of 15 minutes, not hard', () => {
    const p = rx(fresh(), undefined, 'short')
    expect(p.variant).toBe('short')
    expect(p.hard).toBe(false)
    expect(p.items).toEqual([{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }])
  })
  it('also applies to an optional session', () => {
    const p = rx(fresh(), 'steady', 'short')
    expect(p.optional).toBe(true)
    expect(p.hard).toBe(false)
    expect(p.items).toEqual([{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }])
  })
  it('advance leaves cursor and paces alone and records the date', () => {
    const st = withPaces({ 'w1-speed': 118.2 })
    const out = advance(pete(), st, rx(st, undefined, 'short'), { kind: 'untimed' }, '2026-12-16')
    expect(out.state.cursor).toBe(0)
    expect(out.state.paces).toEqual({ 'w1-speed': 118.2 })
    expect(out.state.lastSessionOn).toBe('2026-12-16')
    expect(out.reasons).toEqual(['Easy row done. Your planned session is still next.'])
  })
})

describe('rower runner: advance intervals', () => {
  it('first time finished: stores the average, moves on', () => {
    const st = fresh()
    const out = advance(pete(), st, rx(st), done(118.2), '2026-12-16')
    expect(out.state.cursor).toBe(1)
    expect(out.state.paces).toEqual({ 'w1-speed': 118.2 })
    expect(out.state.lastSessionOn).toBe('2026-12-16')
    expect(out.reasons).toEqual(['Average 1:58.2. That is your target next time.'])
  })
  it('repeat, faster than target', () => {
    const st = withPaces({ 'w1-speed': 118.2 })
    const out = advance(pete(), st, rx(st), done(117), '2026-12-17')
    expect(out.state.paces['w1-speed']).toBe(117)
    expect(out.reasons).toEqual([
      'Average 1:57.0, faster than your 1:58.2 target. That is your new target.',
    ])
  })
  it('repeat, equal to target', () => {
    const st = withPaces({ 'w1-speed': 118.2 })
    const out = advance(pete(), st, rx(st), done(118.2), '2026-12-17')
    expect(out.state.paces['w1-speed']).toBe(118.2)
    expect(out.state.cursor).toBe(1)
    expect(out.reasons).toEqual(['Average 1:58.2, right on target. Same target next time.'])
  })
  it('repeat, slower: the slower average becomes the next target', () => {
    const st = withPaces({ 'w1-speed': 118.2 })
    const out = advance(pete(), st, rx(st), done(125), '2026-12-17')
    expect(out.state.paces['w1-speed']).toBe(125)
    expect(out.state.cursor).toBe(1)
    expect(out.reasons).toEqual([
      'Average 2:05.0, slower than your 1:58.2 target. Next time you aim for 2:05.0.',
    ])
  })
  it('rounds the stored average to 0.1', () => {
    const st = fresh()
    const out = advance(pete(), st, rx(st), done(118.24), '2026-12-16')
    expect(out.state.paces['w1-speed']).toBe(118.2)
  })
  it('not finished: cursor and paces unchanged, date updated', () => {
    const st = withPaces({ 'w1-speed': 118.2 })
    const out = advance(pete(), st, rx(st), done(130, false), '2026-12-17')
    expect(out.state.cursor).toBe(0)
    expect(out.state.paces).toEqual({ 'w1-speed': 118.2 })
    expect(out.state.lastSessionOn).toBe('2026-12-17')
    expect(out.reasons).toEqual([
      'Not finished, so your target stays at 1:58.2 and this session is still next.',
    ])
  })
  it('not finished on a first time quotes the first target and stores nothing', () => {
    const st = fresh()
    const out = advance(pete(), st, rx(st), done(null, false), '2026-12-17')
    expect(out.state.paces).toEqual({})
    expect(out.state.cursor).toBe(0)
    expect(out.reasons).toEqual([
      'Not finished, so your target stays at 1:59.0 and this session is still next.',
    ])
  })
  it('throws when finished without a pace', () => {
    const st = fresh()
    expect(() => advance(pete(), st, rx(st), done(null), '2026-12-16')).toThrow()
  })
  it('throws on a result of the wrong kind', () => {
    const st = fresh()
    expect(() => advance(pete(), st, rx(st), { kind: 'untimed' }, '2026-12-16')).toThrow()
  })
})

describe('rower runner: optional sessions', () => {
  const ENDURANCE = { 'w1-endurance': 130, 'w2-endurance': 135.3, 'w3-endurance': 128 }

  it('steady with endurance paces: no faster than the slowest plus 10', () => {
    const p = rx(withPaces(ENDURANCE), 'steady')
    expect(p.optional).toBe(true)
    expect(p.hard).toBe(false)
    expect(p.items).toEqual([
      {
        kind: 'distance',
        minMeters: 8000,
        maxMeters: 15000,
        strokeRate: [22, 25],
        noFasterThan: 145.3,
        why: 'Easy pace: no faster than 2:25.3, at 22 to 25 strokes a minute.',
      },
    ])
  })
  it('steady with only some endurance paces uses the slowest of those', () => {
    const item = rx(withPaces({ 'w3-endurance': 128 }), 'steady').items[0]
    if (item.kind !== 'distance') throw new Error('expected distance')
    expect(item.noFasterThan).toBe(138)
  })
  it('steady with none: first pace for 7,500 m plus 10', () => {
    const item = rx(fresh(), 'steady').items[0]
    if (item.kind !== 'distance') throw new Error('expected distance')
    expect(item.noFasterThan).toBe(133.8)
    expect(item.why).toBe('Easy pace: no faster than 2:13.8, at 22 to 25 strokes a minute.')
  })
  it('hard distance: no pace limit', () => {
    const p = rx(fresh(), 'hard-distance')
    expect(p.hard).toBe(true)
    expect(p.optional).toBe(true)
    expect(p.items).toEqual([
      {
        kind: 'distance',
        minMeters: 5000,
        maxMeters: null,
        strokeRate: null,
        noFasterThan: null,
        why: 'Faster than steady. No set target.',
      },
    ])
  })
  it('advance: cursor and paces unchanged, date updated', () => {
    const st = withPaces({ 'w1-speed': 118.2 }, 2)
    for (const key of ['steady', 'hard-distance']) {
      const out = advance(pete(), st, rx(st, key), { kind: 'untimed' }, '2026-12-18')
      expect(out.state.cursor).toBe(2)
      expect(out.state.paces).toEqual({ 'w1-speed': 118.2 })
      expect(out.state.lastSessionOn).toBe('2026-12-18')
      expect(out.reasons).toEqual(['Done. It does not move your program or your targets.'])
    }
  })
  it('throws for an unknown session key', () => {
    expect(() => rx(fresh(), 'nope')).toThrow()
  })
})

describe('rower runner: nothing is mutated', () => {
  it('prescribe and advance leave frozen inputs alone', () => {
    const def = deepFreeze(structuredClone(pete()))
    const st = deepFreeze({ ...fresh(), paces: { 'w1-speed': 118.2 } })
    const full = prescribe(def, st, { variant: 'full', loading: deepFreeze({ ...LOADING }) })
    deepFreeze(full)
    const result = deepFreeze(done(117))
    const out = advance(def, st, full, result, '2026-12-17')
    expect(out.state.paces['w1-speed']).toBe(117)
    expect(st.paces['w1-speed']).toBe(118.2)
    const opt = deepFreeze(prescribe(def, st, { sessionKey: 'steady', variant: 'full', loading: LOADING }))
    expect(() => advance(def, st, opt, deepFreeze({ kind: 'untimed' as const }), '2026-12-17')).not.toThrow()
    const short = deepFreeze(prescribe(def, st, { variant: 'short', loading: LOADING }))
    expect(() => advance(def, st, short, deepFreeze({ kind: 'untimed' as const }), '2026-12-17')).not.toThrow()
  })
})

describe('rower runner: after time off', () => {
  const SLOWER = 'Hold 2:05.2, then row the last one as fast as you can. The target is slower than last time because you were away.'
  const item = (st: ProgramState, key?: string) => {
    const found = rx(st, key).items[0]
    if (found.kind !== 'intervals') throw new Error('expected intervals')
    return found
  }
  /** Rowed at 2:02.2 on 1 November, then three full weeks off. */
  const back = () =>
    applyTimeOff(
      pete(),
      { ...withPaces({ 'w1-speed': 122.2, 'w1-endurance': 130 }), lastSessionOn: '2026-11-01' },
      '2026-11-23'
    ).state

  it('does not call a slowed target his last average', () => {
    expect(item(back())).toMatchObject({ targetPace: 125.2, why: SLOWER })
  })
  it('is the same sentence as ever without time off', () => {
    const st = { ...withPaces({ 'w1-speed': 122.2 }), lastSessionOn: '2026-11-01' }
    const { state } = applyTimeOff(pete(), st, '2026-11-05')
    expect(state).toEqual(st)
    expect(item(state).why).toBe('Hold your last average, 2:02.2, then row the last one as fast as you can.')
  })
  it('still says so after an easy row or an unfinished session, because the pace was still not rowed', () => {
    const st = back()
    const easy = advance(pete(), st, rx(st, undefined, 'short'), { kind: 'untimed' }, '2026-11-23').state
    expect(item(easy).why).toBe(SLOWER)
    const stopped = advance(pete(), st, rx(st), done(null, false), '2026-11-23').state
    expect(item(stopped).why).toBe(SLOWER)
  })
  it('stops saying so for the session he has rowed, and only for that one', () => {
    const st = back()
    const { state } = advance(pete(), st, rx(st), done(124), '2026-11-23')
    expect(item(state, 'w1-speed').why).toBe('Hold your last average, 2:04.0, then row the last one as fast as you can.')
    expect(item(state, 'w1-endurance').why).toBe('Hold 2:13.0, then row the last one as fast as you can. The target is slower than last time because you were away.')
  })
  it('keeps its first-time sentence when there was no pace to slow', () => {
    expect(item(back(), 'w2-speed').why).toBe('First time: a pace you know you can hold, from your 5,000 m.')
  })
  it('survives being stored and read back', () => {
    const st = back()
    expect(programStateSchema.parse(JSON.parse(JSON.stringify(st)))).toEqual(st)
  })
})

describe('rower runner: a full three-week cycle', () => {
  it('the fourth week speed session targets the first week average', () => {
    const avgs: Record<string, number> = {
      'w1-speed': 118.2,
      'w1-endurance': 124,
      'w2-speed': 121.5,
      'w2-endurance': 126.4,
      'w3-speed': 120,
      'w3-endurance': 127,
    }
    let st = fresh()
    const def = pete()
    const keys: string[] = []
    for (let i = 0; i < 6; i++) {
      const key = nextSessionKey(def, st)
      keys.push(key)
      const p = prescribe(def, st, { variant: 'full', loading: LOADING })
      st = advance(def, st, p, done(avgs[key]), `2026-12-${String(10 + i).padStart(2, '0')}`).state
    }
    expect(keys).toEqual(Object.keys(avgs))
    expect(st.cursor).toBe(6)
    expect(st.paces).toEqual(avgs)
    expect(nextSessionKey(def, st)).toBe('w1-speed')
    const p4 = prescribe(def, st, { variant: 'full', loading: LOADING })
    expect(p4.cycle).toBe(2)
    const item = p4.items[0]
    if (item.kind !== 'intervals') throw new Error('expected intervals')
    expect(item.targetPace).toBe(118.2)
    expect(item.why).toBe('Hold your last average, 1:58.2, then row the last one as fast as you can.')
  })
})

describe('rower runner: a core distance session', () => {
  const distanceDef = () => {
    const def = structuredClone(pete())
    def.optional = []
    delete def.extraSession
    def.sessions = [
      def.sessions[0],
      {
        key: 'core-steady',
        name: 'Steady row',
        hard: false,
        slots: [
          { kind: 'distance', minMeters: 8000, maxMeters: 10000, strokeRate: null, slowerThanIntervals: null, note: 'Steady.' },
        ],
      },
    ]
    return programSchema.parse(def)
  }
  const stAt = (cursor: number): ProgramState => ({
    ...start(distanceDef(), { bests: {}, rowed: ROWED }),
    cursor,
    paces: { [pete().sessions[0].key]: 118.2 },
  })
  const rxD = (st: ProgramState, variant: 'full' | 'short' = 'full') =>
    prescribe(distanceDef(), st, { variant, loading: LOADING })

  it('a finished distance session moves the queue on and keeps every pace', () => {
    const st = stAt(1)
    const out = advance(distanceDef(), st, rxD(st), { kind: 'untimed' }, '2026-12-19')
    expect(out.state.cursor).toBe(2)
    expect(out.state.paces).toEqual(st.paces)
    expect(out.state.lastSessionOn).toBe('2026-12-19')
    expect(out.reasons).toEqual(['Done. That moves you on to the next session.'])
  })
  it('a short distance session keeps it next', () => {
    const st = stAt(1)
    const out = advance(distanceDef(), st, rxD(st, 'short'), { kind: 'untimed' }, '2026-12-19')
    expect(out.state.cursor).toBe(1)
    expect(out.reasons).toEqual(['Easy row done. Your planned session is still next.'])
  })
  it('a distance session with an interval result throws', () => {
    const st = stAt(1)
    expect(() => advance(distanceDef(), st, rxD(st), done(118), '2026-12-19')).toThrow(
      'a distance session needs an untimed result'
    )
  })
})

describe('rower runner: Pete Plan version 2', () => {
  const INTERVAL_KEYS = ['w1-speed', 'w1-endurance', 'w2-speed', 'w2-endurance', 'w3-speed', 'w3-endurance']
  const HARD_ROW: SessionResult = { kind: 'untimed' }

  it('a cycle of 18 finished sessions ends at cursor 18 and sets paces only for the interval sessions', () => {
    const def = pete2()
    let st = start(def, { bests: {}, rowed: ROWED })
    const avgs: Record<string, number> = {}
    INTERVAL_KEYS.forEach((k, i) => (avgs[k] = 118 + i))
    for (let i = 0; i < 18; i++) {
      const key = nextSessionKey(def, st)
      const p = prescribe(def, st, { variant: 'full', loading: LOADING })
      const result: SessionResult = key in avgs ? done(avgs[key]) : HARD_ROW
      st = advance(def, st, p, result, `2026-12-${String(1 + i).padStart(2, '0')}`).state
    }
    expect(st.cursor).toBe(18)
    expect(Object.keys(st.paces).sort()).toEqual([...INTERVAL_KEYS].sort())
    expect(st.paces).toEqual(avgs)
  })
  it('a steady row ended short still counts as done, and moves the queue on', () => {
    const def = pete2()
    const st: ProgramState = { ...start(def, { bests: {}, rowed: ROWED }), cursor: 1 }
    const p = prescribe(def, st, { variant: 'full', loading: LOADING })
    expect(p.sessionKey).toBe('w1-steady-a')
    const out = advance(def, st, p, { kind: 'untimed' }, '2026-12-17')
    expect(out.state.cursor).toBe(2)
    expect(out.state.paces).toEqual(st.paces)
    expect(out.reasons).toEqual(['Done. That moves you on to the next session.'])
  })
  it('prescribes steady with the no-faster-than limit from the endurance pace', () => {
    const def = pete2()
    const st: ProgramState = { ...start(def, { bests: {}, rowed: ROWED }), cursor: 1, paces: { 'w1-endurance': 124, 'w2-endurance': 126, 'w3-endurance': 127 } }
    const p = prescribe(def, st, { variant: 'full', loading: LOADING })
    expect(p.sessionKey).toBe('w1-steady-a')
    expect(p.optional).toBe(false)
    const item = p.items[0]
    if (item.kind !== 'distance') throw new Error('expected distance')
    expect(item.noFasterThan).toBe(137)
    expect(item.why).toContain('no faster than 2:17.0')
  })
  it('an enrolment on version 1 still prescribes version 1', () => {
    const def = pete()
    const st = start(def, { bests: {}, rowed: ROWED })
    expect(def.sessions).toHaveLength(6)
    expect(nextSessionKey(def, st)).toBe('w1-speed')
    const p = prescribe(def, st, { sessionKey: 'steady', variant: 'full', loading: LOADING })
    expect(p.optional).toBe(true)
    expect(nextSessionKey(def, { ...st, cursor: 1 })).toBe('w1-endurance')
  })
})
