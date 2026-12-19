import { describe, expect, it } from 'vitest'
import { domainSchema, programSchema, programStateSchema } from '../format'
import type { ProgramDefinition } from '../format'
import { madcow5x5 } from '../catalogue/madcow-5x5'
import { petePlan, petePlanV2 } from '../catalogue/pete-plan'
import { timedRowerProgram } from './fixtures/timed-rower-program'
import { kettlebellProgram } from './fixtures/kettlebell-program'
import { runWalkProgram } from './fixtures/run-walk-program'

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
