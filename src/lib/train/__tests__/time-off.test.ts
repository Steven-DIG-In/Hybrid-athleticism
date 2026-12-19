import { describe, it, expect } from 'vitest'
import { getProgram } from '../catalogue'
import { start, prescribe, advance } from '../runner'
import { clearDays, applyTimeOff, restartOffer, restartInputs, dropOffers, applyDrop } from '../time-off'
import type { Loading } from '../loading'
import type { ProgramState, RowedPiece } from '../format'

const madcow = () => getProgram('madcow-5x5')!
const pete = () => getProgram('pete-plan', 1)!
const LOADING: Loading = { step: 2.5, min: 20 }
const fiveK: RowedPiece = { meters: 5000, seconds: 1190 }
const tenK: RowedPiece = { meters: 10000, seconds: 2476.9 }

const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === 'object') {
    Object.values(o).forEach(deepFreeze)
    Object.freeze(o)
  }
  return o
}

const rowerState = (lastSessionOn: string | null): ProgramState => ({
  ...start(pete(), { bests: {}, rowed: [fiveK, tenK] }),
  paces: { 'w1-speed': 120, 'w1-endurance': 125.5 },
  lastSessionOn,
})

const BESTS = { squat: 100, bench: 70, row: 70, press: 45, deadlift: 120 }
const liftState = (lastSessionOn: string | null, squat = { current: 97.5, next: 100 }): ProgramState => {
  const s = start(madcow(), { bests: BESTS, rowed: [] })
  return {
    ...s,
    cursor: 4,
    lastSessionOn,
    lifts: { ...s.lifts, squat: { ...squat, misses: 0, last: null } },
  }
}

describe('clearDays', () => {
  it('is 0 with no session, the same day, the next day, or a session in the future', () => {
    expect(clearDays(null, '2026-11-08')).toBe(0)
    expect(clearDays('2026-11-08', '2026-11-08')).toBe(0)
    expect(clearDays('2026-11-07', '2026-11-08')).toBe(0)
    expect(clearDays('2026-11-09', '2026-11-08')).toBe(0)
  })
  it('counts only days strictly between', () => {
    expect(clearDays('2026-11-01', '2026-11-08')).toBe(6)
    expect(clearDays('2026-11-01', '2026-11-09')).toBe(7)
    expect(clearDays('2026-11-01', '2026-11-16')).toBe(14)
  })
  it('is not shifted by the clocks changing (25 Oct 2026 in Europe, 8 Mar 2026 in the US)', () => {
    expect(clearDays('2026-10-24', '2026-10-26')).toBe(1)
    expect(clearDays('2026-10-20', '2026-10-30')).toBe(9)
    expect(clearDays('2026-03-07', '2026-03-10')).toBe(2)
  })
  it('works across a year end and a leap day', () => {
    expect(clearDays('2026-12-30', '2027-01-02')).toBe(2)
    expect(clearDays('2027-12-31', '2028-01-01')).toBe(0)
    expect(clearDays('2028-02-27', '2028-03-01')).toBe(2)
  })
})

