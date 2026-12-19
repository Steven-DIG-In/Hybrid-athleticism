import { describe, expect, it } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import type { ProgramDefinition } from '@/lib/train/format'
import { rowBests } from '../train-session-reads.helpers'
import type { Ctx } from '../train-db.helpers'

const c2 = getProgram('concept2-2k-12-week') as ProgramDefinition
const rows = [
    { session_key: 'w1-d1', outcome: { kind: 'cardio', finished: true, avgPace: 120, seconds: 480, meters: 2000 }, workouts: { completed_date: '2026-12-01' } },
    { session_key: 'w8-d3', outcome: { kind: 'cardio', finished: true, avgPace: 112.5, seconds: 450, meters: 2000 }, workouts: { completed_date: '2027-02-01' } },
    { session_key: 'w9-d2', outcome: { kind: 'cardio', finished: false, avgPace: null, seconds: 100, meters: 500 }, workouts: { completed_date: '2027-02-02' } },
]
const chain: Record<string, unknown> = {}
for (const m of ['select', 'eq', 'not']) chain[m] = () => chain
chain.order = () => Promise.resolve({ data: rows, error: null })
const ctx = { supabase: { from: () => chain }, userId: 'u' } as unknown as Ctx

describe('rowBests with tests', () => {
    it('lists the fastest finished test per distance', async () => {
        const bests = await rowBests(ctx, 'e', c2)
        expect(bests).toEqual([{ label: '2,000 m test', value: expect.stringContaining('7:30'), date: '2027-02-01' }])
    })
})
