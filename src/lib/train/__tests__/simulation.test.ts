import { describe, it, expect } from 'vitest'
import { getProgram } from '../catalogue'
import { start, prescribe, advance, nextSessionKey } from '../runner'
import { clearDays, applyTimeOff, restartOffer, restartInputs, dropOffers, applyDrop } from '../time-off'
import { seeded } from './seeded-random'
import type { Loading } from '../loading'
import type { Prescription, ProgramDefinition, ProgramState, SessionResult, StartInputs } from '../format'

const LOADING: Loading = { step: 2.5, min: 20 }
const BEHAVIOURS = ['perfect', 'patchy', 'repeated misses', '4-week break', 'rough days'] as const
type Behaviour = (typeof BEHAVIOURS)[number]

type Entry = {
  on: string
  key: string
  rx: Prescription
  result: SessionResult
  reasons: string[]
  before: ProgramState // after time off, restart and drops, just before prescribing
  after: ProgramState
  restarted: boolean
  dropped: string[]
  slowReason: string | null
  weeksAway: number
}

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const round1 = (n: number) => Math.round(n * 10) / 10

function startInputs(def: ProgramDefinition): StartInputs {
  return def.domain === 'rower'
    ? { bests: {}, rowed: [{ meters: 5000, seconds: 1190 }, { meters: 10000, seconds: 2476.9 }] }
    : { bests: { squat: 100, bench: 70, row: 70, press: 45, deadlift: 120 }, rowed: [] }
}

function simulate(
  def: ProgramDefinition,
  behaviour: Behaviour,
  seed: number,
  opts: { declineDrops?: boolean } = {}
): Entry[] {
  const rand = seeded(seed)
  const rower = def.domain === 'rower'
  const days = rower ? [0, 3] : [0, 2, 4]
  let state = start(def, startInputs(def))
  const log: Entry[] = []
  let shift = 0

  for (let week = 0; week < 12; week++) {
    if (behaviour === '4-week break' && week === 6) shift += 28
    for (const offset of days) {
      const on = addDays('2026-09-07', week * 7 + offset + shift)
      const weeksAway = Math.floor(clearDays(state.lastSessionOn, on) / 7)

      const timed = applyTimeOff(def, state, on)
      state = timed.state
      let restarted = false
      const offer = restartOffer(def, state, on)
      if (offer) {
        state = start(def, restartInputs(def, state, offer.fraction))
        restarted = true
      }
      const dropped: string[] = []
      if (behaviour !== 'perfect' && !opts.declineDrops) {
        for (const d of dropOffers(def, state)) {
          state = applyDrop(def, state, d.lift)
          dropped.push(d.lift)
        }
      }
      const before = structuredClone(state)

      const short = (behaviour === 'rough days' && rand() < 0.4) || (behaviour === 'patchy' && rand() < 0.1)
      const useOptional = rower && (behaviour === 'patchy' || behaviour === 'rough days') && rand() < 0.25
      const rx = prescribe(def, state, {
        sessionKey: useOptional ? def.optional.find((o) => !o.hard)!.key : undefined,
        variant: short ? 'short' : 'full',
        loading: LOADING,
      })
      const result = resultFor(rx, behaviour, rand, rower)
      const out = advance(def, state, rx, result, on)
      state = out.state
      log.push({
        on,
        key: rx.sessionKey,
        rx,
        result,
        reasons: out.reasons,
        before,
        after: structuredClone(state),
        restarted,
        dropped,
        slowReason: timed.reason,
        weeksAway,
      })
    }
  }
  return log
}

