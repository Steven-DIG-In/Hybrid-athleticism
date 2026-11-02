import { describe, expect, it } from 'vitest'
import { createFakeSupabase } from './helpers/fake-supabase'

const rows = [
    { id: 'a', microcycle_id: 'm1' },
    { id: 'b', microcycle_id: 'm2' },
    { id: 'blank', microcycle_id: null },
]

describe('createFakeSupabase NULL semantics', () => {
    const ids = async (q: PromiseLike<unknown>) =>
        ((await q) as { data: Array<{ id: string }> }).data.map(r => r.id)

    it('.neq does not match NULL, as in Postgres', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: rows } })
        expect(await ids(client.from('workouts').select('id').neq('microcycle_id', 'm1'))).toEqual(['b'])
    })

    it('.in does not match NULL', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: rows } })
        expect(await ids(client.from('workouts').select('id').in('microcycle_id', ['m1', 'm2']))).toEqual(['a', 'b'])
    })

    it('delete only removes what the filters match', async () => {
        const fake = createFakeSupabase({ tables: { workouts: rows } })
        await fake.client.from('workouts').delete().eq('microcycle_id', 'm1')
        expect(fake.rows('workouts').map(r => r.id)).toEqual(['b', 'blank'])
    })

    it('enforces a unique index with a 23505', async () => {
        const fake = createFakeSupabase({
            tables: { logs: [{ id: '1', f: 'x' }] },
            unique: { logs: [['f']] },
        })
        const res = await fake.client.from('logs').insert({ f: 'x' })
        expect(res.error.code).toBe('23505')
    })

    it('fails the next matching operation once', async () => {
        const fake = createFakeSupabase({ tables: { workouts: rows } })
        fake.failNext('workouts', 'select', { message: 'down' })
        expect((await fake.client.from('workouts').select('id')).error.message).toBe('down')
        expect((await fake.client.from('workouts').select('id')).error).toBeNull()
    })
})
