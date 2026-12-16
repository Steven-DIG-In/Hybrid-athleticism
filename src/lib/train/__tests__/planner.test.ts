import { describe, it, expect } from 'vitest'
import { madcow5x5 } from '../catalogue/madcow-5x5'
import { petePlan } from '../catalogue/pete-plan'
import { advance, prescribe, start } from '../runner'
import { suggestNext, type ActiveProgram, type RecentSession } from '../planner'
import { kettlebellProgram } from './fixtures/kettlebell-program'
import type { Prescription, ProgramDefinition, SessionResult } from '../format'

const LOADING = { step: 2.5, min: 20 }

/** Day 1 is 1 December 2026; day 0 and below fall in November. */
const day = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString().slice(0, 10)
const TODAY = day(15)
const ago = (n: number) => day(15 - n)

function program(def: ProgramDefinition, cursor = 0, lastSessionOn: string | null = null): ActiveProgram {
  const state = start(def, {
    bests: { squat: 100, bench: 70, row: 70, press: 45, deadlift: 120 },
    rowed: [{ meters: 5000, seconds: 1190 }],
  })
  return { enrolmentId: `${def.key}-1`, def, state: { ...state, cursor, lastSessionOn } }
}

const madcow = (cursor = 0, last: string | null = null) => program(madcow5x5, cursor, last)
const pete = (cursor = 0, last: string | null = null) => program(petePlan, cursor, last)
const kettlebell = (cursor = 0, last: string | null = null) => program(kettlebellProgram, cursor, last)

const did = (
  daysAgo: number,
  programKey: string | null,
  sessionKey: string | null = null,
  variant: 'full' | 'short' = 'full'
): RecentSession => ({ date: ago(daysAgo), programKey, sessionKey, variant })
const lifted = (daysAgo: number, key: string, variant?: 'full' | 'short') => did(daysAgo, 'madcow-5x5', key, variant)
const rowed = (daysAgo: number, key: string, variant?: 'full' | 'short') => did(daysAgo, 'pete-plan', key, variant)

const suggest = (programs: ActiveProgram[], recent: RecentSession[], daysPerWeek = 5) =>
  suggestNext({ programs, recent, daysPerWeek, today: TODAY })

const COUNTS = (m: number, p: number) => `In the last seven days: Madcow 5x5 ${m}, The Pete Plan ${p}.`
const ROWED_HARD = 'You rowed hard yesterday, so no hard row today.'
const LIFT_FIRST = 'Lifting first keeps hard rowing away from your heavy day.'
const BENT = 'Hard rowing sits next to your heavy day this time, because the rower is a full session behind.'

function perfect(rx: Prescription): SessionResult {
  const interval = rx.items.find((i) => i.kind === 'intervals')
  if (interval?.kind === 'intervals') return { kind: 'intervals', avgPace: interval.targetPace, finished: true }
  if (rx.items.some((i) => i.kind === 'distance')) return { kind: 'untimed' }
  const tops: Record<string, { reps: number; weight: number } | null> = {}
  for (const item of rx.items) {
    if (item.kind !== 'lift') continue
    const top = item.sets.find((s) => s.progresses)
    tops[item.lift] = top ? { reps: top.reps, weight: top.weight } : null
  }
  return { kind: 'lifting', tops }
}

/** Follows every suggestion to the letter; each session goes through the real runner. */
function simulate(defs: ProgramDefinition[], days: number, daysPerWeek: number) {
  const programs = defs.map((d) => program(d))
  const recent: RecentSession[] = []
  const log: { key: string; program: ActiveProgram | null; bent: string | null; reasons: string[] }[] = []
  for (let n = 1; n <= days; n++) {
    const today = day(n)
    const { suggestion } = suggestNext({ programs, recent, daysPerWeek, today })
    if (suggestion.kind === 'rest') {
      log.push({ key: 'rest', program: null, bent: null, reasons: suggestion.reasons })
      continue
    }
    if (suggestion.kind !== 'session') throw new Error(`unexpected ${suggestion.kind} on ${today}`)
    const { sessionKey, enrolmentId, bent, reasons } = suggestion
    const p = programs.find((x) => x.enrolmentId === enrolmentId)!
    const rx = prescribe(p.def, p.state, { sessionKey, variant: 'full', loading: LOADING })
    p.state = advance(p.def, p.state, rx, perfect(rx), today).state
    recent.push({ date: today, programKey: p.def.key, sessionKey, variant: 'full' })
    log.push({ key: sessionKey, program: p, bent, reasons })
  }
  return { log, programs, keys: log.map((e) => e.key) }
}