function resultFor(rx: Prescription, behaviour: Behaviour, rand: () => number, rower: boolean): SessionResult {
  if (rower) {
    const item = rx.items.find((i) => i.kind === 'intervals')
    if (rx.variant === 'short' || rx.optional || !item || item.kind !== 'intervals') return { kind: 'untimed' }
    if (behaviour === 'perfect') return { kind: 'intervals', avgPace: round1(item.targetPace - 0.3), finished: true }
    const finished = behaviour === 'repeated misses' ? rand() < 0.4 : rand() < 0.8
    const noise = round1((rand() - 0.5) * 3)
    return { kind: 'intervals', avgPace: finished ? round1(item.targetPace + noise) : null, finished }
  }
  const tops: Record<string, { reps: number; weight: number } | null> = {}
  for (const item of rx.items) {
    if (item.kind !== 'lift') continue
    const top = item.sets.find((s) => s.progresses)
    if (!top) {
      tops[item.lift] = null
      continue
    }
    const made = { reps: top.reps, weight: top.weight }
    const r = rand()
    if (behaviour === 'perfect' || behaviour === '4-week break' || behaviour === 'rough days') tops[item.lift] = made
    else if (behaviour === 'repeated misses') tops[item.lift] = item.lift === 'squat' ? { reps: 3, weight: top.weight } : made
    else if (r < 0.6) tops[item.lift] = made
    else if (r < 0.75) tops[item.lift] = { reps: top.reps - 1, weight: top.weight }
    else if (r < 0.85) tops[item.lift] = null
    else if (r < 0.93) tops[item.lift] = { reps: top.reps, weight: top.weight - 2.5 }
    else tops[item.lift] = { reps: top.reps - 2, weight: top.weight + 2.5 }
  }
  return { kind: 'lifting', tops }
}

const SEEDS = [1, 7, 42]
/** Whether the seed changes the run. Lifting only draws random numbers when patchy or on rough days; the rower whenever results can vary. */
const usesRandom = (key: string, behaviour: Behaviour) =>
  behaviour === 'patchy' || behaviour === 'rough days' || (key === 'pete-plan' && behaviour !== 'perfect')
const CASES = ['madcow-5x5', 'pete-plan'].flatMap((key) =>
  BEHAVIOURS.flatMap((behaviour) =>
    (usesRandom(key, behaviour) ? SEEDS : [1]).map((seed) => ({ key, behaviour, seed }))
  )
)

const clean = (s: string) => s.length > 0 && !/NaN|undefined|null/.test(s)
const onLoadable = (w: number) => Math.abs(w / LOADING.step - Math.round(w / LOADING.step)) < 1e-9 && w >= LOADING.min

/** Did this lift's progressing top set get made, as advanceLifting judges it? */
function topMade(e: Entry, lift: string): boolean {
  if (e.result.kind !== 'lifting') return false
  const item = e.rx.items.find((i) => i.kind === 'lift' && i.lift === lift)
  const top = item?.kind === 'lift' ? item.sets.find((s) => s.progresses) : undefined
  const done = e.result.tops[lift]
  return !!top && !!done && done.reps >= top.reps && done.weight >= top.weight
}

describe.each(['madcow-5x5', 'pete-plan'])('determinism: %s', (key) => {
  it.each(BEHAVIOURS)('gives deep-equal output when run twice (%s)', (behaviour) => {
    const def = getProgram(key)!
    expect(simulate(def, behaviour, 7)).toEqual(simulate(def, behaviour, 7))
  })
})

describe.each(CASES)('simulation: $key, $behaviour, seed $seed', ({ key, behaviour, seed }) => {
  const def = getProgram(key)!
  const log = simulate(def, behaviour, seed)

  it('runs all 12 weeks', () => {
    expect(log).toHaveLength(def.coreDaysPerWeek === 3 ? 36 : 24)
  })

  it('every reason and why is a clean, non-empty sentence', () => {
    for (const e of log) {
      for (const r of e.reasons) expect(clean(r), r).toBe(true)
      for (const item of e.rx.items) expect(clean(item.why), item.why).toBe(true)
      if (e.slowReason !== null) expect(clean(e.slowReason), e.slowReason).toBe(true)
    }
  })

  it('every session is the next one in the queue, and the cursor never falls or jumps', () => {
    let expectedKey = def.sessions[0].key
    for (const e of log) {
      if (e.restarted) {
        expect(e.before.cursor).toBe(0)
        expectedKey = def.sessions[0].key
      }
      if (!e.rx.optional) expect(e.key).toBe(expectedKey)
      const step = e.after.cursor - e.before.cursor
      expect(step === 0 || step === 1).toBe(true)
      if (step === 1) expectedKey = def.sessions[e.after.cursor % def.sessions.length].key
      expect(nextSessionKey(def, e.after)).toBe(expectedKey)
    }
  })
})

