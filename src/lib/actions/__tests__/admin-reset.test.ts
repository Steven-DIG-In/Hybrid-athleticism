import { afterEach, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { client: null as unknown } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.client) }))

import { resetTrainingData } from '../admin.actions'

afterEach(() => vi.unstubAllEnvs())

it('the developer reset also deletes the programs of this user, and of nobody else', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const fake = createFakeSupabase({
        tables: { program_enrolments: [{ id: 'e1', user_id: 'u1' }, { id: 'e2', user_id: 'u1' }, { id: 'theirs', user_id: 'u2' }] },
    })
    current.client = fake.client
    const r = await resetTrainingData()
    expect(r).toMatchObject({ success: true, data: { deletedCounts: { program_enrolments: 2 } } })
    expect(fake.rows('program_enrolments').map(e => e.id)).toEqual(['theirs'])
})
