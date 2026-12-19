import { describe, expect, it } from 'vitest'
import { CATALOGUE, getProgram } from '../catalogue'
import { recommend, type Athlete } from '../coaches'
import { programSchema, type ProgramState, type SessionDef, type SessionResult } from '../format'
import type { Loading } from '../loading'
import { advance, nextSessionKey, prescribe, start } from '../runner'

const def = getProgram('concept2-2k-12-week')!
const LOADING: Loading = { step: 2.5, min: 20 }

const summary = (s: SessionDef): string => {
  const slot = s.slots[0]
  if (slot.kind === 'test') return `test${slot.meters}`
  if (slot.kind !== 'pieces') throw new Error('unexpected slot')
  const first = slot.pieces[0]
  if (slot.pieces.length === 1 && first.meters !== undefined) return `steady${first.meters}`
  return `${slot.pieces.length}x${first.seconds}/${first.restSec}`
}

const TABLE: string[][] = [
  ['test2000', '4x240/120', '6x120/60', 'steady5000'],
  ['4x240/120', '3x360/180', '6x120/60', 'steady5000'],
  ['5x240/120', '3x360/180', '8x120/60', 'steady6000'],
  ['5x240/120', '3x360/180', '8x120/60', 'steady6000'],
  ['6x240/120', '4x360/180', '10x120/60', 'steady8000'],
  ['6x240/120', '4x360/180', '10x120/60', 'steady8000'],
  ['6x180/120', '4x300/180', '12x60/60', 'steady10000'],
  ['6x120/120', '4x240/180', 'test2000', 'steady10000'],
]

const week = (n: number) => {
  const core = def.sessions.filter((s) => s.week === n).map(summary)
  const extra = def.optional.filter((s) => s.week === n).map(summary)
  return [...core, ...extra]
}

describe('Concept2 2k, 12 weeks', () => {
  it('parses', () => {
    expect(() => programSchema.parse(def)).not.toThrow()
  })

  it('writes out every session', () => {
    expect(def.sessions).toHaveLength(36)
    expect(def.optional).toHaveLength(12)
    const keys = [...def.sessions, ...def.optional].map((s) => s.key)
    expect(new Set(keys).size).toBe(48)
    for (let n = 1; n <= 12; n++) {
      expect(def.sessions.filter((s) => s.week === n).map((s) => s.key)).toEqual([`w${n}-d1`, `w${n}-d2`, `w${n}-d3`])
      expect(def.optional.find((s) => s.week === n)!.key).toBe(`w${n}-steady`)
    }
    for (let n = 1; n <= 8; n++) expect(week(n)).toEqual(TABLE[n - 1])
    for (let n = 9; n <= 12; n++) expect(week(n)).toEqual(week(n - 4))
  })

  it('names and flags sessions', () => {
    const byKey = (k: string) => [...def.sessions, ...def.optional].find((s) => s.key === k)!
    expect(byKey('w1-d1')).toMatchObject({ name: 'Week 1: 2,000 m test', hard: true })
    expect(byKey('w1-d2')).toMatchObject({ name: 'Week 1: 4 x 4 min', hard: true })
    expect(byKey('w7-steady')).toMatchObject({ name: 'Week 7: 10,000 m steady', hard: false })
    expect(def.sessions[0].slots[0]).toMatchObject({
      kind: 'test',
      meters: 2000,
      label: 'test',
      note: 'Do not start too fast: row it evenly, or start 1 to 2 seconds per 500 m slower and finish faster.',
    })
    expect(byKey('w1-steady').slots[0]).toMatchObject({ note: 'At a consistent pace.' })
  })

  it('runs from the first test to the finish', () => {
    let st: ProgramState = start(def, { bests: {}, rowed: [] })
    const results: Record<string, string[]> = {}
    let last: string[] = []
    for (let i = 0; i < 36; i++) {
      const key = nextSessionKey(def, st)
      const rx = prescribe(def, st, { variant: 'full', loading: LOADING })
      const item = rx.items[0]
      if (item.kind === 'pieces') results[key] = [item.why ?? '', String(item.targetPace)]
      const isTest = def.sessions[i].slots[0].kind === 'test'
      const result: SessionResult = isTest
        ? { kind: 'cardio', finished: true, avgPace: 112.5, seconds: 450, meters: 2000 }
        : { kind: 'cardio', finished: true, avgPace: 110, seconds: 960, meters: 2000 }
      const out = advance(def, st, rx, result, '2026-12-19')
      st = out.state
      last = out.reasons
    }
    expect(results['w1-d2'][1]).toBe('112.5')
    expect(results['w2-d1'][0]).toContain('Same workout as last time')
    expect(results['w3-d1'][0]).toContain('More pieces than last time')
    expect(st.finished).toBe(true)
    expect(st.cursor).toBe(36)
    expect(last[last.length - 1]).toBe('That was the last session of Concept2 2k, 12 weeks. Program finished.')
  })

  it('is on the rower shelf next to the Pete Plan', () => {
    const athlete: Athlete = {
      levels: { strength: 'intermediate', rower: 'intermediate', run: 'intermediate' },
      goals: ['fitness'],
      daysPerWeek: 5,
      sessionMinutes: 60,
      kit: ['rower'],
      history: [],
    }
    const rec = recommend('rower', athlete, CATALOGUE).find((r) => r.programKey === 'concept2-2k-12-week')
    expect(rec?.verdict).toBe('recommended')
  })
})