describe('nothing to suggest', () => {
  it('no programs gives none', () => {
    expect(suggest([], [did(0, null)])).toEqual({ suggestion: { kind: 'none' }, instead: [] })
  })

  it.each([
    ['a Train session', lifted(0, 'a')],
    ['a blank session', did(0, null)],
  ])('%s today gives done, with everything still on offer', (_, session) => {
    expect(suggest([madcow(1), pete()], [session])).toEqual({
      suggestion: { kind: 'done' },
      instead: [
        { enrolmentId: 'madcow-5x5-1', sessionKey: 'b', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'w1-speed', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'hard-distance', optional: true },
        { enrolmentId: 'pete-plan-1', sessionKey: 'steady', optional: true },
      ],
    })
  })
})

describe('rest', () => {
  it('rests at the weekly limit and still offers the easy row', () => {
    const out = suggest([madcow(2), pete(1)], [lifted(6, 'a'), rowed(4, 'w1-speed'), lifted(2, 'b')], 3)
    expect(out).toEqual({
      suggestion: {
        kind: 'rest',
        reasons: ['You have trained 3 of the last 7 days, which is your limit. Rest today.'],
      },
      instead: [
        { enrolmentId: 'madcow-5x5-1', sessionKey: 'c', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'w1-endurance', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'hard-distance', optional: true },
        { enrolmentId: 'pete-plan-1', sessionKey: 'steady', optional: true },
      ],
    })
  })

  it('a day trained seven days ago has left the window', () => {
    const recent = [lifted(7, 'a'), rowed(4, 'w1-speed'), lifted(2, 'b')]
    expect(suggest([madcow(2), pete(1)], recent, 3).suggestion.kind).toBe('session')
  })

  it('does not call it the limit when you are already past it', () => {
    const recent = [5, 4, 3, 2].map((n) => did(n, null))
    expect(suggest([madcow()], recent, 3).suggestion).toEqual({
      kind: 'rest',
      reasons: ['You have trained 4 of the last 7 days, and your limit is 3. Rest today.'],
    })
  })

  it('blank sessions and sessions of other programs count towards the limit', () => {
    const recent = [did(5, null), did(3, 'an-old-program', 'x'), did(2, null)]
    expect(suggest([madcow()], recent, 3).suggestion.kind).toBe('rest')
    expect(suggest([madcow()], recent, 4).suggestion.kind).toBe('session')
  })

  it('several sessions on one date are one training day', () => {
    const recent = [did(3, null), did(3, null), did(3, null)]
    expect(suggest([madcow()], recent, 2).suggestion.kind).toBe('session')
  })

  it.each([6, 7])('six days in a row means rest at %i days a week', (daysPerWeek) => {
    const recent = [6, 5, 4, 3, 2, 1].map((n) => did(n, null))
    expect(suggest([madcow()], recent, daysPerWeek).suggestion).toEqual({
      kind: 'rest',
      reasons: ['Six days in a row. Take a full rest day.'],
    })
    expect(suggest([madcow()], recent.slice(1), daysPerWeek).suggestion.kind).toBe('session')
  })

  it('ignores a session dated after today', () => {
    expect(suggest([madcow()], [did(-1, null)], 1).suggestion.kind).toBe('session')
  })
})

