import { describe, it, expect } from 'vitest'
import { getProgram } from '../catalogue'
import { start, nextSessionKey, prescribe, advance } from '../runner'
import type { Loading } from '../loading'
import type { ProgramDefinition, ProgramState, LiftState, SessionResult } from '../format'

const madcow = () => getProgram('madcow-5x5')!

/** Madcow in pounds: steps of 5 for squat and deadlift, 2.5 for the rest. */
function inPounds(): ProgramDefinition {
  const def = structuredClone(madcow())
  def.lifts.squat.step = 5
  def.lifts.deadlift.step = 5
  for (const k of ['bench', 'row', 'press']) def.lifts[k].step = 2.5
  return def
}
const LB: Loading = { step: 5, min: 0 }
const KG: Loading = { step: 2.5, min: 20 }

const BESTS = { squat: 300, bench: 200, row: 200, press: 130, deadlift: 400 }

const ls = (current: number, next: number, over: Partial<LiftState> = {}): LiftState => ({
  current,
  next,
  misses: 0,
  last: null,
  ...over,
})

function stateWith(
  def: ProgramDefinition,
  lifts: Record<string, LiftState>,
  cursor = 0
): ProgramState {
  const s = start(def, { bests: BESTS, rowed: [] })
  return { ...s, cursor, lifts: { ...s.lifts, ...lifts } }
}

const lift = (rx: ReturnType<typeof prescribe>, key: string) => {
  const item = rx.items.find((i) => i.kind === 'lift' && i.lift === key)
  if (!item || item.kind !== 'lift') throw new Error(`no lift ${key}`)
  return item
}
const weights = (rx: ReturnType<typeof prescribe>, key: string) =>
  lift(rx, key).sets.map((s) => s.weight)

const rxOf = (def: ProgramDefinition, st: ProgramState, sessionKey: string, loading: Loading = LB) =>
  prescribe(def, st, { sessionKey, variant: 'full', loading })

describe('lifting runner: start', () => {
  it('starts three steps under the 5-rep best (300 with 5 lb steps gives 285)', () => {
    const s = start(inPounds(), { bests: BESTS, rowed: [] })
    expect(s.lifts.squat).toEqual({ current: 285, next: 285, misses: 0, last: null })
    expect(s.lifts.bench.next).toBe(192.5)
    expect(s.lifts.deadlift.next).toBe(385)
    expect(s.cursor).toBe(0)
    expect(s.lastSessionOn).toBeNull()
  })

  it('never starts below one step', () => {
    const s = start(inPounds(), { bests: { ...BESTS, squat: 10 }, rowed: [] })
    expect(s.lifts.squat.next).toBe(5)
  })

  it('throws when a lift has no best', () => {
    expect(() => start(inPounds(), { bests: { squat: 300 }, rowed: [] })).toThrow(/bench/)
  })
})

