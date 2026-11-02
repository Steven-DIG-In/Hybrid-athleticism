import type { MaxSuggestion } from '@/lib/training/max-suggestion'
import type { ActionResult } from '@/lib/types/training.types'

export type MaxDecision = 'accept' | 'decline'

export type MaxOutcome =
    | { status: 'declined' }
    | { status: 'accepted' }
    | { status: 'failed'; error: string }

/**
 * Accept calls the action; decline writes nothing, by not having anything to call.
 * Lives outside the .tsx so that claim has a test.
 *
 * With no signal a Server Action rejects instead of returning a result. That is
 * reported as a failure so the prompt stays open, not thrown to the error boundary.
 */
export async function resolveMaxDecision(
    decision: MaxDecision,
    suggestion: MaxSuggestion,
    accept: (exercise: string, trainingMaxKg: number) => Promise<ActionResult<unknown>>,
): Promise<MaxOutcome> {
    if (decision === 'decline') return { status: 'declined' }
    try {
        const result = await accept(suggestion.exercise, suggestion.suggestedKg)
        return result.success ? { status: 'accepted' } : { status: 'failed', error: result.error }
    } catch {
        return { status: 'failed', error: 'No connection' }
    }
}