describe('never two hard rows on consecutive days', () => {
  it.each(['w1-speed', 'hard-distance'])('only the Pete Plan, %s yesterday: steady', (key) => {
    expect(suggest([pete(1)], [rowed(1, key)])).toEqual({
      suggestion: {
        kind: 'session',
        enrolmentId: 'pete-plan-1',
        sessionKey: 'steady',
        reasons: [ROWED_HARD],
        bent: null,
      },
      instead: [
        { enrolmentId: 'pete-plan-1', sessionKey: 'w1-endurance', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'hard-distance', optional: true },
      ],
    })
  })

  it.each([
    ['a hard row two days ago', rowed(2, 'w1-speed')],
    ['a short row yesterday', rowed(1, 'w1-speed', 'short')],
    ['a steady row yesterday', rowed(1, 'steady')],
    ['a hard lifting day yesterday', lifted(1, 'a')],
    ['a hard session of a program that is not active', did(1, 'old-rower', 'w1-speed')],
  ])('%s does not rule a hard row out', (_, session) => {
    expect(suggest([pete()], [session]).suggestion).toMatchObject({
      sessionKey: 'w1-speed',
      reasons: ['Next in The Pete Plan.'],
    })
  })

  it('rests when the rower has no easy session to offer', () => {
    const bare = program({ ...petePlan, optional: [] }, 1)
    expect(suggest([bare], [rowed(1, 'w1-speed')])).toEqual({
      suggestion: { kind: 'rest', reasons: [ROWED_HARD] },
      instead: [{ enrolmentId: 'pete-plan-1', sessionKey: 'w1-endurance', optional: false }],
    })
  })
})

describe('share of the last seven days', () => {
  // Nothing done: lifting 0.6, rower 0.4.
  it('starts with lifting', () => {
    expect(suggest([pete(), madcow()], [])).toEqual({
      suggestion: {
        kind: 'session',
        enrolmentId: 'madcow-5x5-1',
        sessionKey: 'a',
        reasons: ['In the last seven days: The Pete Plan 0, Madcow 5x5 0.'],
        bent: null,
      },
      instead: [
        { enrolmentId: 'pete-plan-1', sessionKey: 'w1-speed', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'hard-distance', optional: true },
        { enrolmentId: 'pete-plan-1', sessionKey: 'steady', optional: true },
      ],
    })
  })

  it('names the single active program', () => {
    expect(suggest([madcow(1)], [lifted(2, 'a')]).suggestion).toMatchObject({
      sessionKey: 'b',
      reasons: ['Next in Madcow 5x5.'],
    })
  })

  // Counted: A only. Lifting 0.6 x 2 - 1 = 0.2, rower 0.4 x 2 = 0.8. Were any row counted, lifting would win.
  it('does not count short or optional rows', () => {
    const recent = [lifted(5, 'a'), rowed(4, 'w1-speed', 'short'), rowed(3, 'steady'), rowed(2, 'hard-distance')]
    expect(suggest([madcow(1), pete()], recent).suggestion).toMatchObject({
      sessionKey: 'w1-speed',
      reasons: [COUNTS(1, 0)],
    })
  })

  it('counts a short lifting session', () => {
    expect(suggest([madcow(1), pete()], [lifted(2, 'a', 'short')]).suggestion).toMatchObject({
      sessionKey: 'w1-speed',
      reasons: [COUNTS(1, 0)],
    })
  })

  // Kettlebells and the Pete Plan both have two core days, so equal counts tie.
  it('breaks ties by least recently done, never done first, then strength', () => {
    const pick = (programs: ActiveProgram[], recent: RecentSession[]) => {
      const { suggestion } = suggest(programs, recent)
      const { suggestion: reversed } = suggest([...programs].reverse(), recent)
      expect(suggestion).toMatchObject({ kind: 'session' })
      if (suggestion.kind !== 'session' || reversed.kind !== 'session') return null
      expect(reversed.sessionKey).toBe(suggestion.sessionKey)
      return suggestion.sessionKey
    }
    expect(pick([kettlebell(), pete()], [])).toBe('press-day')
    expect(pick([kettlebell(0, ago(20)), pete()], [])).toBe('w1-speed')
    expect(pick([kettlebell(), pete(0, ago(20))], [])).toBe('press-day')
    const recent = [rowed(3, 'w1-speed'), did(2, 'kettlebell-basics', 'press-day')]
    expect(pick([kettlebell(1, ago(2)), pete(1, ago(3))], recent)).toBe('w1-endurance')
  })

  // Shares 3/7, 2/7, 2/7 after one A: 6/7 - 1 < 0, then 4/7 each; neither done, so strength.
  it('works with three programs', () => {
    expect(suggest([madcow(1), pete(), kettlebell()], [lifted(2, 'a')])).toEqual({
      suggestion: {
        kind: 'session',
        enrolmentId: 'kettlebell-basics-1',
        sessionKey: 'press-day',
        reasons: ['In the last seven days: Madcow 5x5 1, The Pete Plan 0, Kettlebell Basics 0.'],
        bent: null,
      },
      instead: [
        { enrolmentId: 'madcow-5x5-1', sessionKey: 'b', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'w1-speed', optional: false },
        { enrolmentId: 'pete-plan-1', sessionKey: 'hard-distance', optional: true },
        { enrolmentId: 'pete-plan-1', sessionKey: 'steady', optional: true },
      ],
    })
  })
})