describe('lifting runner: published pound tables', () => {
  const def = inPounds()
  const top = (weight: number, reps = 5) => ({ kind: 'lifting' as const, tops: { squat: { reps, weight } } })

  it('squat A at 280 shows 140, 175, 210, 245, 280', () => {
    const rx = rxOf(def, stateWith(def, { squat: ls(275, 280) }), 'a')
    expect(weights(rx, 'squat')).toEqual([140, 175, 210, 245, 280])
    expect(lift(rx, 'squat').sets.map((s) => s.reps)).toEqual([5, 5, 5, 5, 5])
  })

  it('after a success the next squat A is 140, 180, 215, 250, 285', () => {
    const st = stateWith(def, { squat: ls(275, 280) })
    const rx = rxOf(def, st, 'a')
    const out = advance(def, st, rx, top(280), '2026-12-20')
    expect(weights(rxOf(def, out.state, 'a'), 'squat')).toEqual([140, 180, 215, 250, 285])
  })

  it('after only 3 reps the next squat A repeats 140, 175, 210, 245, 280', () => {
    const st = stateWith(def, { squat: ls(275, 280) })
    const rx = rxOf(def, st, 'a')
    const out = advance(def, st, rx, top(280, 3), '2026-12-20')
    expect(weights(rxOf(def, out.state, 'a'), 'squat')).toEqual([140, 175, 210, 245, 280])
  })

  it('deadlift B goes 340, 345, 350 with the published ramps', () => {
    let st = stateWith(def, { deadlift: ls(335, 340) })
    const dl = (w: number) => ({ kind: 'lifting' as const, tops: { deadlift: { reps: 5, weight: w } } })

    let rx = rxOf(def, st, 'b')
    expect(weights(rx, 'deadlift')).toEqual([210, 255, 295, 340])
    st = advance(def, st, rx, dl(340), '2026-12-20').state

    rx = rxOf(def, st, 'b')
    expect(weights(rx, 'deadlift')).toEqual([215, 260, 300, 345])
    st = advance(def, st, rx, dl(345), '2026-12-22').state

    rx = rxOf(def, st, 'b')
    expect(weights(rx, 'deadlift')).toEqual([220, 260, 305, 350])
  })

  it('C after A at 280 made: 140, 175, 210, 245 x 5, then 285 x 3, then 210 x 8', () => {
    const rx = rxOf(def, stateWith(def, { squat: ls(280, 285) }), 'c')
    const squat = lift(rx, 'squat')
    expect(squat.sets).toEqual([
      { reps: 5, weight: 140, progresses: false },
      { reps: 5, weight: 175, progresses: false },
      { reps: 5, weight: 210, progresses: false },
      { reps: 5, weight: 245, progresses: false },
      { reps: 3, weight: 285, progresses: false },
      { reps: 8, weight: 210, progresses: false },
    ])
  })

  it('C after A at 280 missed: the triple is 280', () => {
    const rx = rxOf(def, stateWith(def, { squat: ls(280, 280) }), 'c')
    expect(weights(rx, 'squat')).toEqual([140, 175, 210, 245, 280, 210])
  })
})

describe('lifting runner: loading and small steps', () => {
  const def = madcow()

  it('small steps stay heavier in C: bench current 60, next 61.25, kg loading gives a triple of 62.5', () => {
    const rx = rxOf(def, stateWith(def, { bench: ls(60, 61.25) }), 'c', KG)
    expect(weights(rx, 'bench')).toEqual([30, 37.5, 45, 52.5, 62.5, 45])
  })

  it('kg micro-steps: bench next 60, made, shown 60, made, shown 62.5', () => {
    let st = stateWith(def, { bench: ls(57.5, 60) })
    const bench = (w: number) => ({ kind: 'lifting' as const, tops: { bench: { reps: 5, weight: w } } })

    let rx = rxOf(def, st, 'a', KG)
    expect(weights(rx, 'bench').at(-1)).toBe(60)
    st = advance(def, st, rx, bench(60), '2026-12-20').state
    expect(st.lifts.bench.next).toBe(61.25)

    rx = rxOf(def, st, 'a', KG)
    expect(weights(rx, 'bench').at(-1)).toBe(60)
    st = advance(def, st, rx, bench(60), '2026-12-22').state
    expect(st.lifts.bench.next).toBe(62.5)

    rx = rxOf(def, st, 'a', KG)
    expect(weights(rx, 'bench').at(-1)).toBe(62.5)
  })

  it('shows 20, not 17.5, for the first set of bench at 35 kg in A', () => {
    const rx = rxOf(def, stateWith(def, { bench: ls(35, 35) }), 'a', KG)
    expect(weights(rx, 'bench')).toEqual([20, 22.5, 25, 30, 35])
  })
})

