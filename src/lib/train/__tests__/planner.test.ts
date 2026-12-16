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
const KEEPS_APART = 'It keeps hard days apart.'
const EASY_ROW = 'Your main sessions are done or resting, so an easy row fits today.'
const REST_BETWEEN = 'There is room in your week for a rest day between sessions.'
const REST_APART = 'A rest day today keeps your hard days apart.'
const REST_AFTER_HARD_ROW = 'You rowed hard yesterday, and your week has room for a rest day.'
const REST_DONE = 'Your programs are done for this week. Rest, or move any way you like.'
const BENT_LIFTING = 'Two lifting days in a row this time: this week has no rest day left.'
const BENT_ROWER = 'Hard rowing sits next to your heavy day this time: this week has no rest day left.'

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
  return { log, programs }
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
    const programs = [madcow(), pete()]
    expect(suggest(programs, recent, daysPerWeek).suggestion).toEqual({
      kind: 'rest',
      reasons: ['Six days in a row. Take a full rest day.'],
    })
    expect(suggest(programs, recent.slice(1), daysPerWeek).suggestion.kind).toBe('session')
  })

  it.each([
    ['both programs at 4 days', [madcow(), pete()], 4],
    ['Madcow alone at 7 days, as it only fills three', [madcow()], 7],
  ])('rests the day after any workout when the week has room: %s', (_, programs, daysPerWeek) => {
    expect(suggest(programs, [did(1, null)], daysPerWeek).suggestion).toEqual({ kind: 'rest', reasons: [REST_BETWEEN] })
  })

  it('does not rest between sessions at 5 days a week with a rower program', () => {
    expect(suggest([madcow(), pete()], [did(1, null)], 5).suggestion.kind).toBe('session')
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
        reasons: [EASY_ROW],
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
      suggestion: { kind: 'rest', reasons: [REST_AFTER_HARD_ROW] },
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

describe('published frequency', () => {
  const week = [lifted(6, 'a'), lifted(4, 'b'), lifted(2, 'c')]

  it('rests once the only program has had its week, and still offers its next session', () => {
    expect(suggest([madcow(3)], week)).toEqual({
      suggestion: { kind: 'rest', reasons: [REST_DONE] },
      instead: [{ enrolmentId: 'madcow-5x5-1', sessionKey: 'a', optional: false }],
    })
  })

  // Six days for five core sessions leaves one spare day for an easy row.
  it('gives a spare day to an easy row, until the spare days are used', () => {
    const programs = [madcow(3), pete(1)]
    const hardRowYesterday = [...week, rowed(1, 'w1-speed')]
    expect(suggest(programs, hardRowYesterday, 6).suggestion).toMatchObject({
      sessionKey: 'steady',
      reasons: [EASY_ROW],
      bent: null,
    })
    expect(suggest(programs, [...hardRowYesterday, rowed(5, 'steady')], 6).suggestion).toEqual({
      kind: 'rest',
      reasons: [REST_AFTER_HARD_ROW],
    })
  })
})

describe('keeping hard days apart', () => {
  it('rests between B and C while the week has a rest day to spend', () => {
    const recent = [lifted(3, 'a'), rowed(2, 'w1-speed'), lifted(1, 'b')]
    expect(suggest([madcow(2), pete(1)], recent).suggestion).toEqual({ kind: 'rest', reasons: [REST_APART] })
  })

  // 2 lifts and 1 row: lifting 0.4, rower 0.6, but C is next.
  it('passes over a hard row the day before C', () => {
    const recent = [lifted(5, 'a'), rowed(4, 'w1-speed'), lifted(2, 'b')]
    expect(suggest([madcow(2), pete(1)], recent).suggestion).toMatchObject({
      sessionKey: 'c',
      reasons: [COUNTS(2, 1), KEEPS_APART],
      bent: null,
    })
  })

  // 1 lift and 1 row: lifting 0.8, rower 0.2, but yesterday was a lifting day, if a short one.
  it.each(['full', 'short'] as const)('passes over lifting the day after a %s lifting day', (variant) => {
    const recent = [rowed(3, 'w1-speed'), lifted(1, 'a', variant)]
    expect(suggest([madcow(1), pete(1)], recent).suggestion).toMatchObject({
      sessionKey: 'w1-endurance',
      reasons: [COUNTS(1, 1), KEEPS_APART],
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

  // Rest days 4 and 2 days ago are the two that five days a week allows. Rower 0.6, lifting 0.4.
  it('rows hard the day after C when no rest day is left, and says so', () => {
    const recent = [rowed(5, 'w1-speed'), lifted(3, 'b'), lifted(1, 'c')]
    expect(suggest([madcow(3), pete(1)], recent).suggestion).toEqual({
      kind: 'session',
      enrolmentId: 'pete-plan-1',
      sessionKey: 'w1-endurance',
      reasons: [COUNTS(2, 1)],
      bent: BENT_ROWER,
    })
  })

  // The Pete Plan has had its two, so only C is left, the day after B.
  it('lifts two days in a row when no rest day is left, and says so', () => {
    const recent = [rowed(4, 'w1-speed'), lifted(3, 'a'), rowed(2, 'w1-endurance'), lifted(1, 'b')]
    expect(suggest([madcow(2), pete(2)], recent, 7).suggestion).toEqual({
      kind: 'session',
      enrolmentId: 'madcow-5x5-1',
      sessionKey: 'c',
      reasons: [COUNTS(2, 2)],
      bent: BENT_LIFTING,
    })
  })
})

describe('following the suggestions for 28 days', () => {
  type Day = ReturnType<typeof simulate>['log'][number]
  const isHardRow = ({ program: p, key }: Day) =>
    p?.def.domain === 'rower' && [...p.def.sessions, ...p.def.optional].some((s) => s.key === key && s.hard)
  const isLift = (d: Day) => d.program?.def.domain === 'strength'
  const isCore = (d: Day) => !!d.program?.def.sessions.some((s) => s.key === d.key)

  /** A, B, C; R the next core row; s steady; - rest; * bent. */
  const letter = (d: Day) => {
    if (!d.program) return '-'
    const name = isLift(d) ? d.key.toUpperCase() : isCore(d) ? 'R' : d.key === 'steady' ? 's' : d.key
    return d.bent ? `${name}*` : name
  }
  const weeks = (log: Day[]) =>
    [0, 7, 14, 21].map((i) => log.slice(i, i + 7).map(letter).join(' '))
  const everyWeek = (week: string) => [week, week, week, week]

  it.each([
    ['both programs', [madcow5x5, petePlan], 5, everyWeek('A R B - C - R')],
    ['both programs', [madcow5x5, petePlan], 6, everyWeek('A R B - C R* s')],
    ['both programs', [madcow5x5, petePlan], 7, everyWeek('A R B R* C s -')],
    ['both programs', [madcow5x5, petePlan], 3, ['A - R - B - -', 'C - R - A - -', 'B - C - R - -', 'A - B - C - -']],
    ['Madcow alone', [madcow5x5], 3, everyWeek('A - B - C - -')],
    ['Madcow alone', [madcow5x5], 5, everyWeek('A - B - C - -')],
    ['Madcow alone', [madcow5x5], 6, everyWeek('A - B - C - -')],
    ['Madcow alone', [madcow5x5], 7, everyWeek('A - B - C - -')],
    ['the Pete Plan alone', [petePlan], 2, everyWeek('R - R - - - -')],
    ['the Pete Plan alone', [petePlan], 5, everyWeek('R s R s s - -')],
  ])('%s, case %#', (_, defs, daysPerWeek, expected) => {
    expect(weeks(simulate(defs, 28, daysPerWeek).log)).toEqual(expected)
  })

  it('gives the reasons for the first week at 5 days', () => {
    expect(simulate([madcow5x5, petePlan], 7, 5).log.map((d) => d.reasons)).toEqual([
      [COUNTS(0, 0)],
      [COUNTS(1, 0)],
      [COUNTS(1, 1), ROWED_HARD],
      [REST_APART],
      [COUNTS(2, 1), KEEPS_APART],
      [REST_APART],
      [COUNTS(3, 1)],
    ])
  })

  const sets: [string, ProgramDefinition[]][] = [
    ['Madcow', [madcow5x5]],
    ['Pete Plan', [petePlan]],
    ['both', [madcow5x5, petePlan]],
    ['three programs', [madcow5x5, petePlan, kettlebellProgram]],
  ]
  const cases = sets.flatMap(([name, defs]) => [2, 3, 4, 5, 6, 7].map((n) => ({ name, defs, daysPerWeek: n })))

  it.each(cases)('$name at $daysPerWeek days keeps the absolute rules and moves every queue', ({ defs, daysPerWeek }) => {
    const { log, programs } = simulate(defs, 28, daysPerWeek)
    for (const p of programs) expect(p.state.cursor, p.def.name).toBeGreaterThan(0)
    expect(log.some((d, i) => i > 0 && isHardRow(d) && isHardRow(log[i - 1]))).toBe(false)
    for (let i = 0; i + 7 <= log.length; i++) {
      const window = log.slice(i, i + 7)
      expect(window.filter((d) => d.program).length).toBeLessThanOrEqual(Math.min(daysPerWeek, 6))
      for (const def of defs) {
        const done = window.filter((d) => d.program?.def === def && isCore(d)).length
        expect(done, def.name).toBeLessThanOrEqual(def.coreDaysPerWeek)
      }
    }
  })

  it('both programs at 5 days: no back-to-back lifting, no hard row next to C, both in every week', () => {
    const { log, programs } = simulate([madcow5x5, petePlan], 28, 5)
    for (let i = 1; i < log.length; i++) {
      const pair = [log[i - 1], log[i]]
      expect(pair.every(isLift)).toBe(false)
      expect(pair.some((d) => d.key === 'c') && pair.some(isHardRow)).toBe(false)
    }
    for (let i = 7; i + 7 <= log.length; i++) {
      const window = log.slice(i, i + 7)
      expect(window.some(isLift)).toBe(true)
      expect(window.some(isHardRow)).toBe(true)
    }
    expect(programs.map((p) => p.state.cursor)).toEqual([12, 8])
  })
})
