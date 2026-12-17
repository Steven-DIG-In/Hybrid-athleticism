import { describe, it, expect } from 'vitest'
import { CATALOGUE, getProgram, liftNames } from '../catalogue'
import { programSchema, type ProgramDefinition } from '../format'

const clone = (): ProgramDefinition => structuredClone(getProgram('madcow-5x5')!)
const rejects = (p: unknown) => expect(programSchema.safeParse(p).success).toBe(false)

describe('liftNames', () => {
  it('gives a lift its other names, and any other movement only its own', () => {
    expect(liftNames('Barbell Row')).toEqual(['Barbell Row', 'Bent-Over Barbell Row'])
    expect(liftNames('Back Squat')).toEqual(['Back Squat'])
    expect(liftNames('Sled Drag')).toEqual(['Sled Drag'])
  })
})

describe('catalogue', () => {
  it('validates every program', () => {
    for (const p of CATALOGUE) expect(programSchema.safeParse(p).success).toBe(true)
  })

  it('words the Pete Plan first-pace rule as changing the rows, not editing a pace', () => {
    const gap = getProgram('pete-plan')!.gaps.find((g) => g.startsWith('To pick the first pace'))!
    expect(gap.endsWith('or the longest one if none is. You can change the rows before starting.')).toBe(true)
    expect(gap).not.toMatch(/edit it/)
  })

  it('carries rest advice per program and rejects an empty one', () => {
    expect(getProgram('madcow-5x5')!.spacing).toBe(
      'Rest a day between sessions. A and B can run back to back if you need to.',
    )
    expect(getProgram('pete-plan')!.spacing).toBe(
      'Row easy or rest between the two interval sessions, and take one full rest day a week.',
    )
    rejects({ ...clone(), spacing: '' })
    const { spacing: _omitted, ...without } = clone()
    rejects(without)
  })

  it('names a muscle group for every lift and rejects an empty one', () => {
    const groups = Object.entries(getProgram('madcow-5x5')!.lifts).map(([k, l]) => [k, l.muscleGroup])
    expect(Object.fromEntries(groups)).toEqual({
      squat: 'Quads', bench: 'Chest', row: 'Back', press: 'Shoulders', deadlift: 'Hamstrings',
    })
    const p = clone()
    p.lifts.squat.muscleGroup = ''
    rejects(p)
  })

  it('looks programs up by key and version', () => {
    expect(getProgram('madcow-5x5')!.sessions.map((s) => s.key)).toEqual(['a', 'b', 'c'])
    expect(getProgram('pete-plan')!.sessions.map((s) => s.key)).toEqual([
      'w1-speed', 'w1-endurance', 'w2-speed', 'w2-endurance', 'w3-speed', 'w3-endurance',
    ])
    expect(getProgram('pete-plan', 1)).not.toBeNull()
    expect(getProgram('pete-plan', 2)).toBeNull()
    expect(getProgram('nope')).toBeNull()
  })

  it('flags Madcow hard, light and heavy days', () => {
    const s = Object.fromEntries(getProgram('madcow-5x5')!.sessions.map((x) => [x.key, x]))
    expect([s.a.hard, s.b.hard, s.c.hard]).toEqual([true, false, true])
    expect([s.a.heavy, s.b.heavy, s.c.heavy]).toEqual([undefined, undefined, true])
  })

  it('shapes Madcow ramps', () => {
    const p = getProgram('madcow-5x5')!
    const sets = (k: string, lift: string) => {
      const slot = p.sessions.find((s) => s.key === k)!.slots.find((x) => x.kind === 'ramp' && x.lift === lift)
      return slot && slot.kind === 'ramp' ? slot.sets : []
    }
    expect(sets('a', 'squat').map((x) => x.fraction)).toEqual([0.5, 0.625, 0.75, 0.875, 1])
    expect(sets('a', 'squat').filter((x) => x.progresses)).toHaveLength(1)
    expect(sets('b', 'squat').map((x) => x.of)).toEqual(['current', 'current', 'current', 'current'])
    expect(sets('b', 'deadlift').map((x) => x.fraction)).toEqual([0.625, 0.75, 0.875, 1])
    expect(p.sessions[1].slots.map((x) => (x.kind === 'ramp' ? x.lift : ''))).toEqual(['squat', 'press', 'deadlift'])
    expect(sets('c', 'bench').map((x) => [x.of, x.fraction, x.reps])).toEqual([
      ['current', 0.5, 5], ['current', 0.625, 5], ['current', 0.75, 5], ['current', 0.875, 5],
      ['next', 1, 3], ['current', 0.75, 8],
    ])
    expect(Object.values(p.lifts).map((l) => l.step)).toEqual([2.5, 1.25, 1.25, 1.25, 2.5])
  })

  it('pins lift aliases to the design list only', () => {
    const lifts = getProgram('madcow-5x5')!.lifts
    expect(Object.fromEntries(Object.entries(lifts).map(([k, l]) => [k, l.aliases]))).toEqual({
      squat: [],
      bench: [],
      row: ['Bent-Over Barbell Row'],
      press: ['Overhead Press (Barbell)'],
      deadlift: [],
    })
  })

  it('lists the Madcow gaps and Pete Plan gaps', () => {
    const m = getProgram('madcow-5x5')!.gaps.join(' ')
    expect(m).toMatch(/triple changes nothing/)
    expect(m).toMatch(/same weight/)
    expect(m).toMatch(/loadable jump/)
    expect(m).toMatch(/three misses/)
    const p = getProgram('pete-plan')!.gaps.join(' ')
    expect(p).toMatch(/"intermediate" tag is ours/)
    expect(p).toMatch(/first pace|pace of the shortest/)
  })

  it('puts each rule on the right side of rules and gaps', () => {
    const pete = getProgram('pete-plan')!
    expect(pete.gaps.join(' ')).not.toMatch(/source says nothing about time off/)
    expect(pete.gaps.join(' ')).toMatch(/seven clear days/)
    expect(pete.rules.join(' ')).toMatch(/1 second per 500 m slower/)
    expect(pete.rules.join(' ')).not.toMatch(/never move the queue/)
    expect(pete.gaps.join(' ')).toMatch(/never move the queue/)

    const m = getProgram('madcow-5x5')!
    const rules = m.rules.join(' ')
    const gaps = m.gaps.join(' ')
    expect(rules).not.toMatch(/heavier weight|lighter weight|neither a success nor a miss/)
    expect(gaps).toMatch(/Five or more reps at a heavier weight/)
    expect(gaps).toMatch(/lighter top set, whatever the reps, is neither a success nor a miss/)
    expect(gaps).toMatch(/a heavier one that falls short of five reps/)
    expect(rules).toMatch(/incline bench/)
    expect(gaps).not.toMatch(/incline bench/)
  })

  it('builds Pete Plan rests', () => {
    const p = getProgram('pete-plan')!
    const reps = (k: string) => {
      const slot = p.sessions.find((s) => s.key === k)!.slots[0]
      return slot.kind === 'intervals' ? slot.reps : []
    }
    expect(reps('w2-speed').map((r) => r.restSec)).toEqual([90, 180, 270, 360, 270, 180, 0])
    expect(reps('w2-speed').map((r) => r.meters)).toEqual([250, 500, 750, 1000, 750, 500, 250])
    expect(reps('w1-speed')).toHaveLength(8)
    expect(reps('w3-endurance').map((r) => r.meters)).toEqual([3000, 2500, 2000])
    for (const s of p.sessions) {
      expect(s.hard).toBe(true)
      expect(reps(s.key).at(-1)!.restSec).toBe(0)
    }
    expect(p.optional.map((s) => [s.key, s.hard])).toEqual([['hard-distance', true], ['steady', false]])
  })

  it('only the Pete Plan names a session for extra days', () => {
    expect(getProgram('pete-plan')!.extraSession).toBe('steady')
    expect(getProgram('madcow-5x5')!.extraSession).toBeUndefined()
  })

  describe('schema rejections', () => {
    it('an extra session that is not one of the optional ones', () => {
      const pete = getProgram('pete-plan')!
      rejects({ ...pete, extraSession: 'nope' })
      rejects({ ...pete, extraSession: 'w1-speed' })
      rejects({ ...clone(), extraSession: 'a' })
      expect(programSchema.safeParse({ ...pete, extraSession: 'hard-distance' }).success).toBe(true)
    })
    it('a ramp naming a lift not in lifts', () => {
      const p = clone()
      const slot = p.sessions[0].slots[0]
      if (slot.kind === 'ramp') slot.lift = 'curl'
      rejects(p)
    })
    it('duplicate session keys', () => {
      const p = clone()
      p.sessions[1].key = 'a'
      rejects(p)
    })
    it('a fraction outside 0 to 1', () => {
      const p = clone()
      const slot = p.sessions[0].slots[0]
      if (slot.kind === 'ramp') slot.sets[0].fraction = 1.2
      rejects(p)
    })
    it('slowerThanIntervals naming an unknown session', () => {
      const p = structuredClone(getProgram('pete-plan')!)
      const slot = p.optional[1].slots[0]
      if (slot.kind === 'distance') slot.slowerThanIntervals = { sessionKeys: ['w9-endurance'], seconds: 10 }
      rejects(p)
    })
    it('a session mixing ramp with rower slots', () => {
      const p = clone()
      p.sessions[0].slots.push({ kind: 'intervals', reps: [{ meters: 500, restSec: 0 }] })
      rejects(p)
    })
  })
})