describe('lifting runner: advancing a lift', () => {
  const def = madcow()
  const squatAt80 = () => stateWith(def, { squat: ls(77.5, 80, { misses: 1 }) })
  const squatTop = (reps: number, weight: number) => ({
    kind: 'lifting' as const,
    tops: { squat: { reps, weight } },
  })
  const run = (st: ProgramState, result: SessionResult) =>
    advance(def, st, rxOf(def, st, 'a', KG), result, '2026-12-20')

  it('heavier counts: shown 80, did 85 x 5, next is 87.5', () => {
    const out = run(squatAt80(), squatTop(5, 85))
    expect(out.state.lifts.squat).toEqual({
      current: 85,
      next: 87.5,
      misses: 0,
      last: { outcome: 'made', reps: 5 },
    })
  })

  it('a slightly heavier set never lowers the exact target (70.5 x 5 with 71.25 exact, 70 shown)', () => {
    const st = stateWith(def, { bench: ls(70, 71.25) })
    const out = advance(def, st, rxOf(def, st, 'a', KG), { kind: 'lifting', tops: { bench: { reps: 5, weight: 70.5 } } }, '2026-12-20')
    expect(out.state.lifts.bench.current).toBe(71.25)
    expect(out.state.lifts.bench.next).toBe(72.5)
    const out2 = advance(def, st, rxOf(def, st, 'a', KG), { kind: 'lifting', tops: { bench: { reps: 5, weight: 72.5 } } }, '2026-12-20')
    expect(out2.state.lifts.bench.current).toBe(72.5)
    expect(out2.state.lifts.bench.next).toBe(73.75)
  })

  it('heavier but short (85 x 4) leaves next and misses unchanged', () => {
    const out = run(squatAt80(), squatTop(4, 85))
    expect(out.state.lifts.squat.next).toBe(80)
    expect(out.state.lifts.squat.misses).toBe(1)
    expect(out.state.lifts.squat.last).toEqual({ outcome: 'held', reps: 4 })
  })

  it('lighter (75 x 5) leaves next and misses unchanged', () => {
    const out = run(squatAt80(), squatTop(5, 75))
    expect(out.state.lifts.squat.next).toBe(80)
    expect(out.state.lifts.squat.misses).toBe(1)
    expect(out.state.lifts.squat.last).toEqual({ outcome: 'held', reps: 5 })
  })

  it('a miss keeps next and adds one miss; a later success resets misses to 0', () => {
    let st = stateWith(def, { squat: ls(77.5, 80) })
    st = run(st, squatTop(3, 80)).state
    expect(st.lifts.squat).toEqual({
      current: 80,
      next: 80,
      misses: 1,
      last: { outcome: 'missed', reps: 3 },
    })
    st = run(st, squatTop(2, 80)).state
    expect(st.lifts.squat.misses).toBe(2)
    expect(st.lifts.squat.next).toBe(80)
    st = run(st, squatTop(5, 80)).state
    expect(st.lifts.squat.misses).toBe(0)
    expect(st.lifts.squat.next).toBe(82.5)
  })

  it('missing the triple in C changes nothing', () => {
    const st = stateWith(def, { squat: ls(80, 82.5), bench: ls(60, 61.25) }, 2)
    const rx = rxOf(def, st, 'c', KG)
    const out = advance(
      def,
      st,
      rx,
      { kind: 'lifting', tops: { squat: { reps: 1, weight: 82.5 }, bench: null, row: null } },
      '2026-12-20'
    )
    expect(out.state.lifts).toEqual(st.lifts)
  })

  it('a lift with tops[lift] = null is unchanged', () => {
    const st = squatAt80()
    const out = run(st, { kind: 'lifting', tops: { squat: null } })
    expect(out.state.lifts.squat).toEqual(st.lifts.squat)
  })

  it('a lift missing from tops is unchanged too', () => {
    const st = squatAt80()
    const out = run(st, { kind: 'lifting', tops: {} })
    expect(out.state.lifts.squat).toEqual(st.lifts.squat)
  })
})

