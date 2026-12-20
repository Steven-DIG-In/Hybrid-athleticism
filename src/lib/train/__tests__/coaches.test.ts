import { describe, it, expect } from 'vitest'
import { CATALOGUE, getProgram } from '../catalogue'
import { COACHES, goalsFromProfile, recommend, type Athlete } from '../coaches'
import type { ProgramDefinition } from '../format'

const madcow = CATALOGUE.find((p) => p.key === 'madcow-5x5')!
const pete = CATALOGUE.find((p) => p.key === 'pete-plan')!

const KIT = [
  'barbell_rack', 'kettlebells', 'pull_up_bar', 'assault_bike',
  'rower', 'open_water', 'resistance_bands', 'ruck',
]

const steven: Athlete = {
  levels: { strength: 'intermediate', rower: 'intermediate', run: 'intermediate' },
  goals: ['strength', 'fitness'],
  daysPerWeek: 5,
  sessionMinutes: 60,
  kit: KIT,
  history: [],
}

const fake = (key: string, over: Partial<ProgramDefinition> = {}): ProgramDefinition => ({
  ...madcow,
  key,
  name: key,
  ...over,
})

describe('coaches', () => {
  it('names the two coaches', () => {
    expect(COACHES.strength).toEqual({
      name: 'Strength coach',
      intro: 'Builds strength with proven barbell programs.',
    })
    expect(COACHES.rower).toEqual({
      name: 'Rowing coach',
      intro: 'Builds fitness on the rower, one session at a time.',
    })
  })

  it('names the running coach', () => {
    expect(COACHES.run).toEqual({
      name: 'Running coach',
      intro: 'Builds running fitness, one run at a time.',
    })
  })

  it("recommends Madcow for Steven with the exact reasons", () => {
    const recs = recommend('strength', steven, CATALOGUE)
    expect(recs).toEqual([
      {
        programKey: 'madcow-5x5',
        verdict: 'recommended',
        reasons: [
          'Built for intermediates.',
          'You have the kit: barbell and rack.',
          'Needs 3 days a week, which fits in your 5.',
          'Fits your goals: strength.',
          'Sessions can run past your 60 minutes.',
        ],
      },
    ])
  })

  it('recommends Pete Plan version 1 for Steven with the exact reasons', () => {
    expect(recommend('rower', steven, [getProgram('pete-plan', 1)!])).toEqual([
      {
        programKey: 'pete-plan',
        verdict: 'recommended',
        reasons: [
          'Built for intermediates.',
          'You have the kit: rower.',
          'Needs 2 days a week, which fits in your 5.',
          'Fits your goals: fitness.',
          'Sessions can run past your 60 minutes.',
        ],
      },
    ])
  })

  it('holds Pete Plan version 2 back for five days, since it needs six', () => {
    const rec = recommend('rower', steven, CATALOGUE).find((r) => r.programKey === 'pete-plan')!
    expect(rec).toBeDefined()
    expect(rec.verdict).toBe('not-now')
    expect(rec.reasons).toContain('Needs 6 days a week, and you have 5.')
  })

  it('uses only programs of the domain asked for', () => {
    expect(recommend('strength', steven, CATALOGUE).map((r) => r.programKey)).toEqual(['madcow-5x5'])
  })

  it('marks a missing barbell and rack not-now but still returns it', () => {
    const a = { ...steven, kit: steven.kit.filter((k) => k !== 'barbell_rack') }
    expect(recommend('strength', a, CATALOGUE)).toEqual([
      {
        programKey: 'madcow-5x5',
        verdict: 'not-now',
        reasons: [
          'Needs a barbell and rack.',
          'Built for intermediates.',
          'Needs 3 days a week, which fits in your 5.',
          'Fits your goals: strength.',
          'Sessions can run past your 60 minutes.',
        ],
      },
    ])
  })

  it('puts the reasons that failed a check first, for a program that is not a fit', () => {
    const a = { ...steven, levels: { ...steven.levels, strength: 'beginner' as const }, daysPerWeek: 2, sessionMinutes: 30 }
    const [r] = recommend('strength', a, [madcow])
    expect(r.verdict).toBe('not-now')
    expect(r.reasons).toEqual([
      'Built for intermediates, and you are set to beginner.',
      'Needs 3 days a week, and you have 2.',
      'You have the kit: barbell and rack.',
      'Fits your goals: strength.',
      'Sessions can run past your 30 minutes.',
    ])
  })

  it('keeps the order of a program that passes, and the ranking of the shelf', () => {
    const shelf = [fake('a'), fake('b', { kit: ['sled_push'] }), fake('c', { goals: ['endurance'] })]
    const recs = recommend('strength', steven, shelf)
    expect(recs.map((r) => [r.programKey, r.verdict])).toEqual([
      ['a', 'recommended'], ['c', 'recommended'], ['b', 'not-now'],
    ])
    expect(recs[0].reasons[0]).toBe('Built for intermediates.')
  })

  it('marks a beginner not-now for an intermediate program', () => {
    const a = { ...steven, levels: { ...steven.levels, strength: 'beginner' as const } }
    const [r] = recommend('strength', a, [madcow])
    expect(r.verdict).toBe('not-now')
    expect(r.reasons[0]).toBe('Built for intermediates, and you are set to beginner.')
  })

  it('still recommends at 45 minutes, with a warning', () => {
    const [r] = recommend('strength', { ...steven, sessionMinutes: 45 }, [madcow])
    expect(r.verdict).toBe('recommended')
    expect(r.reasons).toContain('Sessions can run past your 45 minutes.')
    expect(r.reasons).not.toContain('Fits your 60-minute sessions.')
  })

  it('fails on too few days, in the right words, and names several missing items', () => {
    const a = { ...steven, daysPerWeek: 2, kit: ['barbell_rack'] }
    const prog = fake('big', { coreDaysPerWeek: 3, kit: ['barbell_rack', 'kettlebells', 'open_water', 'assault_bike', 'pull_up_bar'] })
    const [r] = recommend('strength', a, [prog])
    expect(r.verdict).toBe('not-now')
    expect(r.reasons).toEqual([
      'Needs kettlebells, open water, an assault bike and a pull-up bar.',
      'Needs 3 days a week, and you have 2.',
      'Built for intermediates.',
      'Fits your goals: strength.',
      'Sessions can run past your 60 minutes.',
    ])
  })

  it('says "1 day" in the singular', () => {
    const [r] = recommend('strength', { ...steven, daysPerWeek: 1 }, [fake('x', { coreDaysPerWeek: 1 })])
    expect(r.reasons).toContain('Needs 1 day a week, which fits in your 1.')
  })

  it('builds history reasons, finished beating stopped', () => {
    const [a] = recommend('strength', { ...steven, history: [{ programKey: 'madcow-5x5', status: 'finished' }] }, [madcow])
    expect(a.reasons.at(-1)).toBe('You have finished this one before.')
    const [b] = recommend('strength', { ...steven, history: [{ programKey: 'madcow-5x5', status: 'stopped' }] }, [madcow])
    expect(b.reasons.at(-1)).toBe('You stopped this one before.')
    const [c] = recommend('strength', {
      ...steven,
      history: [
        { programKey: 'madcow-5x5', status: 'stopped' },
        { programKey: 'madcow-5x5', status: 'finished' },
      ],
    }, [madcow])
    expect(c.reasons.at(-1)).toBe('You have finished this one before.')
    expect(c.reasons).not.toContain('You stopped this one before.')
  })

  it('lists no goal sentence when no goals are shared', () => {
    const [r] = recommend('strength', { ...steven, goals: ['endurance'] }, [madcow])
    expect(r.reasons.some((x) => x.startsWith('Fits your goals'))).toBe(false)
  })

  it('shows an unknown kit key with spaces', () => {
    const [r] = recommend('strength', { ...steven, kit: ['barbell_rack', 'sled_push'] }, [fake('x', { kit: ['barbell_rack', 'sled_push'] })])
    expect(r.reasons).toContain('You have the kit: barbell and rack and sled push.')
  })

  it('gives exactly three recommended and two fits from five passing programs', () => {
    const shelf = ['e', 'd', 'c', 'b', 'a'].map((k) => fake(k))
    const recs = recommend('strength', steven, shelf)
    expect(recs).toHaveLength(5)
    expect(recs.map((r) => r.verdict)).toEqual(['recommended', 'recommended', 'recommended', 'fits', 'fits'])
    expect(recs.map((r) => r.programKey)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })

  it('ranks by score: goals, days, minutes, history', () => {
    const shelf = [
      fake('plain', { goals: ['muscle'], maxDaysPerWeek: 3 }),
      fake('goal', { goals: ['strength'], maxDaysPerWeek: 3 }),
      fake('days', { goals: ['muscle'], maxDaysPerWeek: 6 }),
      fake('stopped', { goals: ['strength'], maxDaysPerWeek: 3 }),
    ]
    const recs = recommend('strength', { ...steven, history: [{ programKey: 'stopped', status: 'stopped' }] }, shelf)
    // goal: 2+1=3, days: 1+1=2, plain: 1, stopped: 2+1-2=1 (name: plain < stopped)
    expect(recs.map((r) => r.programKey)).toEqual(['goal', 'days', 'plain', 'stopped'])
    expect(recs.map((r) => r.verdict)).toEqual(['recommended', 'recommended', 'recommended', 'fits'])
  })

  it('puts not-now last, by name, and never drops a program', () => {
    const shelf = [fake('z', { level: 'advanced' }), fake('a', { level: 'advanced' }), fake('m')]
    const recs = recommend('strength', steven, shelf)
    expect(recs.map((r) => r.programKey)).toEqual(['m', 'a', 'z'])
    expect(recs.map((r) => r.verdict)).toEqual(['recommended', 'not-now', 'not-now'])
  })

  it('returns as many results as programs of the domain', () => {
    for (const n of [0, 1, 4, 7]) {
      const shelf = Array.from({ length: n }, (_, i) => fake(`p${i}`, i % 2 ? { level: 'advanced' } : {}))
      expect(recommend('strength', steven, [...shelf, pete])).toHaveLength(n)
    }
  })
})

describe('goalsFromProfile', () => {
  it('maps archetypes to goals', () => {
    expect(goalsFromProfile('hybrid_fitness')).toEqual(['strength', 'fitness'])
    expect(goalsFromProfile('strength_focus')).toEqual(['strength'])
    expect(goalsFromProfile('endurance_focus')).toEqual(['endurance'])
    expect(goalsFromProfile('conditioning_focus')).toEqual(['fitness'])
    expect(goalsFromProfile('longevity')).toEqual(['strength', 'fitness'])
    expect(goalsFromProfile(null)).toEqual(['strength', 'fitness'])
    expect(goalsFromProfile('something_new')).toEqual(['strength', 'fitness'])
  })
})
