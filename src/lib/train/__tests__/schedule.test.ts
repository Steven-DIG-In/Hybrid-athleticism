import { describe, expect, it } from 'vitest'
import { getProgram } from '../catalogue'
import { addDays, isoWeekday } from '../dates'
import type { ProgramDefinition } from '../format'
import { coreDays, planSessions, type PlannedSession, type SessionMove } from '../schedule'
import { timedRowerProgram as rower } from './fixtures/timed-rower-program'
import { seeded } from './seeded-random'
import { raceRestProgram } from './fixtures/race-rest-program'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition
const pete2 = getProgram('pete-plan', 2) as ProgramDefinition

// December 2026: the 14th is a Monday.
const MON = '2026-12-14'
const TUE = '2026-12-15'
const WED = '2026-12-16'
const THU = '2026-12-17'
const FRI = '2026-12-18'
const SAT = '2026-12-19'
const SUN = '2026-12-20'
const MON2 = '2026-12-21'
const WED2 = '2026-12-23'
const FRI2 = '2026-12-25'
const SUN2 = '2026-12-27'

type Input = Parameters<typeof planSessions>[0]
const plan = (def: ProgramDefinition, days: number[], over: Partial<Input> & { cursor?: number } = {}) => {
  const { cursor = 0, ...rest } = over
  return planSessions({ def, state: { cursor }, days, moves: [], finishedOn: [], today: MON, until: SUN2, ...rest })
}
const brief = (sessions: PlannedSession[]) => sessions.map((s) => `${s.date} ${s.sessionKey}`)
const range = (s: PlannedSession) => [s.from, s.earliest, s.latest]

describe('coreDays', () => {
  it('without an extra session every picked day takes the queue', () => {
    expect(coreDays(madcow, [1, 2, 3, 4, 5, 6, 7])).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(coreDays(madcow, [])).toEqual([])
  })
  it.each([
    [[], []],
    [[4], [4]],
    [[1, 2], [1, 2]],
    [[1, 7], [1, 7]],
    [[2, 4], [2, 4]],
    [[1, 2, 3], [1, 3]],
    [[5, 6, 7], [5, 7]],
    [[1, 2, 5, 6], [1, 5]],
    [[2, 3, 5, 6, 7], [2, 5]],
    [[1, 2, 3, 4, 5, 6], [1, 3]],
    [[1, 2, 3, 4, 5, 6, 7], [1, 3]],
  ])('two core days out of %j are %j', (days, core) => {
    expect(coreDays(pete, days)).toEqual(core)
  })
  it('takes a closer day only when too few are left after it', () => {
    const three = { ...pete, coreDaysPerWeek: 3 }
    expect(coreDays(three, [1, 2, 3, 4])).toEqual([1, 3, 4])
    expect(coreDays(three, [1, 2, 3, 5])).toEqual([1, 3, 5])
    expect(coreDays(three, [1, 2, 3])).toEqual([1, 2, 3])
  })
})