describe('hard rowing next to the heavy day', () => {
  // 2 lifts and 1 row: lifting 0.6 x 4 - 2 = 0.4, rower 0.4 x 4 - 1 = 0.6.
  const slightly = [rowed(5, 'w1-speed'), lifted(3, 'b'), lifted(1, 'c')]
  // 3 lifts and 1 row: lifting 0, rower 0.4 x 5 - 1 = 1.
  const fullSession = [lifted(6, 'a'), ...slightly]

  it('C yesterday, rower slightly behind: lifting', () => {
    expect(suggest([madcow(3), pete(1)], slightly).suggestion).toEqual({
      kind: 'session',
      enrolmentId: 'madcow-5x5-1',
      sessionKey: 'a',
      reasons: [COUNTS(2, 1), LIFT_FIRST],
      bent: null,
    })
  })

  it('C yesterday, rower a full session behind: rower, and says so', () => {
    expect(suggest([madcow(3), pete(1)], fullSession).suggestion).toEqual({
      kind: 'session',
      enrolmentId: 'pete-plan-1',
      sessionKey: 'w1-endurance',
      reasons: [COUNTS(3, 1)],
      bent: BENT,
    })
  })

  it('C next, rower slightly behind: lifting', () => {
    const recent = [lifted(5, 'a'), rowed(4, 'w1-speed'), lifted(2, 'b')]
    expect(suggest([madcow(2), pete(1)], recent).suggestion).toMatchObject({
      sessionKey: 'c',
      reasons: [COUNTS(2, 1), LIFT_FIRST],
      bent: null,
    })
  })

  it('a short C yesterday is not a heavy day', () => {
    const recent = [rowed(5, 'w1-speed'), lifted(3, 'b'), lifted(1, 'c', 'short')]
    expect(suggest([madcow(3), pete(1)], recent).suggestion).toMatchObject({
      sessionKey: 'w1-endurance',
      reasons: [COUNTS(2, 1)],
      bent: null,
    })
  })

  // The strength program's next session is a run of intervals, so there is no lifting to swap to.
  it('keeps the row when there is no lifting session to take, without claiming it is a full session behind', () => {
    const mixed: ProgramDefinition = {
      ...madcow5x5,
      sessions: [madcow5x5.sessions[2], { ...petePlan.sessions[0], key: 'conditioning' }],
    }
    const recent = [rowed(5, 'w1-speed'), lifted(3, 'conditioning'), lifted(1, 'c')]
    expect(suggest([program(mixed, 1), pete(1)], recent).suggestion).toMatchObject({
      sessionKey: 'w1-endurance',
      bent: 'Hard rowing sits next to your heavy day this time.',
    })
  })
})

