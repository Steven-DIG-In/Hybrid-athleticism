import { describe, expect, it } from 'vitest'
import { getProgram } from '../catalogue'
import { isTestSession } from '../format'
import { prescribe, start } from '../runner'

const loading = { step: 2.5, min: 20 }
const def = getProgram('higdon-intermediate-5k')!
const rx = (sessionKey: string) => prescribe(def, start(def, { bests: {}, rowed: [] }), { sessionKey, variant: 'full', loading })

describe('isTestSession', () => {
  it('is true for a test or a race, false for other runs', () => {
    expect(isTestSession(rx('w4-test'))).toBe(true)
    expect(isTestSession(rx('w8-race'))).toBe(true)
    expect(isTestSession(rx('w1-speed'))).toBe(false)
  })
})