describe('planSessions', () => {
  it('Madcow on Mon, Wed and Fri goes round its queue', () => {
    expect(plan(madcow, [1, 3, 5])).toEqual([
      { date: MON, from: MON, sessionKey: 'a', name: 'A, medium', extra: false, isNext: true, earliest: MON, latest: TUE },
      { date: WED, from: WED, sessionKey: 'b', name: 'B, light', extra: false, isNext: false, earliest: TUE, latest: THU },
      { date: FRI, from: FRI, sessionKey: 'c', name: 'C, heavy', extra: false, isNext: false, earliest: THU, latest: SUN },
      { date: MON2, from: MON2, sessionKey: 'a', name: 'A, medium', extra: false, isNext: false, earliest: SAT, latest: '2026-12-22' },
      { date: WED2, from: WED2, sessionKey: 'b', name: 'B, light', extra: false, isNext: false, earliest: '2026-12-22', latest: '2026-12-24' },
      { date: FRI2, from: FRI2, sessionKey: 'c', name: 'C, heavy', extra: false, isNext: false, earliest: '2026-12-24', latest: SUN2 },
    ])
  })

  it('starts from where the program stands, and wraps round the cycle', () => {
    expect(brief(plan(madcow, [1, 3, 5], { cursor: 5, until: FRI }))).toEqual([`${MON} c`, `${WED} a`, `${FRI} b`])
  })

  it('the Pete Plan on Tue, Wed, Fri, Sat and Sun: intervals on Tue and Fri, steady on the rest', () => {
    const sessions = plan(pete, [2, 3, 5, 6, 7])
    expect(brief(sessions)).toEqual([
      `${TUE} w1-speed`, `${WED} steady`, `${FRI} w1-endurance`, `${SAT} steady`, `${SUN} steady`,
      '2026-12-22 w2-speed', `${WED2} steady`, `${FRI2} w2-endurance`, '2026-12-26 steady', `${SUN2} steady`,
    ])
    expect(sessions[1]).toEqual({
      date: WED, from: WED, sessionKey: 'steady', name: 'Steady distance', extra: true, isNext: false, earliest: WED, latest: THU,
    })
    expect(sessions.filter((s) => s.isNext).map((s) => s.date)).toEqual([TUE])
  })

  it('on an extra day the next interval session is still the first one in the queue', () => {
    const sessions = plan(pete, [2, 3, 5, 6, 7], { today: WED, cursor: 1, finishedOn: [TUE], until: SUN })
    expect(brief(sessions)).toEqual([`${WED} steady`, `${FRI} w1-endurance`, `${SAT} steady`, `${SUN} steady`])
    expect(sessions.map((s) => s.isNext)).toEqual([false, true, false, false])
  })

  it('a session not done rolls over to the next day, and to the one after that', () => {
    expect(brief(plan(madcow, [1, 3, 5], { today: TUE, until: FRI }))).toEqual([`${WED} a`, `${FRI} b`])
    expect(brief(plan(madcow, [1, 3, 5], { today: THU, until: MON2 }))).toEqual([`${FRI} a`, `${MON2} b`])
  })

  it('an interval session not done waits for the next core day; a steady one drops off', () => {
    expect(brief(plan(pete, [2, 3, 5, 6, 7], { today: WED, until: SAT })))
      .toEqual([`${WED} steady`, `${FRI} w1-speed`, `${SAT} steady`])
    expect(brief(plan(pete, [2, 3, 5, 6, 7], { today: THU, until: SAT }))).toEqual([`${FRI} w1-speed`, `${SAT} steady`])
  })

  it('a day trained today is used up, and nothing may move back to it', () => {
    const sessions = plan(madcow, [1, 3, 5], { cursor: 1, finishedOn: [MON], until: FRI })
    expect(brief(sessions)).toEqual([`${WED} b`, `${FRI} c`])
    expect(range(sessions[0])).toEqual([WED, TUE, THU])
  })

  it('done a day early, the queue moves on and the dates stay', () => {
    // Wednesday's B was done on Tuesday.
    expect(brief(plan(madcow, [1, 3, 5], { today: TUE, cursor: 2, finishedOn: [MON, TUE], until: MON2 })))
      .toEqual([`${WED} c`, `${FRI} a`, `${MON2} b`])
  })

  it('a session finished tomorrow, before he flew west, uses up today as well', () => {
    const sessions = plan(madcow, [1, 2, 3], { cursor: 1, finishedOn: [TUE], until: WED })
    expect(brief(sessions)).toEqual([`${WED} b`])
    expect(sessions[0].earliest).toBe(WED)
  })

  it('a finish dated further ahead than that, by a phone with a wrong clock, is ignored', () => {
    const input = { cursor: 1, until: FRI }
    const normal = plan(madcow, [1, 3, 5], input)
    expect(brief(normal)).toEqual([`${MON} b`, `${WED} c`, `${FRI} a`])
    for (const date of [WED, '2027-12-14']) expect(plan(madcow, [1, 3, 5], { ...input, finishedOn: [date] })).toEqual(normal)
    expect(brief(plan(madcow, [1, 3, 5], { ...input, finishedOn: [MON, '2027-12-14'] }))).toEqual([`${WED} b`, `${FRI} c`])
  })

  it('crosses a year end', () => {
    const sessions = plan(madcow, [1, 3, 5], { today: '2026-12-30', until: '2027-01-06' })
    expect(brief(sessions)).toEqual(['2026-12-30 a', '2027-01-01 b', '2027-01-04 c', '2027-01-06 a'])
    expect(range(sessions[1])).toEqual(['2027-01-01', '2026-12-31', '2027-01-03'])
  })

  it('plans nothing without days, or when the end is before today', () => {
    expect(plan(madcow, [])).toEqual([])
    expect(plan(madcow, [1], { moves: [{ from: MON, to: TUE }], until: addDays(MON, -1) })).toEqual([])
    expect(plan(madcow, [], { moves: [{ from: MON, to: TUE }] })).toEqual([])
  })

  it('one day a week gives the whole week between two sessions to move in', () => {
    expect(range(plan(madcow, [3], { until: WED })[0])).toEqual([WED, MON, '2026-12-22'])
  })
})