describe.each(CASES.filter((c) => c.key === 'madcow-5x5'))('lifting invariants: $behaviour, seed $seed', ({ key, behaviour, seed }) => {
  const def = getProgram(key)!
  const log = simulate(def, behaviour, seed)

  it('counts every lifting session, short or full, as one step in the queue', () => {
    for (const e of log) expect(e.after.cursor - e.before.cursor).toBe(1)
  })

  it('next never rises after a session that did not make the top set', () => {
    for (const e of log) {
      for (const lift of Object.keys(def.lifts)) {
        const rose = e.after.lifts[lift].next > e.before.lifts[lift].next + 1e-9
        if (rose) expect(topMade(e, lift), `${e.on} ${e.key} ${lift}`).toBe(true)
      }
    }
  })

  it('a lift that was not trained keeps both of its weights', () => {
    for (const e of log) {
      for (const lift of Object.keys(def.lifts)) {
        const progressed = e.rx.items.some((i) => i.kind === 'lift' && i.lift === lift && i.sets.some((s) => s.progresses))
        if (!progressed) expect(e.after.lifts[lift]).toEqual(e.before.lifts[lift])
      }
    }
  })

  it('shown weights are multiples of the loading step and never under the bar', () => {
    for (const e of log) {
      for (const item of e.rx.items) {
        if (item.kind !== 'lift') continue
        for (const s of item.sets) expect(onLoadable(s.weight), `${e.on} ${item.lift} ${s.weight}`).toBe(true)
      }
    }
  })

  it('a lift shown top weight never rises unless its last top set was made', () => {
    const shown: Record<string, number> = {}
    const lastMade: Record<string, boolean> = {}
    for (const e of log) {
      if (e.restarted || e.dropped.length > 0) {
        for (const k of Object.keys(shown)) delete shown[k]
      }
      for (const item of e.rx.items) {
        if (item.kind !== 'lift') continue
        const top = item.sets.find((s) => s.progresses)
        if (!top) continue
        const was = shown[item.lift]
        if (was !== undefined && top.weight > was) expect(lastMade[item.lift], `${e.on} ${item.lift}`).toBe(true)
        shown[item.lift] = top.weight
        lastMade[item.lift] = topMade(e, item.lift)
      }
    }
  })

  it('a drop is only taken at zero misses and marks the lift as dropped', () => {
    for (const e of log) {
      for (const lift of e.dropped) {
        expect(e.before.lifts[lift].misses).toBe(0)
        expect(e.before.lifts[lift].last?.outcome).toBe('dropped')
      }
    }
  })
})

describe('lifting scenarios', () => {
  const madcow = getProgram('madcow-5x5')!

  it('repeated squat misses end in a drop to 80% that is then taken', () => {
    const log = simulate(madcow, 'repeated misses', 1)
    const drop = log.find((e) => e.dropped.includes('squat'))!
    expect(drop).toBeDefined()
    expect(drop.before.lifts.squat.next).toBeCloseTo(
      0.8 * log[log.indexOf(drop) - 1].after.lifts.squat.next,
      9
    )
  })

  // Patchy runs are not expected to reach a drop: a miss is followed by a success too often to reach three in a row.
  it('every repeated-misses run ends in at least one drop', () => {
    for (const seed of SEEDS) {
      expect(simulate(madcow, 'repeated misses', seed).some((e) => e.dropped.length > 0)).toBe(true)
    }
  })

  it('when drops are declined, misses go past 3 and the offer stays', () => {
    const log = simulate(madcow, 'repeated misses', 1, { declineDrops: true })
    expect(log.some((e) => e.dropped.length > 0)).toBe(false)
    const last = log[log.length - 1].after
    expect(last.lifts.squat.misses).toBeGreaterThan(3)
    expect(dropOffers(madcow, last).map((o) => o.lift)).toEqual(['squat'])
    expect(Math.max(...log.map((e) => e.after.lifts.squat.misses))).toBe(last.lifts.squat.misses)
  })

  it('perfect lifting never meets a drop', () => {
    expect(simulate(madcow, 'perfect', 1).some((e) => e.dropped.length > 0)).toBe(false)
  })

  it('a 4-week break restarts once at 90% of the old next weights', () => {
    const log = simulate(madcow, '4-week break', 1)
    const restarts = log.filter((e) => e.restarted)
    expect(restarts).toHaveLength(1)
    const i = log.indexOf(restarts[0])
    for (const lift of Object.keys(madcow.lifts)) {
      expect(restarts[0].before.lifts[lift].next).toBeCloseTo(0.9 * log[i - 1].after.lifts[lift].next, 9)
    }
    expect(restarts[0].before.cursor).toBe(0)
  })
})

