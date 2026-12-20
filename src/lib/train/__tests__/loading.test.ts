import { describe, it, expect } from 'vitest'
import {
  roundToLoadable,
  loadableTotals,
  nextLoadable,
  maxLoadable,
  platesText,
  inputStep,
  isPlates,
  type PlateLoading,
} from '../loading'

const lb = { step: 5, min: 0 }
const kg = { step: 2.5, min: 20 }
const ramp = [0.5, 0.625, 0.75, 0.875, 1]

describe('roundToLoadable', () => {
  it('reproduces the published Madcow squat tables', () => {
    expect(ramp.map((f) => roundToLoadable(280 * f, lb))).toEqual([140, 175, 210, 245, 280])
    expect(ramp.map((f) => roundToLoadable(285 * f, lb))).toEqual([140, 180, 215, 250, 285])
  })
  it('sends ties down', () => {
    expect(roundToLoadable(61.25, kg)).toBe(60)
    expect(roundToLoadable(62.5, kg)).toBe(62.5)
    expect(roundToLoadable(63.75, kg)).toBe(62.5)
  })
  it('sends floating-point near-ties down', () => {
    expect(roundToLoadable(0.1 * 3 * 50 + 42.5 - 0.0000000001, kg)).toBe(57.5)
    expect(roundToLoadable(61.25 + 1e-12, kg)).toBe(60)
    expect(roundToLoadable(61.25 - 1e-12, kg)).toBe(60)
  })
  it('rounds to the nearest otherwise', () => {
    expect(roundToLoadable(61.3, kg)).toBe(62.5)
    expect(roundToLoadable(60.9, kg)).toBe(60)
  })
  it('never goes under the bar', () => {
    expect(roundToLoadable(17.5, kg)).toBe(20)
    expect(roundToLoadable(0, kg)).toBe(20)
  })
})

describe('plate loading', () => {
  const plates: PlateLoading = {
    kind: 'plates',
    plates: [
      { kg: 1.25, perSide: 2 },
      { kg: 5, perSide: 1 },
      { kg: 10, perSide: 1 },
      { kg: 15, perSide: 2 },
      { kg: 20, perSide: 1 },
    ],
    bars: { press: 15 },
    defaultBar: 20,
  }
  it('tells the two shapes apart', () => {
    expect(isPlates(plates)).toBe(true)
    expect(isPlates(kg)).toBe(false)
  })
  it('rounds to the nearest total, ties to the heavier', () => {
    expect(roundToLoadable(77.5, plates)).toBe(80)
    expect(roundToLoadable(72.5, plates)).toBe(72.5)
    expect(roundToLoadable(76, plates)).toBe(75)
    expect(roundToLoadable(26.25, plates)).toBe(25)
  })
  it('never goes under the bar and caps at the heaviest', () => {
    expect(roundToLoadable(18, plates)).toBe(20)
    expect(roundToLoadable(156, plates)).toBe(155)
    expect(maxLoadable(plates, 'squat')).toBe(155)
  })
  it('uses the lift bar when one is set', () => {
    expect(roundToLoadable(77.5, plates, 'press')).toBe(77.5)
    expect(roundToLoadable(10, plates, 'press')).toBe(15)
  })
  it('lists the totals a bar can make', () => {
    const t = loadableTotals(plates, 'squat')
    for (const w of [20, 22.5, 25, 30, 72.5]) expect(t).toContain(w)
    for (const w of [26.25, 27.5, 77.5]) expect(t).not.toContain(w)
    expect([...t].sort((a, b) => a - b)).toEqual(t)
    expect(new Set(t).size).toBe(t.length)
  })
  it('finds the next total above', () => {
    expect(nextLoadable(80, plates)).toBe(82.5)
    expect(nextLoadable(155, plates)).toBe(155)
    expect(nextLoadable(80, { step: 2.5, min: 20 })).toBe(82.5)
  })
  it('says which plates go on', () => {
    expect(platesText(77.5, plates, 'press')).toBe('20 + 10 + 1.25 a side')
    expect(platesText(20, plates)).toBe('Empty bar')
    expect(platesText(80, plates)).toBe('20 + 10 a side')
    expect(platesText(77.5, plates)).toBeNull()
    expect(platesText(80, kg)).toBeNull()
  })
  it('gives the smallest jump for the weight box', () => {
    expect(inputStep(plates)).toBe(2.5)
    expect(inputStep(kg)).toBe(2.5)
    expect(inputStep({ ...plates, plates: [{ kg: 1, perSide: 0 }] })).toBe(2.5)
  })
})
