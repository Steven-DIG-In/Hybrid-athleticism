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

    it('refuses .or() rather than silently ignoring the filter', () => {
        const { client } = createFakeSupabase({ tables: { workouts: rows } })
        expect(() => client.from('workouts').select('id').or('microcycle_id.eq.m1')).toThrow(
            'fake does not support .or()',
        )
    })

    it('fails the next matching operation once', async () => {
        const fake = createFakeSupabase({ tables: { workouts: rows } })
        fake.failNext('workouts', 'select', { message: 'down' })
        expect((await fake.client.from('workouts').select('id')).error.message).toBe('down')
        expect((await fake.client.from('workouts').select('id')).error).toBeNull()
    })
})

describe('createFakeSupabase ORDER BY NULL placement', () => {
    const data = [
        { id: 'low', n: 1 },
        { id: 'none', n: null },
        { id: 'high', n: 3 },
    ]
    const ordered = async (opts?: { ascending?: boolean; nullsFirst?: boolean }) => {
        const { client } = createFakeSupabase({ tables: { t: data } })
        const res = (await client.from('t').select('id').order('n', opts)) as { data: Array<{ id: string }> }
        return res.data.map(r => r.id)
    }

    it('ascending puts NULLs last by default, as Postgres does', async () => {
        expect(await ordered()).toEqual(['low', 'high', 'none'])
        expect(await ordered({ ascending: true })).toEqual(['low', 'high', 'none'])
    })

    it('descending puts NULLs first by default, as Postgres does', async () => {
        expect(await ordered({ ascending: false })).toEqual(['none', 'high', 'low'])
    })

    it('honours nullsFirst in both directions', async () => {
        expect(await ordered({ ascending: true, nullsFirst: true })).toEqual(['none', 'low', 'high'])
        expect(await ordered({ ascending: false, nullsFirst: false })).toEqual(['high', 'low', 'none'])
    })

    it('uses a second order only to break ties in the first', async () => {
        const { client } = createFakeSupabase({
            tables: { t: [{ id: 'a', n: 1, m: 9 }, { id: 'b', n: 2, m: 1 }, { id: 'c', n: 2, m: 5 }] },
        })
        const res = (await client.from('t').select('id')
            .order('n', { ascending: false }).order('m', { ascending: false })) as { data: Array<{ id: string }> }
        expect(res.data.map(r => r.id)).toEqual(['c', 'b', 'a'])
    })
})

describe('createFakeSupabase embedded-resource filters', () => {
    const weeks = [
        { id: 'active', mesocycles: { is_active: true } },
        { id: 'inactive', mesocycles: { is_active: false } },
        { id: 'orphan', mesocycles: null },
        { id: 'bare' },
    ]
    const ids = async (q: PromiseLike<unknown>) =>
        ((await q) as { data: Array<{ id: string }> }).data.map(r => r.id)

    it('reads a dotted column from the embedded resource, as an !inner filter does', async () => {
        const { client } = createFakeSupabase({ tables: { microcycles: weeks } })
        expect(await ids(
            client.from('microcycles').select('id, mesocycles!inner(is_active)').eq('mesocycles.is_active', true),
        )).toEqual(['active'])
    })

    it('excludes rows with no embedded resource, for every operator', async () => {
        const { client } = createFakeSupabase({ tables: { microcycles: weeks } })
        expect(await ids(client.from('microcycles').select('id').neq('mesocycles.is_active', true))).toEqual(['inactive'])
        expect(await ids(client.from('microcycles').select('id').in('mesocycles.is_active', [true, false]))).toEqual(['active', 'inactive'])
        expect(await ids(client.from('microcycles').select('id').not('mesocycles.is_active', 'is', null))).toEqual(['active', 'inactive'])
    })

    it('matches a to-many embed when any element matches', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [
                    { id: 'some', exercise_sets: [{ n: 1 }, { n: 5 }] },
                    { id: 'none', exercise_sets: [{ n: 1 }] },
                    { id: 'empty', exercise_sets: [] },
                ],
            },
        })
        expect(await ids(client.from('workouts').select('id').gte('exercise_sets.n', 5))).toEqual(['some'])
    })

    it('applies to deletes, so a dotted filter cannot widen them', async () => {
        const fake = createFakeSupabase({ tables: { microcycles: weeks } })
        await fake.client.from('microcycles').delete().eq('mesocycles.is_active', false)
        expect(fake.rows('microcycles').map(r => r.id)).toEqual(['active', 'orphan', 'bare'])
    })
})