describe('moves', () => {
  it('later: only that session moves', () => {
    const sessions = plan(madcow, [1, 3, 5], { moves: [{ from: WED, to: THU }], until: FRI })
    expect(brief(sessions)).toEqual([`${MON} a`, `${THU} b`, `${FRI} c`])
    expect(sessions.map(range)).toEqual([[MON, MON, WED], [WED, TUE, THU], [FRI, FRI, SUN]])
  })
  it('earlier, so that the day it came from is free', () => {
    const sessions = plan(madcow, [1, 3, 5], { moves: [{ from: FRI, to: THU }], until: MON2 })
    expect(brief(sessions)).toEqual([`${MON} a`, `${WED} b`, `${THU} c`, `${MON2} a`])
    expect(sessions[3].earliest).toBe(FRI)
  })
  it('over the end of the week', () => {
    expect(brief(plan(madcow, [1, 3, 5], { moves: [{ from: FRI, to: SUN }, { from: MON2, to: '2026-12-22' }], until: WED2 })))
      .toEqual([`${MON} a`, `${WED} b`, `${SUN} c`, '2026-12-22 a', `${WED2} b`])
  })
  it('onto a picked day that another move has emptied', () => {
    expect(brief(plan(madcow, [1, 3, 5], { moves: [{ from: FRI, to: SAT }, { from: WED, to: FRI }], until: SAT })))
      .toEqual([`${MON} a`, `${FRI} b`, `${SAT} c`])
  })
  it('one from a day that went by still counts while its new day is today or later', () => {
    const moves = [{ from: MON, to: TUE }]
    const sessions = plan(madcow, [1, 3, 5], { moves, today: TUE, until: WED })
    expect(brief(sessions)).toEqual([`${TUE} a`, `${WED} b`])
    expect(range(sessions[0])).toEqual([MON, TUE, TUE])
    // Not done on Tuesday either: it is first in the queue for Wednesday.
    expect(brief(plan(madcow, [1, 3, 5], { moves, today: WED, until: FRI }))).toEqual([`${WED} a`, `${FRI} b`])
    // Done on Tuesday: the day is used up.
    expect(brief(plan(madcow, [1, 3, 5], { moves, today: TUE, cursor: 1, finishedOn: [TUE], until: FRI })))
      .toEqual([`${WED} b`, `${FRI} c`])
  })
  it('one brought forward and done leaves its old day free', () => {
    expect(brief(plan(madcow, [1, 3, 5], { moves: [{ from: FRI, to: THU }], today: THU, cursor: 3, finishedOn: [MON, WED, THU], until: MON2 })))
      .toEqual([`${MON2} a`])
  })
  it('one brought forward and not done goes to the next picked day, and its old day stays empty', () => {
    const moves = [{ from: FRI, to: WED }]
    expect(brief(plan(madcow, [1, 5], { moves, today: TUE, until: MON2 }))).toEqual([`${WED} a`, `${MON2} b`])
    const sessions = plan(madcow, [1, 5], { moves, today: THU, until: FRI2 })
    expect(brief(sessions)).toEqual([`${MON2} a`, `${FRI2} b`])
    expect(sessions[0].isNext).toBe(true)
  })
  it('put off and then done on its own day after all, its new day is empty and the rest stay put', () => {
    const input = { moves: [{ from: WED, to: THU }], cursor: 2, finishedOn: [MON, WED], until: MON2 }
    for (const today of [WED, THU]) {
      const sessions = plan(madcow, [1, 3, 5], { ...input, today })
      expect(brief(sessions)).toEqual([`${FRI} c`, `${MON2} a`])
      expect(sessions[0].earliest).toBe(THU)
    }
  })
  it('but a session trained a day early, on a day that was not its own, still changes no date', () => {
    const input = { moves: [{ from: WED, to: THU }], cursor: 2, finishedOn: [MON, TUE], until: FRI }
    expect(brief(plan(madcow, [1, 3, 5], { ...input, today: TUE }))).toEqual([`${THU} c`, `${FRI} a`])
  })
  it('training on a day that took in another session uses up that one, not the one it sent on', () => {
    const moves = [{ from: FRI, to: SAT }, { from: WED, to: FRI }]
    expect(brief(plan(madcow, [1, 3, 5], { moves, today: FRI, cursor: 2, finishedOn: [MON, FRI], until: MON2 })))
      .toEqual([`${SAT} c`, `${MON2} a`])
  })
  it('back again is the same as never moved', () => {
    const before = plan(madcow, [1, 3, 5])
    const there = plan(madcow, [1, 3, 5], { moves: [{ from: WED, to: TUE }] })
    expect(there).not.toEqual(before)
    expect(there.find((s) => s.from === WED)).toMatchObject({ date: TUE, earliest: TUE, latest: THU })
    expect(plan(madcow, [1, 3, 5], { moves: [] })).toEqual(before)
  })
  it('an interval session stays one wherever it goes, and so does a steady one', () => {
    const sessions = plan(pete, [2, 3, 5, 6, 7], { moves: [{ from: FRI, to: THU }, { from: SAT, to: FRI }], until: SUN })
    expect(brief(sessions)).toEqual([`${TUE} w1-speed`, `${WED} steady`, `${THU} w1-endurance`, `${FRI} steady`, `${SUN} steady`])
    expect(sessions.map((s) => s.extra)).toEqual([false, true, false, true, true])
  })
  it('one from a day that is no longer picked is ignored', () => {
    expect(brief(plan(madcow, [1, 3], { moves: [{ from: FRI, to: SAT }], until: SUN }))).toEqual([`${MON} a`, `${WED} b`])
    expect(brief(plan(madcow, [3], { moves: [{ from: MON, to: TUE }], today: TUE, until: SUN }))).toEqual([`${WED} a`])
  })
  it('two that landed on one day, from two devices at once, leave one session there', () => {
    expect(brief(plan(madcow, [1, 3, 5], { moves: [{ from: MON, to: TUE }, { from: WED, to: TUE }], until: FRI })))
      .toEqual([`${TUE} a`, `${FRI} b`])
  })
  it('the last one shown may move past the end, up to the next one, moved or not', () => {
    expect(plan(madcow, [1, 3, 5], { until: FRI }).at(-1)!.latest).toBe(SUN)
    expect(plan(madcow, [1, 3, 5], { until: FRI, moves: [{ from: MON2, to: '2026-12-22' }] }).at(-1)!.latest).toBe(MON2)
    expect(plan(madcow, [1, 3, 5], { until: FRI, moves: [{ from: MON2, to: SUN }] }).at(-1)!.latest).toBe(SAT)
    expect(brief(plan(madcow, [1, 3, 5], { until: FRI, moves: [{ from: FRI, to: SAT }] }))).toEqual([`${MON} a`, `${WED} b`])
  })
})