describe('applyTimeOff: slower (rower)', () => {
  it('changes nothing 7 days after the last session (6 clear days)', () => {
    const st = rowerState('2026-11-01')
    const out = applyTimeOff(pete(), st, '2026-11-08')
    expect(out.state).toEqual(st)
    expect(out.reason).toBeNull()
  })
  it('adds 1.0 s to every stored pace 8 days after, and says so', () => {
    const out = applyTimeOff(pete(), rowerState('2026-11-01'), '2026-11-09')
    expect(out.state.paces).toEqual({ 'w1-speed': 121, 'w1-endurance': 126.5 })
    expect(out.reason).toBe('1 full week away, so targets are 1.0 s per 500 m slower.')
  })
  it('adds 2.0 s 15 days after', () => {
    const out = applyTimeOff(pete(), rowerState('2026-11-01'), '2026-11-16')
    expect(out.state.paces).toEqual({ 'w1-speed': 122, 'w1-endurance': 127.5 })
    expect(out.reason).toBe('2 full weeks away, so targets are 2.0 s per 500 m slower.')
  })
  it('does not count a part week (14 days after is still one week)', () => {
    const out = applyTimeOff(pete(), rowerState('2026-11-01'), '2026-11-15')
    expect(out.state.paces['w1-speed']).toBe(121)
  })
  it('slows rowed pieces by the same pace: 1 s per 500 m is 10 s over 5 km', () => {
    const out = applyTimeOff(pete(), rowerState('2026-11-01'), '2026-11-09')
    expect(out.state.rowed[0]).toEqual({ meters: 5000, seconds: 1200 })
    expect(out.state.rowed[1].seconds).toBeCloseTo(2496.9, 6)
  })
  it('keeps paces rounded to 0.1', () => {
    const st = { ...rowerState('2026-11-01'), paces: { 'w1-speed': 120.3 } }
    const out = applyTimeOff(pete(), st, '2026-11-16')
    expect(out.state.paces['w1-speed']).toBe(122.3)
  })
  it('does not touch the cursor or last session date, and does not mutate its input', () => {
    const st = deepFreeze(rowerState('2026-11-01'))
    const out = applyTimeOff(pete(), st, '2026-11-16')
    expect(out.state.cursor).toBe(st.cursor)
    expect(out.state.lastSessionOn).toBe('2026-11-01')
  })
  it('does nothing with no session yet', () => {
    const out = applyTimeOff(pete(), rowerState(null), '2026-11-16')
    expect(out.reason).toBeNull()
  })
  it('does not compound: once a session is logged today, calling again changes nothing', () => {
    const slowed = applyTimeOff(pete(), rowerState('2026-11-01'), '2026-11-16').state
    const afterSession = { ...slowed, lastSessionOn: '2026-11-16' }
    const again = applyTimeOff(pete(), afterSession, '2026-11-16')
    expect(again.state).toEqual(afterSession)
    expect(again.reason).toBeNull()
  })
})

describe('applyTimeOff: derived from stored state', () => {
  it('two calls from the same stored state give equal results, so nothing compounds', () => {
    const stored = deepFreeze(rowerState('2026-11-01'))
    expect(applyTimeOff(pete(), stored, '2026-11-16')).toEqual(applyTimeOff(pete(), stored, '2026-11-16'))
    expect(applyTimeOff(pete(), stored, '2026-11-16').state.paces['w1-speed']).toBe(122)
  })
})

describe('bad dates', () => {
  it.each(['', '2026-13-01', '2026-02-30'])('throws an error naming %j', (bad) => {
    const named = new RegExp(`invalid date "${bad}"`)
    expect(() => clearDays('2026-11-01', bad)).toThrow(named)
    expect(() => clearDays(bad, '2026-11-01')).toThrow(named)
    expect(() => applyTimeOff(pete(), rowerState('2026-11-01'), bad)).toThrow(named)
    expect(() => restartOffer(madcow(), liftState('2026-11-01'), bad)).toThrow(named)
  })
})

describe('applyTimeOff: offer-restart (strength)', () => {
  it('leaves the state alone however long the break', () => {
    const st = liftState('2026-01-01')
    const out = applyTimeOff(madcow(), st, '2026-11-01')
    expect(out.state).toEqual(st)
    expect(out.reason).toBeNull()
  })
})