describe('rower invariants', () => {
  const pete = getProgram('pete-plan', 1)!
  const rowerCases = CASES.filter((c) => c.key === 'pete-plan')

  it.each(rowerCases)('$behaviour, seed $seed: cursor moves only on a finished, full, core session', ({ behaviour, seed }) => {
    for (const e of simulate(pete, behaviour, seed)) {
      const finished = e.result.kind === 'intervals' && e.result.finished
      const counts = e.rx.variant === 'full' && !e.rx.optional && finished
      expect(e.after.cursor - e.before.cursor).toBe(counts ? 1 : 0)
      if (!counts) expect(e.after.paces).toEqual(e.before.paces)
    }
  })

  it.each(rowerCases)('$behaviour, seed $seed: paces stay rounded to 0.1 and positive', ({ behaviour, seed }) => {
    for (const e of simulate(pete, behaviour, seed)) {
      for (const p of Object.values(e.after.paces)) {
        expect(p).toBeGreaterThan(0)
        expect(round1(p)).toBe(p)
      }
    }
  })

  it.each(rowerCases)('$behaviour, seed $seed: an unfinished or short session never changes a stored pace', ({ behaviour, seed }) => {
    for (const e of simulate(pete, behaviour, seed)) {
      const unfinished = e.result.kind === 'intervals' && !e.result.finished
      if (unfinished || e.rx.variant === 'short') expect(e.after.paces).toEqual(e.before.paces)
    }
  })

  it.each(rowerCases)('$behaviour, seed $seed: time off moves only on full weeks away', ({ behaviour, seed }) => {
    const log = simulate(pete, behaviour, seed)
    log.forEach((e, i) => {
      if (i === 0) return
      const prev = log[i - 1].after.paces
      expect(Object.keys(e.before.paces).sort()).toEqual(Object.keys(prev).sort())
      for (const [k, p] of Object.entries(e.before.paces)) expect(p).toBeCloseTo(prev[k] + e.weeksAway, 9)
      expect(e.slowReason === null).toBe(e.weeksAway === 0)
    })
  })

  it('there are unfinished and short sessions to check in the rough runs', () => {
    const log = simulate(pete, 'rough days', 7).concat(simulate(pete, 'repeated misses', 7))
    expect(log.some((e) => e.rx.variant === 'short')).toBe(true)
    expect(log.some((e) => e.result.kind === 'intervals' && !e.result.finished)).toBe(true)
  })

  // Last session 15 Oct 2026 (week 5, day 3); next 16 Nov 2026: 32 days later, 31 clear, 4 full weeks.
  it('a 4-week break makes every stored pace exactly 4.0 s slower and never offers a restart', () => {
    const log = simulate(pete, '4-week break', 1)
    const i = log.findIndex((e) => e.on === '2026-11-16')
    expect(log[i - 1].on).toBe('2026-10-15')
    const stored = log[i - 1].after.paces
    expect(Object.keys(stored).length).toBeGreaterThan(0)
    expect(Object.keys(log[i].before.paces).sort()).toEqual(Object.keys(stored).sort())
    for (const [k, p] of Object.entries(stored)) expect(log[i].before.paces[k]).toBeCloseTo(p + 4, 9)
    expect(log[i].weeksAway).toBe(4)
    expect(log[i].slowReason).toBe('4 full weeks away, so targets are 4.0 s per 500 m slower.')
    expect(log.some((e) => e.restarted)).toBe(false)
  })
})
