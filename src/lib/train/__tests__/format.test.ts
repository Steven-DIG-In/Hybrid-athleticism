import { describe, expect, it } from 'vitest'
import { domainSchema, programSchema, programStateSchema } from '../format'
import type { ProgramDefinition } from '../format'
import { madcow5x5 } from '../catalogue/madcow-5x5'
import { petePlan, petePlanV2 } from '../catalogue/pete-plan'
import { timedRowerProgram } from './fixtures/timed-rower-program'
import { kettlebellProgram } from './fixtures/kettlebell-program'
import { runWalkProgram } from './fixtures/run-walk-program'
import { raceRestProgram } from './fixtures/race-rest-program'
import { nhsCouchTo5k } from '../catalogue/nhs-couch-to-5k'
import { FIXTURE_FACTS } from './fixtures/facts'

const clone = (): ProgramDefinition => structuredClone(timedRowerProgram)
const bad = (p: unknown) => expect(programSchema.safeParse(p).success).toBe(false)

describe('domains', () => {
  it('are strength, rower and run', () => {
    expect(domainSchema.options).toEqual(['strength', 'rower', 'run'])
  })
})

describe('definition format', () => {
  it('existing definitions parse unchanged', () => {
    for (const p of [madcow5x5, petePlan, petePlanV2, kettlebellProgram]) {
      expect(programSchema.parse(p)).toEqual(p)
    }
    expect(petePlanV2.licence).toEqual(petePlan.licence)
  })

  it('a stored state without the new fields parses', () => {
    const s = programStateSchema.parse({
      cursor: 3,
      lifts: {},
      paces: { 'w1-speed': 112 },
      rowed: [{ meters: 5000, seconds: 1200 }],
      lastSessionOn: '2026-12-01',
    })
    expect(s.shapes).toBeUndefined()
    expect(s.lastTest).toBeUndefined()
    expect(s.finished).toBeUndefined()
  })

  it('the timed rower fixture parses', () => {
    expect(programSchema.parse(timedRowerProgram)).toEqual(timedRowerProgram)
  })

  it('rejects a core session without a week', () => {
    const p = clone()
    delete p.sessions[1].week
    bad(p)
  })
  it('rejects a gap in the weeks', () => {
    const p = clone()
    p.weeks = 3
    p.sessions[2].week = 3
    p.sessions[3].week = 3
    bad(p)
  })
  it('rejects a last core session before the last week', () => {
    const p = clone()
    p.sessions = p.sessions.slice(0, 2) // weeks 1 and 1, within the weekly cap; weeks stays 2
    const r = programSchema.safeParse(p)
    expect(r.success).toBe(false)
    expect(r.error?.issues.map((i) => i.message)).toEqual([
      'the last core session is in week 1, not week 2',
    ])
  })
  it('rejects an optional session in a week past the end', () => {
    const p = clone()
    p.optional[1].week = 3
    bad(p)
  })
  it('rejects extraByWeek without weeks', () => {
    const p = clone()
    delete p.weeks
    for (const s of [...p.sessions, ...p.optional]) delete s.week
    bad(p)
  })
  it('rejects extraByWeek with extraSession', () => {
    const p = clone()
    p.extraSession = 'w1-steady'
    bad(p)
  })
  it('rejects a week in a plan without weeks', () => {
    const p = structuredClone(madcow5x5)
    p.sessions[0].week = 1
    bad(p)
  })
  it('rejects pieces beside an intervals slot', () => {
    const p = clone()
    p.sessions[0].slots = [{ kind: 'intervals', reps: [{ meters: 500, restSec: 60 }] }]
    bad(p)
  })
  it('rejects uneven pieces in one slot', () => {
    const p = clone()
    p.sessions[1].slots = [
      { kind: 'pieces', pieces: [{ seconds: 240, restSec: 120 }, { seconds: 180, restSec: 0 }], note: '' },
    ]
    bad(p)
  })
  it('rejects a piece with both meters and seconds', () => {
    const p = clone()
    p.optional[0].slots = [{ kind: 'pieces', pieces: [{ meters: 5000, seconds: 1200, restSec: 0 }], note: '' }]
    bad(p)
  })
  it('rejects a piece with neither', () => {
    const p = clone()
    p.optional[0].slots = [{ kind: 'pieces', pieces: [{ restSec: 0 }], note: '' }]
    bad(p)
  })
  it('rejects a definition without a licence', () => {
    const p: Partial<ProgramDefinition> = clone()
    delete p.licence
    bad(p)
  })
})

describe('run/walk slots', () => {
  it('the run/walk fixture parses', () => {
    expect(programSchema.parse(runWalkProgram)).toEqual(runWalkProgram)
  })
  it('rejects a run/walk slot in a rower program', () => {
    const p = clone()
    p.sessions[1].slots = [{ kind: 'run-walk', blocks: [{ kind: 'run', seconds: 60 }] }]
    const r = programSchema.safeParse(p)
    expect(r.success).toBe(false)
    expect(r.error?.issues.map((i) => i.message)).toContain('run-walk slots belong to run programs only')
  })
  it('rejects a run/walk slot with no blocks or a zero block', () => {
    const none = structuredClone(runWalkProgram)
    none.sessions[0].slots = [{ kind: 'run-walk', blocks: [] }]
    bad(none)
    const zero = structuredClone(runWalkProgram)
    zero.sessions[0].slots = [{ kind: 'run-walk', blocks: [{ kind: 'run', seconds: 0 }] }]
    bad(zero)
  })
  it('keeps a run/walk program apart from ramps, intervals and distance', () => {
    const p = structuredClone(runWalkProgram)
    p.optional[0].slots = [{ kind: 'intervals', reps: [{ meters: 500, restSec: 0 }] }]
    bad(p)
  })
})

