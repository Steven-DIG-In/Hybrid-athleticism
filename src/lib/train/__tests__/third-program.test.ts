import { describe, it, expect } from 'vitest'
import { programSchema } from '../format'
import { start, nextSessionKey, prescribe, advance } from '../runner'
import { recommend, type Athlete } from '../coaches'
import { CATALOGUE } from '../catalogue'
import { kettlebellProgram } from './fixtures/kettlebell-program'

const LOADING = { step: 4, min: 6 }

const athlete: Athlete = {
  levels: { strength: 'intermediate', rower: 'intermediate', run: 'intermediate' },
  goals: ['strength', 'fitness'],
  daysPerWeek: 3,
  sessionMinutes: 60,
  kit: ['kettlebells', 'barbell_rack'],
  history: [],
}

describe('a third program needs no engine change', () => {
  const def = programSchema.parse(kettlebellProgram)

  it('parses, starts, prescribes and advances for two cycles', () => {
    let state = start(def, { bests: { press: 24, squat: 32 }, rowed: [] })
    expect(state.lifts.press).toEqual({ current: 20, next: 20, misses: 0, last: null })
    const seen: string[] = []
    const firstDay: ReturnType<typeof prescribe>[] = []
    for (let i = 0; i < 4; i++) {
      const key = nextSessionKey(def, state)
      seen.push(key)
      const rx = prescribe(def, state, { variant: 'full', loading: LOADING })
      expect(rx.cycle).toBe(Math.floor(i / 2) + 1)
      const item = rx.items[0]
      if (i === 0 || i === 2) firstDay.push(rx)
      if (item.kind !== 'lift') throw new Error('expected a lift')
      const top = item.sets.find((s) => s.progresses)!
      const out = advance(def, state, rx, { kind: 'lifting', tops: { [item.lift]: { reps: top.reps, weight: top.weight } } }, `2026-12-${20 + i}`)
      expect(out.reasons.length).toBeGreaterThan(0)
      state = out.state
    }
    // Worked by hand: best 24, one 4 kg step below = 20. Ramp 60/80/100% of 20 is 12, 16, 20.
    // After making 20, next is 24: 60/80/100% is 14.4, 19.2, 24, rounded to 4 kg jumps = 16, 20, 24.
    const weightsOf = (rx: (typeof firstDay)[number]) =>
      rx.items.map((it) => (it.kind === 'lift' ? it.sets.map((x) => [x.reps, x.weight, x.progresses]) : null))
    expect(weightsOf(firstDay[0])).toEqual([[[5, 12, false], [5, 16, false], [5, 20, true]]])
    expect(weightsOf(firstDay[1])).toEqual([[[5, 16, false], [5, 20, false], [5, 24, true]]])
    expect(seen).toEqual(['press-day', 'squat-day', 'press-day', 'squat-day'])
    expect(state.cursor).toBe(4)
    expect(state.lifts.press).toMatchObject({ current: 24, next: 28, last: { outcome: 'made', reps: 5 } })
    expect(state.lifts.squat).toMatchObject({ current: 32, next: 36 })
  })

  it('is recommended on a shelf next to the real programs', () => {
    const recs = recommend('strength', athlete, [...CATALOGUE, def])
    expect(recs.map((r) => [r.programKey, r.verdict])).toEqual([
      ['kettlebell-basics', 'recommended'],
      ['madcow-5x5', 'recommended'],
    ])
    expect(recs[0].reasons).toEqual([
      'Built for intermediates.',
      'You have the kit: kettlebells.',
      'Needs 2 days a week, which fits in your 3.',
      'Fits your goals: strength and fitness.',
      'Fits your 60-minute sessions.',
    ])
  })
})