describe('lifting runner: short version and the cursor', () => {
  const def = madcow()

  it('short version prescribes only the first lift', () => {
    const rx = prescribe(def, stateWith(def, {}), { variant: 'short', loading: KG })
    expect(rx.variant).toBe('short')
    expect(rx.items.map((i) => (i.kind === 'lift' ? i.lift : i.kind))).toEqual(['squat'])
  })

  it('short version still moves the cursor and leaves the other lifts unchanged', () => {
    const st = stateWith(def, { squat: ls(77.5, 80) })
    const rx = prescribe(def, st, { variant: 'short', loading: KG })
    const out = advance(
      def,
      st,
      rx,
      { kind: 'lifting', tops: { squat: { reps: 5, weight: 80 } } },
      '2026-12-20'
    )
    expect(out.state.cursor).toBe(1)
    expect(out.state.lifts.squat.next).toBe(82.5)
    expect(out.state.lifts.bench).toEqual(st.lifts.bench)
    expect(out.state.lifts.row).toEqual(st.lifts.row)
    expect(out.reasons).toEqual([
      'Back Squat: all 5 at 80 kg. Next time 82.5 kg.',
      'Short session counted. Lifts you skipped keep their weight.',
    ])
  })

  it('cursor 3 is cycle 2, session a', () => {
    const st = stateWith(def, {}, 3)
    expect(nextSessionKey(def, st)).toBe('a')
    expect(prescribe(def, st, { variant: 'full', loading: KG }).cycle).toBe(2)
  })

  it('cursor 0, 1, 2 give a, b, c in cycle 1; cursor 5 is c in cycle 2', () => {
    expect([0, 1, 2, 5].map((c) => nextSessionKey(def, stateWith(def, {}, c)))).toEqual(['a', 'b', 'c', 'c'])
    expect(prescribe(def, stateWith(def, {}, 2), { variant: 'full', loading: KG }).cycle).toBe(1)
    expect(prescribe(def, stateWith(def, {}, 5), { variant: 'full', loading: KG }).cycle).toBe(2)
  })

  it('advance moves the cursor by one and stamps lastSessionOn', () => {
    const st = stateWith(def, {}, 4)
    const out = advance(def, st, rxOf(def, st, 'b', KG), { kind: 'lifting', tops: {} }, '2026-12-24')
    expect(out.state.cursor).toBe(5)
    expect(out.state.lastSessionOn).toBe('2026-12-24')
  })

  it('does not mutate the state it is given', () => {
    const st = stateWith(def, { squat: ls(77.5, 80) })
    const frozen = structuredClone(st)
    advance(def, st, rxOf(def, st, 'a', KG), { kind: 'lifting', tops: { squat: { reps: 5, weight: 80 } } }, '2026-12-20')
    expect(st).toEqual(frozen)
  })
})

describe('lifting runner: prescription details', () => {
  const def = madcow()

  it('names the exercise and carries hard, optional, name and loading', () => {
    const rx = rxOf(def, stateWith(def, {}), 'c', KG)
    expect(lift(rx, 'row').exerciseName).toBe('Barbell Row')
    expect(rx).toMatchObject({
      sessionKey: 'c',
      name: 'C, heavy',
      hard: true,
      optional: false,
      loading: KG,
    })
    expect(rxOf(def, stateWith(def, {}), 'b', KG).hard).toBe(false)
  })

  it('marks only the top set of A as progressing', () => {
    const rx = rxOf(def, stateWith(def, {}), 'a', KG)
    expect(lift(rx, 'squat').sets.map((s) => s.progresses)).toEqual([false, false, false, false, true])
  })

  it('B takes squat from current, with the third set twice', () => {
    const rx = rxOf(def, stateWith(def, { squat: ls(80, 82.5) }), 'b', KG)
    expect(weights(rx, 'squat')).toEqual([40, 50, 60, 60])
  })

  it('throws on an unknown session key', () => {
    expect(() => rxOf(def, stateWith(def, {}), 'zzz', KG)).toThrow(/zzz/)
  })

  it('prescribes an optional session by key without moving the cursor', () => {
    const d = structuredClone(madcow())
    d.optional = [{ ...d.sessions[1], key: 'extra', name: 'Extra' }]
    const st = stateWith(d, {}, 1)
    const rx = prescribe(d, st, { sessionKey: 'extra', variant: 'full', loading: KG })
    expect(rx.optional).toBe(true)
    const out = advance(d, st, rx, { kind: 'lifting', tops: {} }, '2026-12-20')
    expect(out.state.cursor).toBe(1)
    expect(out.state.lastSessionOn).toBe('2026-12-20')
  })
})