describe('following the suggestions', () => {
  // Behind, lifting / rower: 0.6/0.4 A; 0.2/0.8 row; 0.8/0.2 B; 0.4/0.6 but C is next, so C; 0/1 row.
  it('both programs, five days running', () => {
    const { keys, log } = simulate([madcow5x5, petePlan], 5, 5)
    expect(keys).toEqual(['a', 'w1-speed', 'b', 'c', 'w1-endurance'])
    expect(log.map((e) => e.reasons)).toEqual([
      [COUNTS(0, 0)],
      [COUNTS(1, 0)],
      [COUNTS(1, 1), ROWED_HARD],
      [COUNTS(2, 1), LIFT_FIRST],
      [COUNTS(3, 1)],
    ])
    expect(log.map((e) => e.bent)).toEqual([null, null, null, null, BENT])
  })

  describe('28 days at 5 days a week', () => {
    const { keys, log, programs } = simulate([madcow5x5, petePlan], 28, 5)
    const windows = Array.from({ length: 22 }, (_, i) => log.slice(i, i + 7))
    const rows = log.filter((e) => e.program?.def.domain === 'rower')
    const sessions = log.filter((e) => e.program)

    // Day 8 sees row, B, C, row: lifting 1, rower 0. Each week then repeats the first.
    it('gives the sequence worked out by hand', () => {
      expect(keys).toEqual([
        ...['a', 'w1-speed', 'b', 'c', 'w1-endurance', 'rest', 'rest'],
        ...['a', 'w2-speed', 'b', 'c', 'w2-endurance', 'rest', 'rest'],
        ...['a', 'w3-speed', 'b', 'c', 'w3-endurance', 'rest', 'rest'],
        ...['a', 'w1-speed', 'b', 'c', 'w1-endurance', 'rest', 'rest'],
      ])
    })

    it('never puts two hard rows on consecutive days', () => {
      const hardRow = log.map(
        ({ program: p, key }) =>
          p?.def.domain === 'rower' && [...p.def.sessions, ...p.def.optional].some((s) => s.key === key && s.hard)
      )
      expect(hardRow.filter(Boolean).length).toBeGreaterThan(0)
      expect(hardRow.some((hard, i) => hard && hardRow[i + 1])).toBe(false)
    })

    it('trains at most 5 days in any 7', () => {
      for (const w of windows) expect(w.filter((e) => e.program).length).toBeLessThanOrEqual(5)
    })

    it('keeps the rower share between 0.3 and 0.45', () => {
      expect(rows.length / sessions.length).toBeGreaterThanOrEqual(0.3)
      expect(rows.length / sessions.length).toBeLessThanOrEqual(0.45)
    })

    it('keeps both programs in every seven days after the first week, and both queues moving', () => {
      for (const w of windows.slice(7)) {
        expect(w.some((e) => e.program?.def.key === 'madcow-5x5')).toBe(true)
        expect(w.some((e) => e.program?.def.key === 'pete-plan')).toBe(true)
      }
      expect(programs.map((p) => p.state.cursor)).toEqual([12, 8])
    })
  })

  // Day 8 sees row, B: lifting 0.8, so C. Day 9 sees B, C: rower 1.2, a full session behind.
  it('both programs at 3 days a week', () => {
    expect(simulate([madcow5x5, petePlan], 14, 3).keys).toEqual([
      ...['a', 'w1-speed', 'b', 'rest', 'rest', 'rest', 'rest'],
      ...['c', 'w1-endurance', 'a', 'rest', 'rest', 'rest', 'rest'],
    ])
  })

  it('only the Pete Plan: hard and steady rows alternate', () => {
    expect(simulate([petePlan], 7, 5).keys).toEqual([
      ...['w1-speed', 'steady', 'w1-endurance', 'steady', 'w2-speed', 'rest', 'rest'],
    ])
  })
})
