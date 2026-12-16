import { describe, it, expect } from 'vitest'
import { roundToLoadable } from '../loading'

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
