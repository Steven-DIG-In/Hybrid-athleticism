import { describe, expect, it } from 'vitest'
import { CATALOGUE, getProgram } from '../catalogue'
import { recommend, type Athlete } from '../coaches'
import { programSchema, type ProgramState, type SessionResult } from '../format'
import type { Loading } from '../loading'
import { advance, nextSessionKey, prescribe, start } from '../runner'
import { licenceLine, programShortName } from '@/components/train/program-text'

const def = getProgram('nhs-couch-to-5k')!
const LOADING: Loading = { step: 2.5, min: 20 }

const total = (blocks: { seconds: number }[]) => blocks.reduce((t, b) => t + b.seconds, 0)
const blocksOf = (i: number) => {
  const slot = def.sessions[i].slots[0]
  if (slot.kind !== 'run-walk') throw new Error('unexpected slot')
  return slot.blocks
}

const TOTALS = [
  ...Array(3).fill(1710), ...Array(3).fill(1740), ...Array(3).fill(1500), ...Array(3).fill(1890),
  1860, 1860, 1800, 2040, 1980, 2100, ...Array(3).fill(2100), ...Array(3).fill(2280), ...Array(3).fill(2400),
]

describe('NHS Couch to 5K', () => {
  it('parses and is set up as a nine-week run program', () => {
    expect(() => programSchema.parse(def)).not.toThrow()
    expect(def).toMatchObject({
      key: 'nhs-couch-to-5k', version: 1, name: 'NHS Couch to 5K', domain: 'run', author: 'NHS',
      level: 'beginner', goals: ['fitness', 'endurance'], coreDaysPerWeek: 3, maxDaysPerWeek: 3,
      kit: [], weeks: 9, repeatWeek: true, startRows: false,
      timeOff: { kind: 'none' }, optional: [], lifts: {}, dropOffer: null,
    })
    expect(def.sourceUrl).toBe('https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/')
  })

  it('writes out 27 sessions with the right totals', () => {
    expect(def.sessions).toHaveLength(27)
    expect(def.sessions.map((s) => total(blocksOf(def.sessions.indexOf(s))))).toEqual(TOTALS)
    expect(def.sessions.slice(0, 4).map((s) => [s.key, s.name, s.week, s.hard])).toEqual([
      ['w1-r1', 'Week 1, run 1', 1, false], ['w1-r2', 'Week 1, run 2', 1, false],
      ['w1-r3', 'Week 1, run 3', 1, false], ['w2-r1', 'Week 2, run 1', 2, false],
    ])
    expect(def.sessions.every((s) => !s.hard)).toBe(true)
  })

  it('wraps every session in a 5-minute warm-up and cool-down walk', () => {
    for (let i = 0; i < 27; i++) {
      const b = blocksOf(i)
      expect(b[0]).toEqual({ kind: 'walk', seconds: 300, label: 'Warm-up walk' })
      expect(b[b.length - 1]).toEqual({ kind: 'walk', seconds: 300, label: 'Cool-down walk' })
    }
  })

  it('has the week 1 and week 5 blocks as published', () => {
    const inner = (i: number) => blocksOf(i).slice(1, -1).map((b) => `${b.kind[0]}${b.seconds}`).join(' ')
    expect(inner(0)).toBe('r60 w90 r60 w90 r60 w90 r60 w90 r60 w90 r60 w90 r60 w90 r60')
    expect(inner(12)).toBe('r300 w180 r300 w180 r300')
    expect(inner(13)).toBe('r480 w300 r480')
    expect(inner(14)).toBe('r1200')
    expect(inner(26)).toBe('r1800')
  })

  it('runs from the first run to the finish', () => {
    let st: ProgramState = start(def, { bests: {}, rowed: [] })
    let last: string[] = []
    for (let i = 0; i < 27; i++) {
      expect(nextSessionKey(def, st)).toBe(def.sessions[i].key)
      const rx = prescribe(def, st, { variant: 'full', loading: LOADING })
      const result: SessionResult = { kind: 'cardio', finished: true, avgPace: null, seconds: null, meters: null }
      const out = advance(def, st, rx, result, '2026-12-19')
      st = out.state
      last = out.reasons
    }
    expect(st.finished).toBe(true)
    expect(last[last.length - 1]).toBe('That was the last session of NHS Couch to 5K. Program finished.')
  })

  it('a stopped last run moves on and finishes the program', () => {
    let st: ProgramState = { ...start(def, { bests: {}, rowed: [] }), cursor: 26 }
    const rx = prescribe(def, st, { variant: 'full', loading: LOADING })
    const out = advance(def, st, rx, { kind: 'cardio', finished: false, avgPace: null, seconds: null, meters: null }, '2026-12-19')
    st = out.state
    expect(st.cursor).toBe(27)
    expect(st.finished).toBe(true)
    expect(out.reasons).toEqual(['Done. You stopped early.', 'That was the last session of NHS Couch to 5K. Program finished.'])
  })

  it('is recommended to a beginner on the run shelf', () => {
    const athlete: Athlete = {
      levels: { strength: 'beginner', rower: 'beginner', run: 'beginner' },
      goals: ['fitness'],
      daysPerWeek: 3,
      sessionMinutes: 40,
      kit: [],
      history: [],
    }
    const rec = recommend('run', athlete, CATALOGUE).find((r) => r.programKey === 'nhs-couch-to-5k')
    expect(rec?.verdict).toBe('recommended')
  })

  it('carries its open licence and attribution for ProgramRules to show', () => {
    expect(def.licence.kind).toBe('open')
    expect(licenceLine(def.licence)).toBe('Open licence.')
    expect(def.licence.attribution).toBe(
      'Contains public sector information licensed under the Open Government Licence v3.0. Based on the NHS Couch to 5K plan. Not endorsed by the NHS.'
    )
    expect(def.licence.note).toContain('registered trademark')
    expect(programShortName('nhs-couch-to-5k')).toBe('C5')
  })

  it('has its rules and the rules we added', () => {
    expect(def.rules).toHaveLength(4)
    expect(def.gaps).toHaveLength(4)
    expect(def.gaps[0]).toBe('A run marked not finished stays next, so you do it again. The source lets you repeat any run.')
  })
})
