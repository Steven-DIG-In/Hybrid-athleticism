import { describe, it, expect } from 'vitest'
import { CATALOGUE, getProgram, liftNames } from '../catalogue'
import { guidanceOf, programSchema, type Fact, type ProgramDefinition, type Tip } from '../format'
import { advance, prescribe, start } from '../runner'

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
    const gap = getProgram('pete-plan', 1)!.gaps.find((g) => g.startsWith('To pick the first pace'))!
    expect(gap.endsWith('or the longest one if none is. You can change the rows before starting.')).toBe(true)
    expect(gap).not.toMatch(/edit it/)
  })

  it('carries rest advice per program and rejects an empty one', () => {
    expect(getProgram('madcow-5x5')!.spacing).toBe(
      'Rest a day between sessions. A and B can run back to back if you need to.',
    )
    expect(getProgram('pete-plan', 1)!.spacing).toBe(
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
    expect(getProgram('pete-plan')!.version).toBe(2)
    expect(getProgram('pete-plan', 1)!.sessions.map((s) => s.key)).toEqual([
      'w1-speed', 'w1-endurance', 'w2-speed', 'w2-endurance', 'w3-speed', 'w3-endurance',
    ])
    expect(getProgram('pete-plan', 2)!.sessions.map((s) => s.key).slice(0, 6)).toEqual([
      'w1-speed', 'w1-steady-a', 'w1-endurance', 'w1-steady-b', 'w1-hard', 'w1-steady-c',
    ])
    expect(getProgram('pete-plan', 3)).toBeNull()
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
    const p = getProgram('pete-plan', 1)!.gaps.join(' ')
    expect(p).toMatch(/"intermediate" tag is ours/)
    expect(p).toMatch(/first pace|pace of the shortest/)
  })

  it('puts each rule on the right side of rules and gaps', () => {
    const pete = getProgram('pete-plan', 1)!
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
    const p = getProgram('pete-plan', 1)!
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
    expect(getProgram('pete-plan', 1)!.extraSession).toBe('steady')
    expect(getProgram('madcow-5x5')!.extraSession).toBeUndefined()
  })

  describe('schema rejections', () => {
    it('an extra session that is not one of the optional ones', () => {
      const pete = getProgram('pete-plan', 1)!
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
      const p = structuredClone(getProgram('pete-plan', 1)!)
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

describe('Pete Plan version 2', () => {
  const v1 = () => getProgram('pete-plan', 1)!
  const v2 = () => getProgram('pete-plan', 2)!

  it('runs six sessions a week, 18 in all, with no extra session', () => {
    expect(v2().sessions).toHaveLength(18)
    expect(v2().extraSession).toBeUndefined()
    expect(v2().coreDaysPerWeek).toBe(6)
    expect(v2().maxDaysPerWeek).toBe(6)
    expect(programSchema.safeParse(v2()).success).toBe(true)
  })
  it('keeps version 1 as published', () => {
    expect(v1().version).toBe(1)
    expect(v1().extraSession).toBe('steady')
    expect(v1().coreDaysPerWeek).toBe(2)
  })
  it('shares the interval sessions and the steady and hard slots with version 1', () => {
    const by = (p: ProgramDefinition) => Object.fromEntries(p.sessions.map((s) => [s.key, s]))
    for (const k of ['w1-speed', 'w2-endurance', 'w3-speed']) expect(by(v2())[k]).toEqual(by(v1())[k])
    const steady = v1().optional.find((o) => o.key === 'steady')!
    const hard = v1().optional.find((o) => o.key === 'hard-distance')!
    for (const n of [1, 2, 3]) {
      const a = by(v2())[`w${n}-steady-a`]
      expect(a.name).toBe(`Week ${n} steady`)
      expect(a.hard).toBe(false)
      expect(a.slots).toEqual(steady.slots)
      const h = by(v2())[`w${n}-hard`]
      expect(h.name).toBe(`Week ${n} hard distance`)
      expect(h.hard).toBe(true)
      expect(h.slots).toEqual(hard.slots)
    }
    expect(v2().optional).toEqual([{ ...steady, key: 'extra-steady', name: 'Extra steady row' }])
  })
  it('names version 2\'s optional apart from its core steady rows, and leaves version 1\'s alone', () => {
    expect(v2().optional.map((o) => ({ key: o.key, name: o.name }))).toEqual([{ key: 'extra-steady', name: 'Extra steady row' }])
    expect(v1().optional.map((o) => o.key)).toEqual(['hard-distance', 'steady'])
    expect(v2().gaps.at(-1)).toBe(
      'The extra steady row is optional: do it any time, it never moves the plan, and it counts as a training day and as a session for time off. The source does not say.'
    )
  })
  it('says six sessions and one rest day, and states the two new gaps', () => {
    expect(v2().description).toContain('six sessions a week')
    expect(v2().spacing).toContain('Six sessions a week')
    expect(v2().spacing).toContain('one full rest day')
    expect(v2().gaps.join(' ')).not.toContain('Optional sessions can be done any time')
    expect(v2().gaps).toContain(
      'The page gives the order of the week but no rule for training fewer days. With fewer picked days the sessions keep their order and the cycle takes longer.'
    )
    expect(v2().gaps).toContain('A steady row ended short still counts as done; the page gives no rule.')
  })
})

describe('facts and guidance', () => {
  const FACTS: { key: string; version: number; time: ProgramDefinition['time']; estimated: Fact[] }[] = [
    { key: 'madcow-5x5', version: 1, time: { warmUp: [5, 10], work: [45, 60], coolDown: [5, 10], session: [55, 80], weekHours: [2.5, 4] }, estimated: ['warmUp', 'work', 'coolDown'] },
    { key: 'pete-plan', version: 1, time: { warmUp: [0, 15], work: [20, 75], coolDown: [5, 5], session: [30, 80], weekHours: [1.5, 7.5] }, estimated: ['days', 'warmUp', 'work', 'coolDown'] },
    { key: 'pete-plan', version: 2, time: { warmUp: [0, 15], work: [20, 75], coolDown: [5, 5], session: [30, 80], weekHours: [4, 7] }, estimated: ['warmUp', 'work', 'coolDown'] },
    { key: 'concept2-2k-12-week', version: 1, time: { warmUp: [5, 10], work: [7, 50], coolDown: [5, 5], session: [17, 65], weekHours: [1, 3.5] }, estimated: ['work', 'coolDown'] },
    { key: 'nhs-couch-to-5k', version: 1, time: { warmUp: [5, 5], work: [15, 30], coolDown: [5, 5], session: [25, 40], weekHours: [1, 2] }, estimated: [] },
    { key: 'higdon-intermediate-5k', version: 1, time: { warmUp: [0, 25], work: [19, 79], coolDown: [5, 10], session: [25, 85], weekHours: [2, 5] }, estimated: ['warmUp', 'work', 'coolDown'] },
  ]
  const TIPS: { key: string; version: number; beforeAndAfter: Tip[]; shortOnTime: Tip[] }[] = [
    {
      key: 'madcow-5x5',
      version: 1,
      beforeAndAfter: [
      { text: 'The first three sets of each lift are like warm-ups.', from: 'source' },
      { text: 'Before the first lift, warm up for 5 to 10 minutes: a few minutes of easy cardio, then wake up your hips, back and shoulders.', from: 'ours' },
      { text: 'Finish with 5 to 10 minutes of easy movement and stretching.', from: 'ours' },
    ],
      shortOnTime: [
      { text: 'Shorter rests are fine in the first weeks, while the weights are still light.', from: 'source' },
      { text: 'Rest 1 to 2 minutes after the lighter ramp sets. Keep 3 to 5 minutes for the heavier sets and the top set.', from: 'source' },
      { text: "Do not skip day C's back-off set: it changes the program and can stall your progress.", from: 'source' },
      { text: "If you must cut a set, keep each lift's top set: it is the one that moves your weights up.", from: 'ours' },
      { text: 'Rough day does the first lift only. It counts as the session, and the lifts you skip keep their weights.', from: 'app' },
    ],
    },
    {
      key: 'pete-plan',
      version: 1,
      beforeAndAfter: [
      { text: 'The harder the session, the more you should warm up. Steady rows need no real warm-up.', from: 'source' },
      { text: 'Before endurance intervals, row 1 to 2 km at a steady pace. Before speed intervals, row 2 to 3 km with a few short, faster bursts.', from: 'source' },
      { text: 'Warm up properly, but do not tire yourself out doing it.', from: 'source' },
      { text: 'Before hard distance, row 1 to 2 km steady.', from: 'ours' },
      { text: 'Row easy for 5 minutes to cool down.', from: 'ours' },
    ],
      shortOnTime: [
      { text: 'The speed and endurance interval sessions are the core of each week. The rest is as much distance as you have time for.', from: 'source' },
      { text: '8 to 15 km for a steady row is a guide, not a rule. Go longer when you have the time.', from: 'source' },
      { text: 'On a short day, shorten a steady row first and keep the interval sessions whole.', from: 'ours' },
      { text: 'Keep the full rest between interval pieces: your pace targets assume it.', from: 'ours' },
      { text: 'A steady row ended short still counts as done.', from: 'app' },
      { text: 'Rough day is 15 easy minutes of rowing, and the planned session stays next.', from: 'app' },
    ],
    },
    {
      key: 'pete-plan',
      version: 2,
      beforeAndAfter: [
      { text: 'The harder the session, the more you should warm up. Steady rows need no real warm-up.', from: 'source' },
      { text: 'Before endurance intervals, row 1 to 2 km at a steady pace. Before speed intervals, row 2 to 3 km with a few short, faster bursts.', from: 'source' },
      { text: 'Warm up properly, but do not tire yourself out doing it.', from: 'source' },
      { text: 'Before hard distance, row 1 to 2 km steady.', from: 'ours' },
      { text: 'Row easy for 5 minutes to cool down.', from: 'ours' },
    ],
      shortOnTime: [
      { text: 'The speed and endurance interval sessions are the core of each week. The rest is as much distance as you have time for.', from: 'source' },
      { text: '8 to 15 km for a steady row is a guide, not a rule. Go longer when you have the time.', from: 'source' },
      { text: 'On a short day, shorten a steady row first and keep the interval sessions whole.', from: 'ours' },
      { text: 'Keep the full rest between interval pieces: your pace targets assume it.', from: 'ours' },
      { text: 'A steady row ended short still counts as done.', from: 'app' },
      { text: 'Rough day is 15 easy minutes of rowing, and the planned session stays next.', from: 'app' },
    ],
    },
    {
      key: 'concept2-2k-12-week',
      version: 1,
      beforeAndAfter: [
      { text: 'Warm up for 5 to 10 minutes: start easy, build to moderate, and add a few short, harder bursts near the end.', from: 'source' },
      { text: 'Take the full 10 minutes before a 2,000 m test.', from: 'ours' },
      { text: 'Row very easy for 5 minutes to cool down.', from: 'ours' },
    ],
      shortOnTime: [
      { text: 'The fourth workout each week is optional.', from: 'source' },
      { text: 'On a short day, warm up for 5 minutes rather than skip it, and row the whole workout.', from: 'ours' },
      { text: 'Rough day is 15 easy minutes of rowing, and the planned session stays next.', from: 'app' },
    ],
    },
    {
      key: 'nhs-couch-to-5k',
      version: 1,
      beforeAndAfter: [
      { text: 'Every run starts with a 5-minute warm-up walk and ends with a 5-minute cool-down walk.', from: 'source' },
      { text: 'Before you start, take a few moments to stretch.', from: 'source' },
      { text: 'Stretch after the cool-down walk: it helps your muscles recover and may stop them feeling tight the next day.', from: 'source' },
      { text: 'Both walks are part of every run here, and are counted in its time.', from: 'app' },
    ],
      shortOnTime: [
      { text: 'It is fine to repeat any run or week.', from: 'source' },
      { text: 'You can always come back to the plan at any time.', from: 'source' },
      { text: 'Keep the warm-up and cool-down walks, even on a busy day: they are part of the run.', from: 'ours' },
      { text: 'Rough day is 15 minutes of brisk walking, and the planned run stays next.', from: 'app' },
      { text: "Repeat this week, on your program's page, takes you back to the first run of the week.", from: 'app' },
    ],
    },
    {
      key: 'higdon-intermediate-5k',
      version: 1,
      beforeAndAfter: [
      { text: 'Before the 400 m repeats, warm up: jog 1.6 to 3.2 km, stretch, and run a few 100 m sprints. Cool down afterwards with a short jog.', from: 'source' },
      { text: 'A tempo run has its own warm-up and cool-down: it starts with 5 to 10 minutes of easy running and ends with 5 to 10 minutes easy.', from: 'source' },
      { text: 'Stretching is an important part of any training program.', from: 'source' },
      { text: 'On easy and long runs, start slowly for the first few minutes. Afterwards, walk for 5 minutes and stretch.', from: 'ours' },
      { text: 'Before the 5K test and the race, jog easy for 10 to 15 minutes and run a few short, faster strides.', from: 'ours' },
    ],
      shortOnTime: [
      { text: 'On easy days, cover the distance suggested, or about that distance. Do not worry about how fast.', from: 'source' },
      { text: 'Strength and stretching workouts can go on whatever day suits you.', from: 'source' },
      { text: 'If you must cut, shorten an easy run. Keep the 400 m repeats, the tempo runs, the long run, the test and the race whole.', from: 'ours' },
      { text: 'Keep the warm-up before the 400 m repeats: they are run hard.', from: 'ours' },
      { text: 'Rough day is 15 easy minutes of running, and the planned run stays next.', from: 'app' },
    ],
    },
  ]

  it("carries each program's time facts, and which are ours", () => {
    for (const f of FACTS) {
      const def = getProgram(f.key, f.version)!
      expect({ time: def.time, estimated: def.estimated }).toEqual({ time: f.time, estimated: f.estimated })
    }
  })

  it("carries each program's tips, word for word", () => {
    for (const t of TIPS) {
      const def = getProgram(t.key, t.version)!
      expect(def.beforeAndAfter).toEqual(t.beforeAndAfter)
      expect(def.shortOnTime).toEqual(t.shortOnTime)
    }
  })

  it('shares the Pete Plan tips between versions', () => {
    expect(getProgram('pete-plan', 1)!.beforeAndAfter).toEqual(getProgram('pete-plan', 2)!.beforeAndAfter)
    expect(getProgram('pete-plan', 1)!.shortOnTime).toEqual(getProgram('pete-plan', 2)!.shortOnTime)
  })

  it("puts each week's hours within its days and session times", () => {
    for (const f of FACTS) {
      const def = getProgram(f.key, f.version)!
      expect(def.time.weekHours[0] * 60).toBeGreaterThanOrEqual(def.coreDaysPerWeek * def.time.session[0] - 30)
      expect(def.time.weekHours[1] * 60).toBeLessThanOrEqual(def.maxDaysPerWeek * def.time.session[1] + 30)
    }
  })

  it('says what Rough day does, as the engine does it', () => {
    const inputs = {
      bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 },
      rowed: [{ meters: 5000, seconds: 1200 }],
    }
    const loading = { step: 2.5, min: 20 }
    const rough = (key: string, version?: number) => {
      const def = getProgram(key, version)!
      const state = start(def, inputs)
      return { def, state, rx: prescribe(def, state, { variant: 'short', loading }) }
    }

    const m = rough('madcow-5x5')
    expect(m.rx.items).toHaveLength(1)
    expect(m.rx.items[0]).toMatchObject({ kind: 'lift', lift: 'squat' })
    const after = advance(m.def, m.state, m.rx, { kind: 'lifting', tops: { squat: null } }, '2026-12-21')
    expect(after.state.cursor).toBe(1)
    // The lifts Rough day left out keep their weights, state and all.
    for (const lift of Object.keys(m.state.lifts).filter((l) => l !== 'squat')) {
      expect(after.state.lifts[lift]).toEqual(m.state.lifts[lift])
    }

    for (const key of ['pete-plan', 'concept2-2k-12-week']) {
      expect(rough(key, key === 'pete-plan' ? 2 : undefined).rx.items).toEqual([
        { kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' },
      ])
    }
    expect(rough('nhs-couch-to-5k').rx.items[0]).toMatchObject({ kind: 'easy', minutes: 15, sport: 'walk' })
    expect(rough('higdon-intermediate-5k').rx.items[0]).toMatchObject({ kind: 'easy', minutes: 15, sport: 'run' })
  })

  it('words each program\'s Rough day tip as it always was', () => {
    const ROUGH: [string, number, string][] = [
      ['madcow-5x5', 1, 'Rough day does the first lift only. It counts as the session, and the lifts you skip keep their weights.'],
      ['pete-plan', 1, 'Rough day is 15 easy minutes of rowing, and the planned session stays next.'],
      ['pete-plan', 2, 'Rough day is 15 easy minutes of rowing, and the planned session stays next.'],
      ['concept2-2k-12-week', 1, 'Rough day is 15 easy minutes of rowing, and the planned session stays next.'],
      ['nhs-couch-to-5k', 1, 'Rough day is 15 minutes of brisk walking, and the planned run stays next.'],
      ['higdon-intermediate-5k', 1, 'Rough day is 15 easy minutes of running, and the planned run stays next.'],
    ]
    for (const [key, version, text] of ROUGH) {
      const tips = getProgram(key, version)!.shortOnTime.filter((t) => t.text.startsWith('Rough day'))
      expect(tips).toEqual([{ text, from: 'app' }])
    }
  })

  it('guidanceOf takes the three fields only', () => {
    const madcow = getProgram('madcow-5x5')!
    expect(guidanceOf(madcow)).toEqual({
      time: madcow.time,
      estimated: madcow.estimated,
      beforeAndAfter: madcow.beforeAndAfter,
    })
  })
})
