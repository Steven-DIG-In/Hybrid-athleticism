import { describe, expect, it, vi } from 'vitest'
import { resolveMaxDecision } from '../max-prompt.state'
import type { MaxSuggestion } from '@/lib/training/max-suggestion'

const suggestion: MaxSuggestion = {
    exercise: 'Back Squat', liftKey: 'back_squat', currentKg: 100, suggestedKg: 119,
    evidence: { weightKg: 120, reps: 3, rirActual: null },
}

describe('resolveMaxDecision', () => {
    it('accept calls the action with the suggested value', async () => {
        const accept = vi.fn(async () => ({ success: true as const, data: null }))
        expect(await resolveMaxDecision('accept', suggestion, accept)).toEqual({ status: 'accepted' })
        expect(accept).toHaveBeenCalledExactlyOnceWith('Back Squat', 119)
    })

    it('decline writes nothing', async () => {
        const accept = vi.fn(async () => ({ success: true as const, data: null }))
        expect(await resolveMaxDecision('decline', suggestion, accept)).toEqual({ status: 'declined' })
        expect(accept).not.toHaveBeenCalled()
    })

    it('reports a failed accept so the prompt can stay open', async () => {
        const accept = vi.fn(async () => ({ success: false as const, error: 'nope' }))
        expect(await resolveMaxDecision('accept', suggestion, accept)).toEqual({ status: 'failed', error: 'nope' })
    })

    it('reports a rejected accept, such as a dropped connection, instead of throwing', async () => {
        const accept = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
        await expect(resolveMaxDecision('accept', suggestion, accept)).resolves.toEqual({
            status: 'failed', error: 'No connection',
        })
        expect(accept).toHaveBeenCalledExactlyOnceWith('Back Squat', 119)
    })
})
