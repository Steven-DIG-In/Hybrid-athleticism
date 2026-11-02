import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

/**
 * Every path that deletes or resets workouts by microcycle, run against rows with a
 * NULL microcycle_id. The fake applies filters as Postgres does, so these prove the
 * real queries miss blank rows.
 */

const { current, generateStructuredResponse } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    generateStructuredResponse: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('@/lib/ai/client', () => ({ generateStructuredResponse }))
vi.mock('@/lib/athlete/get-athlete-state', () => ({ getAthleteState: vi.fn(async () => undefined) }))
vi.mock('@/lib/engine/mesocycle/strategy-generation', () => ({
    runHeadCoachStrategy: vi.fn(async () => ({ success: true, data: {} })),
}))
vi.mock('@/lib/engine/_shared/methodology-context', () => ({
    buildMethodologyContext: vi.fn(async () => undefined),
}))

import { generateSessionPool } from '@/lib/engine/microcycle/generate-pool'
import { deallocateAllSessions } from '@/lib/engine/scheduling/deallocate'
import { regenerateBlockPlan } from '@/lib/engine/mesocycle/regenerate'
import { regenerateSingleSession } from '@/lib/engine/session/regenerate'
import { generateWeekInventory } from '../inventory-generation.actions'
import { deallocateWeek } from '../inventory.actions'

const today = new Date().toISOString().slice(0, 10)
const plus = (d: number) => new Date(Date.parse(today) + d * 86_400_000).toISOString().slice(0, 10)

const meso = {
    id: 'm1', user_id: 'u1', name: 'Block', goal: 'STRENGTH', week_count: 4, is_active: true, ai_context_json: {},
}
const week1 = {
    id: 'mc1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, start_date: today, end_date: plus(6),
    is_deload: false, target_rir: 2, mesocycles: meso,
}
const openBlank = {
    id: 'open-blank', user_id: 'u1', source: 'blank', microcycle_id: null, session_inventory_id: null,
    modality: 'LIFTING', name: 'Blank session', scheduled_date: today, is_completed: false, is_allocated: true,
}
const doneBlank = { ...openBlank, id: 'done-blank', is_completed: true }
const stale = {
    id: 'stale', user_id: 'u1', source: 'programmed', microcycle_id: 'mc1', session_inventory_id: null,
    modality: 'LIFTING', name: 'Stale', scheduled_date: today, is_completed: false, is_allocated: false,
}
const blankSet = { id: 'bs', workout_id: 'open-blank', user_id: 'u1', exercise_name: 'Squat', actual_reps: 5 }

function seed() {
    current.fake = createFakeSupabase({
        tables: {
            mesocycles: [meso],
            microcycles: [week1],
            profiles: [{ id: 'u1', goal_archetype: 'hybrid_fitness', benchmark_discovery_status: 'done' }],
            workouts: [openBlank, doneBlank, stale],
            exercise_sets: [blankSet],
            cardio_logs: [],
            session_inventory: [],
            athlete_injuries: [],
            athlete_benchmarks: [],
            recent_training_activity: [],
            external_load_logs: [],
        } as never,
    })
}

function expectBlankIntact() {
    const ids = current.fake.rows('workouts').map(w => w.id)
    expect(ids).toEqual(expect.arrayContaining(['open-blank', 'done-blank']))
    const open = current.fake.rows('workouts').find(w => w.id === 'open-blank')
    expect(open).toMatchObject({ scheduled_date: today, is_allocated: true, is_completed: false })
    expect(current.fake.rows('exercise_sets').map(s => s.id)).toContain('bs')
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    generateStructuredResponse.mockResolvedValue({ success: true, data: { sessions: [] } })
    seed()
})

describe('blank workouts survive generation', () => {
    it('generateSessionPool deletes the week but not blank rows', async () => {
        await generateSessionPool('mc1')
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('stale')
        expectBlankIntact()
    })

    it('generateWeekInventory (cleanOrphanWorkouts) removes stale rows, not blank ones', async () => {
        await generateWeekInventory('mc1', { force: true })
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('stale')
        expectBlankIntact()
    })

    it('regenerateBlockPlan removes week-1 orphans, not blank rows', async () => {
        await regenerateBlockPlan('m1')
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('stale')
        expectBlankIntact()
    })

    it('deallocateAllSessions resets the week, not blank rows', async () => {
        await deallocateAllSessions('mc1')
        expect(current.fake.rows('workouts').find(w => w.id === 'stale')?.is_allocated).toBe(false)
        expectBlankIntact()
    })

    it('deallocateWeek leaves blank rows alone', async () => {
        // An allocated inventory session with a linked workout, so the delete really runs.
        current.fake.rows('session_inventory').push({
            id: 'si1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, training_day: 1,
        })
        current.fake.rows('workouts').push({ ...stale, id: 'linked', session_inventory_id: 'si1' })
        await deallocateWeek('m1', 1)
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('linked')
        expectBlankIntact()
    })

    it('regenerateSingleSession refuses an open blank session before deleting anything', async () => {
        const writes = current.fake.writes.length
        expect(await regenerateSingleSession('open-blank', 'LIFTING')).toEqual({
            success: false, error: 'Blank sessions cannot be regenerated',
        })
        expect(current.fake.writes.length).toBe(writes)
        expect(generateStructuredResponse).not.toHaveBeenCalled()
        expectBlankIntact()
    })

    it('regenerateSingleSession in add mode leaves blank rows alone', async () => {
        await regenerateSingleSession(null, 'LIFTING')
        expectBlankIntact()
    })
})