describe('recovery by distance, race rest and a target 5K', () => {
  const messages = (p: unknown) => programSchema.safeParse(p).error?.issues.map((i) => i.message) ?? []
  it('the race-rest fixture parses', () => {
    expect(programSchema.parse(raceRestProgram)).toEqual(raceRestProgram)
  })
  it('a piece with a recovery distance has no rest time', () => {
    const p = structuredClone(raceRestProgram)
    const slot = p.sessions[0].slots[0]
    if (slot.kind !== 'pieces') throw new Error('fixture')
    slot.pieces[0].restSec = 60
    bad(p)
  })
  it('the last piece has no recovery distance', () => {
    const p = structuredClone(raceRestProgram)
    const slot = p.sessions[0].slots[0]
    if (slot.kind !== 'pieces') throw new Error('fixture')
    slot.pieces[4].recoveryMeters = 400
    expect(messages(p).join(' ')).toContain('uneven pieces')
  })
  it('pieces must share one recovery distance', () => {
    const p = structuredClone(raceRestProgram)
    const slot = p.sessions[0].slots[0]
    if (slot.kind !== 'pieces') throw new Error('fixture')
    slot.pieces[1].recoveryMeters = 200
    bad(p)
  })
  it('rejects a zero recovery distance, zero rest days, and a non-literal flag', () => {
    const a = structuredClone(raceRestProgram)
    const slot = a.sessions[0].slots[0]
    if (slot.kind !== 'pieces') throw new Error('fixture')
    slot.pieces[0].recoveryMeters = 0
    bad(a)
    const b = structuredClone(raceRestProgram)
    b.sessions[2].restDaysBefore = 0
    bad(b)
    const c = structuredClone(raceRestProgram) as unknown as { askTargetFiveK: unknown }
    c.askTargetFiveK = false
    bad(c)
  })
  it('a stored state keeps a target 5K, and rejects a zero one', () => {
    const base = { cursor: 0, lifts: {}, paces: {}, rowed: [], lastSessionOn: null }
    expect(programStateSchema.parse({ ...base, targetFiveK: 1680 }).targetFiveK).toBe(1680)
    expect(programStateSchema.safeParse({ ...base, targetFiveK: 0 }).success).toBe(false)
  })
})

describe('a run program holds only pieces, test and run-walk slots', () => {
  const RULE = 'run programs hold only pieces, test and run-walk slots'
  it('Couch to 5K and the fixtures still parse', () => {
    expect(programSchema.safeParse(nhsCouchTo5k).success).toBe(true)
    expect(programSchema.safeParse(runWalkProgram).success).toBe(true)
  })
  it.each([
    ['intervals', { kind: 'intervals', reps: [{ meters: 500, restSec: 0 }] }],
    ['distance', { kind: 'distance', minMeters: 5000, maxMeters: null, strokeRate: null, slowerThanIntervals: null, note: '' }],
    ['ramp', { kind: 'ramp', lift: 'squat', sets: [{ of: 'current', fraction: 1, reps: 5 }] }],
  ])('rejects a %s slot in a run program', (_name, slot) => {
    const p = structuredClone(runWalkProgram) as unknown as { sessions: { slots: unknown[] }[] }
    p.sessions[0].slots = [slot]
    const issues = programSchema.safeParse(p).error?.issues.map((i) => i.message) ?? []
    expect(issues).toContain(RULE)
  })
})

describe('time facts and tips', () => {
  const madcow = (): ProgramDefinition => structuredClone(madcow5x5)
  const withTime = (time: Partial<ProgramDefinition['time']>) => ({ ...madcow(), time: { ...madcow().time, ...time } })

  it('rejects work with the high end below the low end', () => bad(withTime({ work: [60, 45] })))
  it('rejects work that takes no time', () => bad(withTime({ work: [0, 45] })))
  it('rejects a session shorter than its parts', () => bad(withTime({ session: [50, 80] })))
  it('rejects a session longer than its parts', () => bad(withTime({ session: [55, 100] })))
  it('rejects hours that are not in half hours', () => bad(withTime({ weekHours: [2.4, 4] })))
  it('rejects a week of no hours', () => bad(withTime({ weekHours: [0, 4] })))
  it('rejects an unknown fact', () => bad({ ...madcow(), estimated: ['colour'] }))
  it('rejects a fact named twice', () => bad({ ...madcow(), estimated: ['work', 'work'] }))
  it('rejects no before-and-after tips', () => bad({ ...madcow(), beforeAndAfter: [] }))
  it('rejects a tip with no text', () => bad({ ...madcow(), beforeAndAfter: [{ text: '', from: 'ours' }] }))
  it('rejects a tip from no known place', () => bad({ ...madcow(), beforeAndAfter: [{ text: 'x', from: 'someone' }] }))
  it('rejects an app tip before a source tip', () => {
    bad({
      ...madcow(),
      shortOnTime: [
        { text: 'a', from: 'app' },
        { text: 'b', from: 'source' },
      ],
    })
  })
  it('rejects a definition without time', () => {
    const { time: _omitted, ...without } = madcow()
    bad(without)
  })
  it('parses the four fixtures with FIXTURE_FACTS', () => {
    for (const p of [kettlebellProgram, timedRowerProgram, runWalkProgram, raceRestProgram]) {
      expect(programSchema.safeParse(p).success).toBe(true)
      expect(p.time).toEqual(FIXTURE_FACTS.time)
    }
  })
})