describe('lifting runner: why', () => {
  const def = madcow()
  const why = (st: ProgramState, key: string, lf = 'squat') => lift(rxOf(def, st, key, KG), lf).why

  it('first time: Starting weight.', () => {
    expect(why(stateWith(def, {}), 'a')).toBe('Starting weight.')
  })

  it('made and higher on the bar: Up 2.5 kg', () => {
    const st = stateWith(def, { squat: ls(77.5, 80, { last: { outcome: 'made', reps: 5 } }) })
    expect(why(st, 'a')).toBe('Up 2.5 kg: you got all 5 last time.')
  })

  it('made, same on the bar', () => {
    const st = stateWith(def, { bench: ls(60, 61.25, { last: { outcome: 'made', reps: 5 } }) })
    expect(why(st, 'a', 'bench')).toBe('Same on the bar: small steps are adding up.')
  })

  it('missed', () => {
    const st = stateWith(def, { squat: ls(80, 80, { misses: 1, last: { outcome: 'missed', reps: 3 } }) })
    expect(why(st, 'a')).toBe('Same weight: you got 3 of 5 last time.')
  })

  it('held', () => {
    const st = stateWith(def, { squat: ls(80, 80, { last: { outcome: 'held', reps: 5 } }) })
    expect(why(st, 'a')).toBe('Same target as last time.')
  })

  it('a slot with no progressing set explains itself', () => {
    const made = { last: { outcome: 'made' as const, reps: 5 } }
    const missed = { misses: 1, last: { outcome: 'missed' as const, reps: 3 } }
    expect(why(stateWith(def, { squat: ls(77.5, 80, made) }), 'c')).toBe("A heavier try than your last top weight.")
    expect(why(stateWith(def, { squat: ls(80, 80, missed) }), 'c')).toBe('Same target as last time.')
    expect(why(stateWith(def, { squat: ls(80, 82.5) }), 'b')).toBe('Lighter work today.')
  })

  it('day C after a first-ever rough day: the lifts he skipped have no last time', () => {
    let st = stateWith(def, {})
    for (const [key, variant] of [['a', 'short'], ['b', 'full']] as const) {
      const rx = prescribe(def, st, { sessionKey: key, variant, loading: KG })
      const squat = key === 'a' ? { reps: 5, weight: lift(rx, 'squat').sets.at(-1)!.weight } : null
      st = advance(def, st, rx, { kind: 'lifting', tops: { squat } }, '2026-12-20').state
    }
    expect(nextSessionKey(def, st)).toBe('c')
    expect(why(st, 'c', 'squat')).toBe('A heavier try than your last top weight.')
    expect(why(st, 'c', 'bench')).toBe('Starting weight.')
    expect(why(st, 'c', 'row')).toBe('Starting weight.')
  })
})

describe('lifting runner: reasons', () => {
  const def = madcow()
  const st0 = () =>
    stateWith(def, { squat: ls(77.5, 80), bench: ls(57.5, 60), row: ls(60, 62.5) })
  const reasons = (tops: Record<string, { reps: number; weight: number } | null>, key = 'a', st = st0()) =>
    advance(def, st, rxOf(def, st, key, KG), { kind: 'lifting', tops }, '2026-12-20').reasons

  it('made with a rise, made without one, missed, held and not done, in session order', () => {
    expect(
      reasons({ squat: { reps: 6, weight: 80 }, bench: { reps: 5, weight: 60 }, row: { reps: 3, weight: 62.5 } })
    ).toEqual([
      'Back Squat: all 5 at 80 kg. Next time 82.5 kg.',
      'Bench Press: all 5 at 60 kg. Still 60 kg on the bar next time: small steps are adding up.',
      'Barbell Row: 3 of 5 at 62.5 kg. Same weight next time.',
    ])
    expect(reasons({ squat: { reps: 5, weight: 75 }, bench: null })).toEqual([
      'Back Squat: 5 at 75 kg, planned 80 kg. The target stays at 80 kg.',
      'Bench Press: top set not done. The target stays at 60 kg.',
      'Barbell Row: top set not done. The target stays at 62.5 kg.',
    ])
  })

  it('a heavy-day session gives the heavy-day reason', () => {
    expect(reasons({ squat: { reps: 3, weight: 82.5 } }, 'c')).toEqual([
      'Heavy day done. These weights do not change your targets.',
    ])
  })

  it('a session with no progressing lift and no heavy flag gives the plain reason (short B)', () => {
    const st = st0()
    const rx = prescribe(def, st, { sessionKey: 'b', variant: 'short', loading: KG })
    // short B is squat only, from current: no progressing set, not heavy
    expect(advance(def, st, rx, { kind: 'lifting', tops: {} }, '2026-12-20').reasons).toEqual([
      'Session done. These weights do not change your targets.',
      'Short session counted. Lifts you skipped keep their weight.',
    ])
  })
})