describe('restartOffer', () => {
  it('is null at 20 days and offers 90% at 21 days', () => {
    expect(restartOffer(madcow(), liftState('2026-11-01'), '2026-11-21')).toBeNull()
    expect(restartOffer(madcow(), liftState('2026-11-01'), '2026-11-22')).toEqual({
      days: 21,
      fraction: 0.9,
    })
  })
  it('reports days since the last session, not clear days', () => {
    expect(restartOffer(madcow(), liftState('2026-11-01'), '2026-12-01')?.days).toBe(30)
  })
  it('is null with no session yet, or a session in the future', () => {
    expect(restartOffer(madcow(), liftState(null), '2026-12-01')).toBeNull()
    expect(restartOffer(madcow(), liftState('2026-12-05'), '2026-12-01')).toBeNull()
  })
  it('is null for a program that slows targets instead', () => {
    expect(restartOffer(pete(), rowerState('2026-01-01'), '2026-12-01')).toBeNull()
  })
})

describe('restartInputs', () => {
  it('makes start() open at the fraction of next: next 100 at 0.9 gives 90 and cursor 0', () => {
    const st = liftState('2026-11-01')
    const again = start(madcow(), restartInputs(madcow(), st, 0.9))
    expect(again.lifts.squat.next).toBeCloseTo(90, 9)
    expect(again.lifts.squat.current).toBeCloseTo(90, 9)
    expect(again.lifts.squat.misses).toBe(0)
    expect(again.lifts.squat.last).toBeNull()
    expect(again.lifts.bench.next).toBeCloseTo(st.lifts.bench.next * 0.9, 9)
    expect(again.cursor).toBe(0)
    expect(again.lastSessionOn).toBeNull()
  })
  it('keeps the rowed pieces as a copy', () => {
    const st = { ...liftState('2026-11-01'), rowed: [fiveK] }
    const inputs = restartInputs(madcow(), st, 0.9)
    expect(inputs.rowed).toEqual([fiveK])
    expect(inputs.rowed).not.toBe(st.rowed)
  })
  it('ignores the fraction for a rower: stored paces are dropped, rowed pieces kept', () => {
    const again = start(pete(), restartInputs(pete(), rowerState('2026-11-01'), 0.9))
    expect(again.paces).toEqual({})
    expect(again.rowed).toEqual([fiveK, tenK])
  })
})

const withMisses = (misses: number, lift = 'squat'): ProgramState => {
  const st = liftState('2026-11-01')
  st.lifts[lift] = { current: 100, next: 100, misses, last: { outcome: 'missed', reps: 3 } }
  return st
}

describe('dropOffers and applyDrop', () => {
  it('offers one lift after three misses: 100 to 80', () => {
    expect(dropOffers(madcow(), withMisses(3))).toEqual([{ lift: 'squat', from: 100, to: 80 }])
  })
  it('offers nothing after two misses, and still offers after four', () => {
    expect(dropOffers(madcow(), withMisses(2))).toEqual([])
    expect(dropOffers(madcow(), withMisses(4))).toHaveLength(1)
  })
  it('offers nothing for a program with no drop rule', () => {
    expect(dropOffers(pete(), rowerState('2026-11-01'))).toEqual([])
  })
  it('ignores lifts the program does not have', () => {
    const st = withMisses(0)
    st.lifts.curl = { current: 20, next: 20, misses: 9, last: null }
    expect(dropOffers(madcow(), st)).toEqual([])
  })
  it('lists several lifts in program order', () => {
    const st = withMisses(3, 'deadlift')
    st.lifts.squat = { current: 100, next: 100, misses: 3, last: null }
    expect(dropOffers(madcow(), st).map((o) => o.lift)).toEqual(['squat', 'deadlift'])
  })
  it('applyDrop sets current and next to 80% of next, clears misses and marks it dropped', () => {
    const st = deepFreeze(withMisses(3))
    const out = applyDrop(madcow(), st, 'squat')
    expect(out.lifts.squat).toEqual({ current: 80, next: 80, misses: 0, last: { outcome: 'dropped', reps: 3 } })
    expect(out.lifts.bench).toEqual(st.lifts.bench)
    expect(dropOffers(madcow(), out)).toEqual([])
  })
  it('applyDrop drops from next, not current', () => {
    const st = withMisses(3)
    st.lifts.squat = { current: 95, next: 100, misses: 3, last: null }
    const out = applyDrop(madcow(), st, 'squat')
    expect(out.lifts.squat).toMatchObject({ current: 80, next: 80, last: { outcome: 'dropped', reps: 0 } })
  })
  it('applyDrop throws when no drop is on offer', () => {
    expect(() => applyDrop(madcow(), withMisses(2), 'squat')).toThrow()
    expect(() => applyDrop(pete(), rowerState('2026-11-01'), 'squat')).toThrow()
  })
  it('the next prescription says why the weight fell', () => {
    const out = applyDrop(madcow(), withMisses(3), 'squat')
    const rx = prescribe(madcow(), { ...out, cursor: 0 }, { variant: 'full', loading: LOADING })
    const squat = rx.items.find((i) => i.kind === 'lift' && i.lift === 'squat')
    expect(squat?.why).toBe('Dropped after three misses. Build back from here.')
  })
  it('writes the number from the definition in words', () => {
    const def = structuredClone(madcow())
    def.dropOffer = { afterMisses: 2, fraction: 0.2 }
    const out = applyDrop(def, withMisses(2), 'squat')
    const rx = prescribe(def, { ...out, cursor: 0 }, { variant: 'full', loading: LOADING })
    const squat = rx.items.find((i) => i.kind === 'lift' && i.lift === 'squat')
    expect(squat?.why).toBe('Dropped after two misses. Build back from here.')
  })
})

