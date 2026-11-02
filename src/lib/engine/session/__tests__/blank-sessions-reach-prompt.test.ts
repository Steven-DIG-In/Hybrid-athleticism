import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// Stop at the AI call: what is under test is the prompt it is handed.
vi.mock('@/lib/ai/client', () => ({
    generateStructuredResponse: vi.fn(async () => ({ success: false, error: 'stopped after the prompt' })),
}))

import { generateStructuredResponse } from '@/lib/ai/client'
import { regenerateSingleSession } from '../regenerate'

// The live single-session path (replace mode), with the real loader against a fake
// database: a finished blank session must reach the prompt.
describe('regenerateSingleSession — off-programme work', () => {
    beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        current.fake = createFakeSupabase({
            tables: {
                workouts: [
                    {
                        id: 'planned1', user_id: 'u1', microcycle_id: 'mc1', scheduled_date: '2026-11-03',
                        is_completed: false, name: 'Planned lift', modality: 'LIFTING', coach_notes: null,
                    },
                    {
                        id: 'blank1', user_id: 'u1', source: 'blank', is_completed: true, name: 'Blank session',
                        modality: 'LIFTING', scheduled_date: '2026-10-30', actual_duration_minutes: 45, microcycle_id: null,
                    },
                ],
                microcycles: [{
                    id: 'mc1', user_id: 'u1', week_number: 1, start_date: '2026-11-02', end_date: '2026-11-08',
                    is_deload: false, target_rir: 2,
                    mesocycles: { id: 'meso1', goal: 'STRENGTH', name: 'Block', week_count: 6, is_active: true },
                }],
                profiles: [{
                    id: 'u1', lifting_experience: 'advanced', equipment_list: [], session_duration_minutes: 60,
                    benchmark_discovery_status: 'complete',
                }],
                athlete_injuries: [], athlete_benchmarks: [], recent_training_activity: [],
                exercise_sets: [{ workout_id: 'blank1', exercise_name: 'Sled Drag', actual_reps: 10, actual_weight_kg: 80 }],
                cardio_logs: [],
                session_assessments: [],
            } as never,
        })
        vi.mocked(generateStructuredResponse).mockClear()
    })

    it('hands the single-session generator the finished blank session', async () => {
        await regenerateSingleSession('planned1', 'LIFTING')
        expect(generateStructuredResponse).toHaveBeenCalledOnce()
        const { userPrompt } = vi.mocked(generateStructuredResponse).mock.calls[0][0]
        expect(userPrompt).toContain('OFF-PROGRAMME WORK ALREADY COMPLETED')
        expect(userPrompt).toContain('Sled Drag 1 sets, 10 reps, top 80kg')
    })

    it('leaves it out when it finished before last week began', async () => {
        current.fake.tables.workouts[1].scheduled_date = '2026-10-01'
        await regenerateSingleSession('planned1', 'LIFTING')
        const { userPrompt } = vi.mocked(generateStructuredResponse).mock.calls[0][0]
        expect(userPrompt).not.toContain('OFF-PROGRAMME')
    })
})