describe('any days and any legal moves', () => {
  it('never change the order, the kind or the date of the other sessions', () => {
    const rand = seeded(2026)
    const pick = (n: number) => Math.floor(rand() * n)
    let moved = 0

    for (let round = 0; round < 300; round++) {
      const def = round % 2 ? pete : madcow
      const days = [1, 2, 3, 4, 5, 6, 7].filter(() => rand() < 0.5)
      let today = addDays('2026-12-01', pick(60))
      const cursor = pick(12)
      let finishedOn = rand() < 0.3 ? [today] : []
      let moves: SessionMove[] = []
      // Far enough that nothing looked at below falls off the end.
      const all = () => planSessions({ def, state: { cursor }, days, moves, finishedOn, today, until: addDays(today, 60) })
      const order = (s: PlannedSession) => [s.from, s.sessionKey, s.extra, s.isNext]

      for (let step = 0; step < 8; step++) {
        const before = all()
        // One assertion for the whole plan: one for each session takes seconds.
        const wrong = before.filter((s, i) =>
          s.date < s.earliest || s.date > s.latest || s.earliest < today ||
          finishedOn.includes(s.date) ||
          // Done on its own day after all, unless that day had taken in another session.
          (finishedOn.includes(s.from) && !moves.some((m) => m.to === s.from)) ||
          !days.includes(isoWeekday(s.from)) ||
          (i > 0 && s.date <= before[i - 1].date),
        )
        expect(wrong).toEqual([])
        if (before.length < 12) break

        const s = before[pick(8)]
        const choices: string[] = []
        for (let d = s.earliest; d <= s.latest; d = addDays(d, 1)) choices.push(d)
        const to = choices[pick(choices.length)]
        moves = moves.filter((m) => m.from !== s.from)
        if (to !== s.from) moves = [...moves, { from: s.from, to }]
        if (to !== s.date) moved++

        const after = all()
        expect(after.slice(0, 10).map(order)).toEqual(before.slice(0, 10).map(order))
        const dates = before.slice(0, 10).map((b) => (b.from === s.from ? to : b.date))
        expect(after.slice(0, 10).map((a) => a.date)).toEqual(dates)

        // Now and then a day goes by, with or without training.
        if (rand() < 0.3) today = addDays(today, 1)
        finishedOn = rand() < 0.2 ? [...finishedOn, today] : finishedOn
      }
    }
    expect(moved).toBeGreaterThan(500)
  })
})