describe('drop, then heavy day, then a made top set', () => {
  const squatItem = (rx: ReturnType<typeof prescribe>) => {
    const item = rx.items.find((i) => i.kind === 'lift' && i.lift === 'squat')
    if (!item || item.kind !== 'lift') throw new Error('no squat')
    return item
  }

  it('shows 80 on day C with an honest reason, then rises to 82.5 after a made day A', () => {
    const dropped = applyDrop(madcow(), withMisses(3), 'squat')
    const dayC = prescribe(madcow(), { ...dropped, cursor: 2 }, { variant: 'full', loading: LOADING })
    const triple = squatItem(dayC).sets.find((s) => s.reps === 3)
    expect(triple?.weight).toBe(80)
    expect(squatItem(dayC).why).toBe('At your new, lower target.')

    const afterC = advance(
      madcow(),
      { ...dropped, cursor: 2 },
      dayC,
      { kind: 'lifting', tops: { squat: null, bench: null, row: null } },
      '2026-11-10'
    ).state
    expect(afterC.lifts.squat).toMatchObject({ current: 80, next: 80 })

    const dayA = prescribe(madcow(), { ...afterC, cursor: 3 }, { variant: 'full', loading: LOADING })
    expect(squatItem(dayA).sets.at(-1)).toEqual({ reps: 5, weight: 80, progresses: true })
    const made = advance(
      madcow(),
      { ...afterC, cursor: 3 },
      dayA,
      { kind: 'lifting', tops: { squat: { reps: 5, weight: 80 }, bench: null, row: null } },
      '2026-11-12'
    ).state
    expect(made.lifts.squat).toMatchObject({ current: 80, next: 82.5, misses: 0 })
    const nextA = prescribe(madcow(), { ...made, cursor: 6 }, { variant: 'full', loading: LOADING })
    expect(squatItem(nextA).sets.at(-1)?.weight).toBe(82.5)
    expect(squatItem(nextA).why).toBe('Up 2.5 kg: you got all 5 last time.')
  })
})

describe('restartInputs and the target 5K', () => {
  const base = liftState('2026-12-01')
  it('keeps the target 5K', () => {
    expect(restartInputs(madcow(), { ...base, targetFiveK: 1680 }, 0.9).targetFiveK).toBe(1680)
  })
  it('has none when there was none', () => {
    expect('targetFiveK' in restartInputs(madcow(), base, 0.9)).toBe(false)
  })
})
