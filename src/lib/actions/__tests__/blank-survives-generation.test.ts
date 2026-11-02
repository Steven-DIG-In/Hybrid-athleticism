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

import { SessionSchema, SingleSessionResponseSchema } from '@/lib/ai/schemas/programming'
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
    id: 'mc1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, start_date: plus(-1), end_date: plus(5),
    is_deload: false, target_rir: 2, mesocycles: meso,
}
const openBlank = {
    id: 'open-blank', user_id: 'u1', source: 'blank', microcycle_id: null, session_inventory_id: null,
    modality: 'LIFTING', name: 'Blank session', scheduled_date: today, is_completed: false, is_allocated: true,
}
const doneBlank = { ...openBlank, id: 'done-blank', is_completed: true }
const stale = {
    id: 'stale', user_id: 'u1', source: 'programmed', microcycle_id: 'mc1', session_inventory_id: null,
    modality: 'LIFTING', name: 'Stale', scheduled_date: plus(3), is_completed: false, is_allocated: true,
}
const blankSet = { id: 'bs', workout_id: 'open-blank', user_id: 'u1', exercise_name: 'Squat', actual_reps: 5 }

// What the mocked model returns: one valid session, so every path persists something real.
const generated = SessionSchema.parse({
    name: 'Generated mobility', modality: 'MOBILITY', estimatedDurationMinutes: 20,
    focusAreas: ['hips'], description: 'Hip openers and thoracic rotations.', coachNotes: null,
})
const singleSession = SingleSessionResponseSchema.parse({
    session: generated, rationale: 'Fits the week without adding load.', fatigueNotes: null,
})
const sessionPool = {
    weekNumber: 1, isDeloadWeek: false, sessions: [generated], weekRationale: 'Recovery emphasis for the week.',
    volumeDistribution: { strengthPercent: 0, endurancePercent: 0, conditioningPercent: 0, mobilityPercent: 100 },
    fatigueNotes: null,
}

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
    generateStructuredResponse.mockImplementation(async ({ schema }) => ({
        success: true,
        data: schema === SingleSessionResponseSchema ? singleSession : sessionPool,
        metadata: { model: 'test', attempts: 1, durationMs: 0 },
    }))
    seed()
})

const workoutIds = () => current.fake.rows('workouts').map(w => w.id)
const generatedRows = () => current.fake.rows('workouts').filter(w => w.name === generated.name)

/** An allocated inventory session with its workout, so the inventory-aware delete really runs. */
function addAllocatedInventorySession() {
    current.fake.rows('session_inventory').push({
        id: 'si1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, training_day: 1, scheduled_date: today,
    })
    current.fake.rows('workouts').push({ ...stale, id: 'linked', session_inventory_id: 'si1' })
}

describe('blank workouts survive generation', () => {
    it('generateSessionPool deletes the week but not blank rows', async () => {
        const result = await generateSessionPool('mc1')
        expect(result.success).toBe(true)
        expect(workoutIds()).not.toContain('stale')
        expect(generatedRows()).toHaveLength(1)
        expectBlankIntact()
    })

    it('generateWeekInventory (cleanOrphanWorkouts) removes stale rows, not blank ones', async () => {
        const result = await generateWeekInventory('mc1', { force: true })
        expect(result.success).toBe(true)
        expect(workoutIds()).not.toContain('stale')
        expect(current.fake.rows('session_inventory').map(r => r.name)).toEqual([generated.name])
        // The temp workout from generation was converted and deleted by id; only the
        // allocated copy remains.
        expect(generatedRows().map(w => w.session_inventory_id != null)).toEqual([true])
        expectBlankIntact()
    })

    it('regenerateBlockPlan removes week-1 orphans, not blank rows', async () => {
        const result = await regenerateBlockPlan('m1')
        expect(result.success).toBe(true)
        expect(workoutIds()).not.toContain('stale')
        expect(current.fake.rows('session_inventory').map(r => r.name)).toEqual([generated.name])
        expectBlankIntact()
    })

    it('deallocateAllSessions resets the week, not blank rows', async () => {
        addAllocatedInventorySession()
        const result = await deallocateAllSessions('mc1')
        expect(result.success).toBe(true)
        expectBlankIntact()
        // Inventory-aware path: the linked workout is deleted and its inventory row cleared.
        expect(workoutIds()).not.toContain('linked')
        expect(current.fake.rows('session_inventory').find(r => r.id === 'si1'))
            .toMatchObject({ training_day: null, scheduled_date: null })
        // Legacy path: a workout with no inventory row is reset to the week's start.
        expect(current.fake.rows('workouts').find(w => w.id === 'stale'))
            .toMatchObject({ is_allocated: false, scheduled_date: week1.start_date })
    })

    it('deallocateWeek leaves blank rows alone', async () => {
        addAllocatedInventorySession()
        const result = await deallocateWeek('m1', 1)
        expect(result).toEqual({ success: true, data: { deallocated: 1 } })
        expect(workoutIds()).not.toContain('linked')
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

    it('regenerateSingleSession in add mode adds a session and leaves blank rows alone', async () => {
        const result = await regenerateSingleSession(null, 'mobility')
        expect(result.success).toBe(true)
        expectBlankIntact()
        expect(generateStructuredResponse).toHaveBeenCalledTimes(1)
        expect(generatedRows()).toHaveLength(1)
        expect(generatedRows()[0]).toMatchObject({ microcycle_id: 'mc1', is_completed: false })
        expect(workoutIds()).toContain('stale')
    })
})