describe('lifting runner: his plates', () => {
  const def = madcow()
  const PLATES: Loading = { kind: 'plates' as const, plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: {}, defaultBar: 20 }

  it('heavy day: the try is one loadable jump above today even when both round alike (82.5)', () => {
    // 77.5 and 80 both round to 80 on his plates; the try must still go up to 82.5
    const st = stateWith(def, { squat: ls(77.5, 80) }, 2)
    expect(weights(rxOf(def, st, 'c', PLATES), 'squat')[4]).toBe(82.5)
  })

  it('an old stored prescription (loading as JSON from the database) advances as before', () => {
    const st = stateWith(def, { squat: ls(77.5, 80, { misses: 1 }) })
    const stored = JSON.parse(
      JSON.stringify({
        sessionKey: 'a',
        name: 'Day A',
        cycle: 1,
        variant: 'full',
        hard: false,
        optional: false,
        loading: { step: 2.5, min: 20 },
        items: [
          {
            kind: 'lift',
            lift: 'squat',
            exerciseName: 'Back Squat',
            why: 'x',
            sets: [{ reps: 5, weight: 80, progresses: true }],
          },
        ],
      })
    ) as ReturnType<typeof prescribe>
    const out = advance(def, st, stored, { kind: 'lifting', tops: { squat: { reps: 5, weight: 80 } } }, '2026-12-20')
    expect(out.state.lifts.squat).toMatchObject({ current: 80, next: 82.5 })
    expect(out.reasons[0]).toContain('Next time 82.5 kg')
  })

  // 77.5 is loadable on a 15 kg bar but not on a 20 kg one (it rounds to 80), so a
  // lift that loses its own key falls back to the default bar and shows the wrong weight.
  describe('each lift on its own bar', () => {
    const BARS: Loading = { kind: 'plates', plates: [{ kg: 1.25, perSide: 2 }, { kg: 5, perSide: 1 }, { kg: 10, perSide: 1 }, { kg: 15, perSide: 2 }, { kg: 20, perSide: 1 }], bars: { press: 15 }, defaultBar: 20 }
    const d = structuredClone(madcow())
    d.lifts.press.step = 2.5
    d.lifts.deadlift.step = 2.5

    it('a set weight: press 77.5, deadlift 80 from the same state', () => {
      const st = stateWith(d, { press: ls(77.5, 77.5), deadlift: ls(77.5, 77.5) })
      const rx = rxOf(d, st, 'b', BARS)
      expect(weights(rx, 'press').at(-1)).toBe(77.5)
      expect(weights(rx, 'deadlift').at(-1)).toBe(80)
    })

    it('why: the rise is counted on that lift\'s bar', () => {
      const made = { last: { outcome: 'made' as const, reps: 5 } }
      const st = stateWith(d, { press: ls(75, 77.5, made), deadlift: ls(75, 77.5, made) })
      const rx = rxOf(d, st, 'b', BARS)
      expect(lift(rx, 'press').why).toBe('Up 2.5 kg: you got all 5 last time.')
      expect(lift(rx, 'deadlift').why).toBe('Up 5 kg: you got all 5 last time.')
    })

    it('advance: the next-time weight is shown on that lift\'s bar', () => {
      const st = stateWith(d, { press: ls(75, 75), deadlift: ls(75, 75) })
      const rx = rxOf(d, st, 'b', BARS)
      const top = (w: number) => ({ reps: 5, weight: w })
      const out = advance(d, st, rx, { kind: 'lifting', tops: { press: top(75), deadlift: top(75) } }, '2026-12-20')
      expect(out.reasons.find((r) => r.startsWith('Overhead Press'))).toContain('Next time 77.5 kg')
      expect(out.reasons.find((r) => r.startsWith('Deadlift'))).toContain('Next time 80 kg')
    })
  })
})