describe('planSessions: Pete Plan version 2', () => {
  const ORDER = ['w1-speed', 'w1-steady-a', 'w1-endurance', 'w1-steady-b', 'w1-hard', 'w1-steady-c']
  it('Monday to Saturday plans the first week in order, with no extra sessions', () => {
    const sessions = plan(pete2, [1, 2, 3, 4, 5, 6], { until: SUN })
    expect(sessions.map((s) => s.sessionKey)).toEqual(ORDER)
    expect(sessions.map((s) => s.date)).toEqual([MON, TUE, WED, THU, FRI, SAT])
    expect(sessions.every((s) => !s.extra)).toBe(true)
  })
  it('Monday, Wednesday and Friday keep the same order over two weeks', () => {
    const sessions = plan(pete2, [1, 3, 5], { until: SUN2 })
    expect(brief(sessions)).toEqual([
      `${MON} ${ORDER[0]}`, `${WED} ${ORDER[1]}`, `${FRI} ${ORDER[2]}`,
      `${MON2} ${ORDER[3]}`, `${WED2} ${ORDER[4]}`, `${FRI2} ${ORDER[5]}`,
    ])
    expect(sessions.every((s) => !s.extra)).toBe(true)
  })
})

describe('a plan that ends, with optional sessions by week', () => {
  const START = '2026-12-21' // a Monday
  const planRower = (days: number[], cursor: number) =>
    planSessions({
      def: { ...rower, coreDaysPerWeek: 2 },
      state: { cursor },
      days,
      moves: [],
      finishedOn: [],
      today: START,
      until: '2027-02-28',
    })

  it('a plan with weeks plans nothing after its last session', () => {
    expect(planRower([1, 3, 5], 2).map((s) => s.sessionKey)).toEqual(['w2-a', 'w2-test'])
  })
  it("an extra picked day takes the current week's optional session", () => {
    const planned = planRower([1, 2, 4], 0)
    expect(planned.map((s) => `${s.date} ${s.sessionKey}`)).toEqual([
      '2026-12-21 w1-test',
      '2026-12-22 w1-steady',
      '2026-12-24 w1-a',
      '2026-12-28 w2-a',
      '2026-12-29 w2-steady',
      '2026-12-31 w2-test',
    ])
    expect(planned.map((s) => s.extra)).toEqual([false, true, false, false, true, false])
  })
  it("the last week's optional is offered only before the last session", () => {
    expect(planRower([1, 2, 4], 3).map((s) => `${s.date} ${s.sessionKey}`)).toEqual(['2026-12-21 w2-test'])
  })
  it('isNext is the first queued session, not an extra', () => {
    const planned = planRower([1, 2, 4], 1)
    expect(planned.map((s) => s.isNext)).toEqual([true, false, false, false])
    expect(planned.map((s) => s.sessionKey)).toEqual(['w1-a', 'w1-steady', 'w2-a', 'w2-test'])
  })
  it('an extra day right after the last core session of a week takes that week', () => {
    // Fri is place 2, and the runner reports week 1 at cursor 2.
    const planned = planRower([1, 4, 5], 0)
    expect(planned.map((s) => `${s.date} ${s.sessionKey}`).slice(0, 3)).toEqual([
      '2026-12-21 w1-test',
      '2026-12-24 w1-a',
      '2026-12-25 w1-steady',
    ])
    // The same Friday, planned from cursor 2, is still week 1, then week 2 begins.
    const from2 = planSessions({
      def: rower, state: { cursor: 2 }, days: [1, 4, 5], moves: [], finishedOn: [], today: '2026-12-25', until: '2027-02-28',
    })
    expect(from2.map((s) => `${s.date} ${s.sessionKey}`)).toEqual([
      '2026-12-25 w1-steady',
      '2026-12-28 w2-a',
      '2026-12-31 w2-test',
    ])
  })
  it('a moved extra keeps the optional of its place in the queue', () => {
    const planned = planSessions({
      def: rower, state: { cursor: 0 }, days: [1, 2, 4], moves: [{ from: '2026-12-22', to: '2026-12-23' }],
      finishedOn: [], today: START, until: '2027-02-28',
    })
    const keys = planned.map((s) => `${s.date} ${s.sessionKey}`).slice(0, 3)
    expect(keys).toEqual(['2026-12-21 w1-test', '2026-12-23 w1-steady', '2026-12-24 w1-a'])
    expect(planned[1]).toMatchObject({ from: '2026-12-22', extra: true, earliest: '2026-12-22', latest: '2026-12-23' })
  })
  it('the last kept session may be moved up to the end of the horizon, not just before a dropped slot', () => {
    const planned = planRower([1, 3, 5], 3)
    expect(planned).toHaveLength(1)
    expect(planned[0].earliest).toBe(START)
    // Weeks of dropped slots follow it; its range runs to the day before the horizon's end (until + 7 days).
    expect(planned[0].latest).toBe('2027-03-06')
  })
  it('a dropped extra leaves no hole in the range of the sessions around it', () => {
    // No optional session for week 1, so the Tuesday extra is dropped.
    const def = { ...rower, coreDaysPerWeek: 2, optional: rower.optional.filter((o) => o.week === 2) }
    const planned = planSessions({
      def, state: { cursor: 0 }, days: [1, 2, 4], moves: [], finishedOn: [], today: START, until: '2027-02-28',
    })
    expect(planned.slice(0, 2).map((s) => `${s.date} ${s.sessionKey}`)).toEqual(['2026-12-21 w1-test', '2026-12-24 w1-a'])
    expect(planned[0].latest).toBe('2026-12-23')
    expect(planned[1].earliest).toBe('2026-12-22')
  })
})