describe('createFakeSupabase parent join', () => {
    const tables = {
        workouts: [{ id: 'w1', source: 'blank' }, { id: 'w2', source: 'train' }],
        exercise_sets: [
            { id: 's1', workout_id: 'w1' }, { id: 's2', workout_id: 'w2' }, { id: 's3', workout_id: 'gone' },
        ],
    }
    const ids = async (q: PromiseLike<unknown>) =>
        ((await q) as { data: Array<{ id: string }> }).data.map(r => r.id)

    it('filters on the parent only when the select asks for it', async () => {
        const { client } = createFakeSupabase({ tables })
        expect(await ids(client.from('exercise_sets').select('id, workouts!inner(source)').neq('workouts.source', 'train')))
            .toEqual(['s1'])
        expect(await ids(client.from('exercise_sets').select('id').neq('workouts.source', 'train'))).toEqual([])
    })

    it('returns the joined parent, and drops a row with no parent under !inner only', async () => {
        const { client } = createFakeSupabase({ tables })
        const inner = (await client.from('exercise_sets').select('id, workouts!inner(source)').order('id')) as any
        expect(inner.data.map((r: any) => [r.id, r.workouts.source])).toEqual([['s1', 'blank'], ['s2', 'train']])
        const outer = (await client.from('exercise_sets').select('id, workouts(source)').eq('id', 's3')) as any
        expect(outer.data).toEqual([{ id: 's3', workout_id: 'gone', workouts: null }])
    })

    it('joins program_sessions under the parent when the select asks for them', async () => {
        const { client } = createFakeSupabase({
            tables: { ...tables, program_sessions: [{ id: 'p1', workout_id: 'w2', enrolment_id: 'e1' }] },
        })
        expect(await ids(client.from('exercise_sets')
            .select('id, workouts!inner(source, program_sessions!inner(enrolment_id))')
            .eq('workouts.program_sessions.enrolment_id', 'e1'))).toEqual(['s2'])
    })

    it('does not join for updates, so a write never carries the parent into the table', async () => {
        const fake = createFakeSupabase({ tables })
        await fake.client.from('exercise_sets').update({ x: 1 }).eq('id', 's1').select('id, workouts(source)')
        expect('workouts' in fake.rows('exercise_sets')[0]).toBe(false)
    })
})

describe('createFakeSupabase rpc', () => {
    it('runs the handler against the tables and records the call', async () => {
        const fake = createFakeSupabase({
            userId: 'u9',
            rpcs: {
                add_row: (args, api) => {
                    api.rows('logs').push({ id: 'n1', user_id: api.userId, note: args.p_note })
                    return 'n1'
                },
            },
        })
        expect(await fake.client.rpc('add_row', { p_note: 'hi' })).toEqual({ data: 'n1', error: null })
        expect(fake.rows('logs')).toEqual([{ id: 'n1', user_id: 'u9', note: 'hi' }])
        expect(fake.rpcCalls).toEqual([{ name: 'add_row', args: { p_note: 'hi' } }])
    })

    it('returns null data for a void function', async () => {
        const fake = createFakeSupabase({ rpcs: { noop: () => undefined } })
        expect(await fake.client.rpc('noop')).toEqual({ data: null, error: null })
    })

    it('turns a raised error into an error reply and undoes every write, as Postgres does', async () => {
        const fake = createFakeSupabase({
            tables: { logs: [{ id: 'a', n: 1 }] },
            rpcs: {
                half_done: (_args, api) => {
                    api.rows('logs')[0].n = 2
                    api.rows('other').push({ id: 'b' })
                    throw Object.assign(new Error('enrolment changed'), { code: 'P0001' })
                },
            },
        })
        const res = await fake.client.rpc('half_done', {})
        expect(res).toEqual({ data: null, error: { message: 'enrolment changed', code: 'P0001' } })
        expect(fake.rows('logs')).toEqual([{ id: 'a', n: 1 }])
        expect(fake.rows('other')).toEqual([])
        expect(fake.rpcCalls).toHaveLength(1)
    })

    it('does nothing until it is awaited, like a query', async () => {
        const fake = createFakeSupabase({ rpcs: { add_row: (_args, api) => { api.rows('logs').push({ id: 'n1' }) } } })
        const pending = fake.client.rpc('add_row', {})
        await Promise.resolve()
        expect(fake.rpcCalls).toEqual([])
        expect(fake.rows('logs')).toEqual([])
        await pending
        expect(fake.rpcCalls).toHaveLength(1)
        expect(fake.rows('logs')).toHaveLength(1)
    })

    it.each([TypeError, ReferenceError, SyntaxError])('does not pass off a %o in the handler as a database error', async Bug => {
        const fake = createFakeSupabase({ rpcs: { broken: () => { throw new Bug('mistake in the test') } } })
        await expect(fake.client.rpc('broken', {})).rejects.toThrow(Bug)
    })

    it('leaves out the code when the raised error has none', async () => {
        const fake = createFakeSupabase({ rpcs: { refuse: () => { throw new Error('session not found') } } })
        expect(await fake.client.rpc('refuse', {})).toEqual({ data: null, error: { message: 'session not found' } })
    })

    it('refuses a function the test did not define', async () => {
        const fake = createFakeSupabase()
        await expect(fake.client.rpc('missing', {})).rejects.toThrow('fake has no rpc "missing"')
    })
})
