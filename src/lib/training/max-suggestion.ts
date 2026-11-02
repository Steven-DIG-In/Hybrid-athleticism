/**
 * Pure: which main-lift training maxes do these logged sets argue for raising?
 *
 * Nothing here writes. A suggestion only becomes a training max when the athlete
 * accepts it. Lowering is deliberately never suggested: an off-programme session
 * is often a light day, and a light day is not evidence of lost strength.
 */

import { normalizeExerciseKey, type MainLiftKey } from '@/lib/training/exercise-key'
import { trainingMaxSkill } from '@/lib/skills/domains/strength/training-max-estimation'

/** Above this the rep-based estimate is too loose to move a training max. */
const MAX_REPS_FOR_ESTIMATE = 10
/** Smallest change worth interrupting the athlete for: one plate-pair jump. */
const MIN_INCREASE_KG = 2.5

export interface LoggedSet {
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
    rir_actual: number | null
}

export type CurrentMaxes = Record<string, { trainingMaxKg: number } | undefined>

export interface MaxSuggestion {
    exercise: string
    liftKey: MainLiftKey
    currentKg: number
    suggestedKg: number
    evidence: { weightKg: number; reps: number; rirActual: number | null }
}

export function suggestMaxChanges(sets: LoggedSet[], currentMaxes: CurrentMaxes): MaxSuggestion[] {
    const best = new Map<MainLiftKey, MaxSuggestion>()

    for (const set of sets) {
        const liftKey = normalizeExerciseKey(set.exercise_name)
        const weightKg = set.actual_weight_kg
        const reps = set.actual_reps
        if (!liftKey || weightKg == null || weightKg <= 0 || reps == null) continue
        if (reps < 1 || reps > MAX_REPS_FOR_ESTIMATE) continue

        const currentKg = currentMaxes[liftKey]?.trainingMaxKg
        if (currentKg == null) continue

        const rpe = set.rir_actual != null ? 10 - set.rir_actual : undefined
        const { trainingMax } = trainingMaxSkill.execute({ weightKg, reps, rpe })
        if (trainingMax - currentKg < MIN_INCREASE_KG) continue

        const held = best.get(liftKey)
        if (held && held.suggestedKg >= trainingMax) continue
        best.set(liftKey, {
            exercise: set.exercise_name,
            liftKey,
            currentKg,
            suggestedKg: trainingMax,
            evidence: { weightKg, reps, rirActual: set.rir_actual },
        })
    }

    return [...best.values()]
}