describe('Concept2 2k, 12 weeks', () => {
  const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
  const planC2 = (cursor: number) =>
    planSessions({ def: c2, state: { cursor }, days: [1, 2, 4, 6], moves: [], finishedOn: [], today: MON, until: '2027-03-31' })

  it('in the last week, the day 4 row is offered once and then nothing follows', () => {
    const planned = planC2(34)
    expect(planned.map((s) => `${s.date} ${s.sessionKey}`)).toEqual([
      `${MON} w12-d2`,
      `${TUE} w12-steady`,
      `${THU} w12-d3`,
    ])
    expect(planned.map((s) => s.extra)).toEqual([false, true, false])
  })
  it('from the start, week 1 offers its steady row on the extra day', () => {
    expect(planC2(0).slice(0, 4).map((s) => `${s.date} ${s.sessionKey}`)).toEqual([
      `${MON} w1-d1`,
      `${TUE} w1-steady`,
      `${THU} w1-d2`,
      `${SAT} w1-d3`,
    ])
  })
})

describe('rest days before a test or race', () => {
  // Tue, Wed, Thu, Sat, Sun.
  const days = [2, 3, 4, 6, 7]
  const race = (lastSessionOn: string | null, over: Partial<Input> = {}) =>
    plan(raceRestProgram, days, { cursor: 2, state: { cursor: 2, lastSessionOn }, finishedOn: lastSessionOn ? [lastSessionOn] : [], ...over })

  it('last done on Thursday, two rest days make it Sunday, not Saturday', () => {
    expect(brief(race(THU, { today: SAT }))).toEqual([`${SUN} race`])
  })
  it('last done the Tuesday before, it is Saturday', () => {
    expect(brief(race(TUE, { today: WED }))).toEqual([`${SAT} race`])
  })
  it('never done before, there is nothing to rest from', () => {
    expect(brief(race(null, { today: WED }))).toEqual([`${WED} race`])
  })
  it('the slot just inside the rest is skipped and the next day is taken', () => {
    expect(brief(race(WED, { today: THU }))).toEqual([`${SAT} race`])
  })
  it('counts from the session before it in the queue', () => {
    const sessions = plan(raceRestProgram, days, { cursor: 1, state: { cursor: 1, lastSessionOn: null }, today: TUE, until: SUN2 })
    expect(brief(sessions)).toEqual([`${TUE} easy`, `${SAT} race`])
    expect(sessions[1].earliest).toBe(FRI)
    expect(sessions[0].latest).toBe(WED)
  })
  it('the session before a rest session cannot be moved past a slot dropped for the rest', () => {
    // Tue, Wed, Thu, Sun: the race waits for Sun, so the dropped Wed and Thu slots hold nothing.
    const input = { cursor: 1, state: { cursor: 1, lastSessionOn: null }, today: TUE, until: SUN2 }
    const base = plan(raceRestProgram, [2, 3, 4, 7], input)
    expect(brief(base)).toEqual([`${TUE} easy`, `${SUN} race`])
    expect(base[0].latest).toBe(WED)
    // Moved to the last date offered, it stays there.
    const onWed = plan(raceRestProgram, [2, 3, 4, 7], { ...input, moves: [{ from: TUE, to: WED }] })
    expect(brief(onWed)).toEqual([`${WED} easy`, `${SUN} race`])
    // Moved to Thursday, past what is offered, the old range would have put it on Wednesday: it is not offered.
    expect(base[0].latest < THU).toBe(true)
  })
  it('the brief days: the session before the race has a range that holds', () => {
    const base = plan(raceRestProgram, days, { cursor: 1, state: { cursor: 1, lastSessionOn: null }, today: TUE, until: SUN2 })
    expect(brief(base)).toEqual([`${TUE} easy`, `${SAT} race`])
    expect(range(base[0])).toEqual([TUE, TUE, WED])
    const moved = plan(raceRestProgram, days, {
      cursor: 1, state: { cursor: 1, lastSessionOn: null }, today: TUE, until: SUN2, moves: [{ from: TUE, to: WED }],
    })
    expect(brief(moved)).toEqual([`${WED} easy`, `${SAT} race`])
  })
  it('old programs keep the same move range with or without a last session date', () => {
    for (const def of [madcow, pete2]) {
      const a = plan(def, [1, 3, 5])
      const b = planSessions({ def, state: { cursor: 0, lastSessionOn: MON }, days: [1, 3, 5], moves: [], finishedOn: [], today: MON, until: SUN2 })
      expect(b.map(range)).toEqual(a.map(range))
    }
  })
  it('after Tue to Wed the offered range stops before Thursday, and Thursday is not honoured', () => {
    const input = { cursor: 1, state: { cursor: 1, lastSessionOn: null }, today: TUE, until: SUN2 }
    const moved = plan(raceRestProgram, [2, 3, 4, 7], { ...input, moves: [{ from: TUE, to: WED }] })
    expect(brief(moved)).toEqual([`${WED} easy`, `${SUN} race`])
    expect(moved[0].latest < THU).toBe(true)
    // What the old range offered: it lands on Wednesday, not Thursday.
    const toThu = plan(raceRestProgram, [2, 3, 4, 7], { ...input, moves: [{ from: TUE, to: THU }] })
    expect(brief(toThu)).toEqual([`${WED} easy`, `${SUN} race`])
  })
  it('a move never pushes the next session: Mon, Tue, Wed', () => {
    const input = { cursor: 0, state: { cursor: 0, lastSessionOn: null }, today: TUE, until: '2027-01-10' }
    const base = plan(raceRestProgram, [1, 2, 3], input)
    expect(brief(base).slice(0, 3)).toEqual([`${TUE} reps`, `${WED} easy`, `${MON2} race`])
    expect(base[1].latest).toBe(FRI)
    const toSat = plan(raceRestProgram, [1, 2, 3], { ...input, moves: [{ from: WED, to: SAT }] })
    expect(toSat.find((x) => x.sessionKey === 'race')?.date).not.toBe(MON2)
  })
  it('a move never pushes the next session: Mondays only', () => {
    const input = { cursor: 1, state: { cursor: 1, lastSessionOn: null }, today: MON2, until: '2027-01-10' }
    const base = plan(raceRestProgram, [1], input)
    expect(brief(base)).toEqual([`${MON2} easy`, '2026-12-28 race'])
    expect(base[0].latest).toBe(FRI2)
  })
  it.each([
    ['Tue, Wed, Thu, Sun', [2, 3, 4, 7]],
    ['Tue, Wed, Thu, Sat, Sun', [2, 3, 4, 6, 7]],
    ['Mon, Tue, Wed', [1, 2, 3]],
    ['Mondays only', [1]],
  ])('every date offered for a move is the date the session lands on and moves no other (%s)', (_name, pickedDays) => {
    for (const cursor of [0, 1, 2]) {
      for (const existing of [[], [{ from: TUE, to: WED }], [{ from: WED, to: THU }]] as SessionMove[][]) {
        const input = { cursor, state: { cursor, lastSessionOn: null }, today: TUE, until: '2027-01-10' }
        const base = plan(raceRestProgram, pickedDays, { ...input, moves: existing })
        const queued = base.filter((x) => !x.extra)
        for (const session of base) {
          for (let d = session.earliest; d <= session.latest; d = addDays(d, 1)) {
            const moves = [...existing.filter((m) => m.from !== session.from), { from: session.from, to: d }]
            const again = plan(raceRestProgram, pickedDays, { ...input, moves, until: d > input.until ? addDays(d, 14) : input.until })
            const why = `cursor ${cursor}, ${session.sessionKey} to ${d}, existing ${JSON.stringify(existing)}`
            expect(again.find((x) => x.from === session.from)?.date, why).toBe(d)
            // Moved later, it never pushes the next queued session (found by place in the queue).
            const at = queued.findIndex((x) => x.from === session.from)
            const next = at >= 0 && d > session.date ? queued[at + 1] : undefined
            if (next) expect(again.filter((x) => !x.extra)[at + 1]?.date, why).toBe(next.date)
          }
        }
      }
    }
  })
  it('the ranges of old programs are unchanged by the check', () => {
    // Pinned from the plan before rest days existed: every slot between two sessions holds a session.
    const sessions = plan(madcow, [1, 3, 5])
    expect(sessions.slice(0, 3).map(range)).toEqual([[MON, MON, TUE], [WED, TUE, THU], [FRI, THU, SUN]])
    for (const def of [pete2, getProgram('concept2-2k-12-week') as ProgramDefinition, getProgram('nhs-couch-to-5k') as ProgramDefinition]) {
      const a = plan(def, [1, 3, 5])
      expect(a.length).toBeGreaterThan(0)
      for (const [i, s] of a.entries()) {
        expect(s.earliest).toBe(i === 0 ? MON : addDays(a[i - 1].date, 1))
        if (a[i + 1]) expect(s.latest).toBe(addDays(a[i + 1].date, -1))
      }
    }
  })
  it('a session without the rule is not held back', () => {
    const sessions = plan(raceRestProgram, days, { cursor: 0, state: { cursor: 0, lastSessionOn: THU }, finishedOn: [THU], today: SAT })
    expect(brief(sessions)).toEqual([`${SAT} reps`, `${SUN} easy`, `${WED2} race`])
  })
  it('old programs plan the same with a last session date as without one', () => {
    for (const def of [madcow, pete, pete2, getProgram('concept2-2k-12-week') as ProgramDefinition, getProgram('nhs-couch-to-5k') as ProgramDefinition]) {
      const without = plan(def, [1, 2, 3, 4, 5, 6, 7], { today: MON })
      const withLast = planSessions({
        def, state: { cursor: 0, lastSessionOn: MON }, days: [1, 2, 3, 4, 5, 6, 7], moves: [], finishedOn: [], today: MON, until: SUN2,
      })
      expect(brief(withLast)).toEqual(brief(without))
    }
  })
})
