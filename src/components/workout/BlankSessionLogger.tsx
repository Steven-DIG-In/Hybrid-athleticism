"use client"

import { useEffect, useReducer, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { RIRSlider } from "@/components/ui/slider"
import { RestTimer, suggestRestSeconds } from "@/components/workout/RestTimer"
import { SessionSummary } from "@/components/workout/SessionSummary"
import { MovementInput } from "@/components/workout/MovementInput"
import { SessionRankingCard } from "@/components/workout/SessionRankingCard"
import { MaxChangePrompt } from "@/components/workout/MaxChangePrompt"
import {
    callAction,
    canDeleteSet,
    canEndSession,
    fromServerSets,
    groupByMovement,
    guardUnload,
    hasUnsavedSets,
    loggedRows,
    setsReducer,
    toggleRir,
    type LocalSet,
} from "@/components/workout/blank-session.state"
import {
    addBlankSet,
    deleteBlankSet,
    discardBlankSession,
    endBlankSession,
    type EndBlankSessionResult,
} from "@/lib/actions/blank-session.actions"
import { parseNumberInput, type MovementSuggestion } from "@/lib/actions/blank-session.helpers"
import type { ExerciseSet } from "@/lib/types/database.types"
import type { WorkoutWithSets } from "@/lib/types/training.types"

const restoreSets = (rows: ExerciseSet[]) => fromServerSets(loggedRows(rows))

export function BlankSessionLogger({
    workout,
    suggestions,
}: {
    workout: WorkoutWithSets
    suggestions: MovementSuggestion[]
}) {
    const router = useRouter()
    const [sets, dispatch] = useReducer(setsReducer, workout.exercise_sets, restoreSets)
    const [movement, setMovement] = useState("")
    const [reps, setReps] = useState("")
    const [weight, setWeight] = useState("")
    const [rir, setRir] = useState<number | null>(null)
    const [restSeconds, setRestSeconds] = useState<number | null>(null)
    const [formError, setFormError] = useState<string | null>(null)
    const [ended, setEnded] = useState<EndBlankSessionResult | null>(null)
    const [isPending, startTransition] = useTransition()

    // Nothing is stored offline, so an unsaved set lives only in this tab. Warn before the tab goes.
    const unsaved = hasUnsavedSets(sets)
    useEffect(() => {
        if (!unsaved) return
        return guardUnload(window)
    }, [unsaved])

    const save = async (set: Omit<LocalSet, "status">) => {
        const result = await callAction(() => addBlankSet({
            clientSetId: set.clientSetId,
            workoutId: workout.id,
            exerciseName: set.exerciseName,
            actualReps: set.reps,
            actualWeightKg: set.weightKg,
            rirActual: set.rir,
        }))
        if (result.success) {
            dispatch({ type: "saved", clientSetId: set.clientSetId, exerciseName: result.data.exercise_name })
        } else {
            dispatch({ type: "failed", clientSetId: set.clientSetId, error: result.error })
        }
    }

    const addSet = () => {
        const parsedReps = parseNumberInput(reps)
        const parsedWeight = parseNumberInput(weight)
        if (!movement.trim()) return setFormError("Enter a movement.")
        if (parsedReps === null || parsedReps === "invalid" || !Number.isInteger(parsedReps) || parsedReps < 1) {
            return setFormError("Enter reps as a whole number.")
        }
        if (parsedWeight === "invalid") return setFormError("Weight must be a number. Leave it empty for bodyweight.")

        setFormError(null)
        const set = {
            clientSetId: crypto.randomUUID(),
            exerciseName: movement.trim(),
            reps: parsedReps,
            weightKg: parsedWeight,
            rir,
        }
        dispatch({ type: "add", set })
        setRestSeconds(suggestRestSeconds(parsedReps, rir))
        void save(set)
    }

    const retry = (set: LocalSet) => {
        dispatch({ type: "retry", clientSetId: set.clientSetId })
        void save(set)
    }

    const remove = (set: LocalSet) => {
        if (!canDeleteSet(set)) return
        setFormError(null)
        // Always through the server, failed sets included: a failed insert may have
        // landed with only its response lost, and a local-only removal would orphan it.
        startTransition(async () => {
            const result = await callAction(() => deleteBlankSet(workout.id, set.clientSetId))
            if (result.success) dispatch({ type: "removed", clientSetId: set.clientSetId })
            else setFormError(`Could not delete that set: ${result.error}`)
        })
    }

    const end = () => {
        const check = canEndSession(sets)
        if (!check.ok) return setFormError(check.reason)
        setFormError(null)
        startTransition(async () => {
            const result = await callAction(() => endBlankSession(workout.id))
            if (result.success) setEnded(result.data)
            else setFormError(`Could not end the session: ${result.error}`)
        })
    }

    const discard = () => {
        if (!window.confirm("Discard this session? Its sets will be deleted.")) return
        setFormError(null)
        startTransition(async () => {
            const result = await callAction(() => discardBlankSession(workout.id))
            if (result.success) router.push("/dashboard")
            else setFormError(`Could not discard the session: ${result.error}`)
        })
    }

    if (ended) {
        return (
            <SessionSummary
                entries={[]}
                durationMinutes={ended.durationMinutes}
                onDone={() => router.push("/dashboard")}
            >
                <div className="space-y-4">
                    <SessionRankingCard workoutId={workout.id} initial={null} autoRank />
                    <MaxChangePrompt suggestions={ended.maxSuggestions} />
                </div>
            </SessionSummary>
        )
    }

    return (
        <div className="min-h-screen bg-black text-white pb-44">
            {restSeconds != null && (
                <RestTimer suggestedSeconds={restSeconds} onDismiss={() => setRestSeconds(null)} />
            )}

            <div className="max-w-lg mx-auto px-4 py-6 space-y-6">
                <div className="flex items-center justify-between">
                    <h1 className="text-xl font-space-grotesk font-bold">Blank Session</h1>
                    <button
                        type="button"
                        onClick={discard}
                        disabled={isPending}
                        className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 hover:text-red-400 h-11 px-2"
                    >
                        Discard
                    </button>
                </div>

                {groupByMovement(sets).map(group => (
                    <div key={group.name} className="border border-[#222222] bg-[#0a0a0a]">
                        <p className="px-4 pt-3 font-space-grotesk font-bold">{group.name}</p>
                        <ul className="p-2">
                            {group.sets.map((set, i) => (
                                <li key={set.clientSetId} className="flex flex-wrap items-center gap-x-3 px-2 min-h-11">
                                    <span className="text-[11px] font-mono text-neutral-600 w-5">{i + 1}</span>
                                    <span className="flex-1 text-sm font-inter text-neutral-200">
                                        {set.reps} × {set.weightKg != null ? `${set.weightKg} kg` : "BW"}
                                        {set.rir != null ? ` · RIR ${set.rir}` : ""}
                                    </span>
                                    {set.status === "saving" && (
                                        <span className="text-[10px] font-mono text-neutral-500">Saving</span>
                                    )}
                                    {set.status === "failed" && (
                                        <button
                                            type="button"
                                            onClick={() => retry(set)}
                                            className="text-[11px] font-mono text-amber-400 border border-amber-500/40 px-2 h-9"
                                        >
                                            Unsaved · Retry
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => remove(set)}
                                        disabled={!canDeleteSet(set) || isPending}
                                        aria-label="Delete set"
                                        className="text-neutral-600 hover:text-red-400 disabled:opacity-30 disabled:hover:text-neutral-600 w-9 h-9 flex items-center justify-center"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                    {set.status === "failed" && set.error && (
                                        <p className="basis-full pl-8 pb-2 text-[11px] font-inter text-amber-400/80">{set.error}</p>
                                    )}
                                </li>
                            ))}
                        </ul>
                        <button
                            type="button"
                            onClick={() => setMovement(group.name)}
                            className="w-full text-[11px] font-mono uppercase tracking-wider text-cyan-500 h-10 border-t border-[#1a1a1a]"
                        >
                            Add another set
                        </button>
                    </div>
                ))}

                <div className="border border-[#222222] bg-[#0a0a0a] p-4 space-y-3">
                    <MovementInput value={movement} onChange={setMovement} suggestions={suggestions} />
                    <div className="grid grid-cols-2 gap-3">
                        <input
                            inputMode="numeric"
                            value={reps}
                            onChange={(e) => setReps(e.target.value)}
                            placeholder="Reps"
                            aria-label="Reps"
                            className="w-full min-w-0 bg-[#111] border border-[#2a2a2a] px-3 h-12 text-base font-inter text-white focus:border-cyan-500/50 focus:outline-none"
                        />
                        <input
                            inputMode="decimal"
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            placeholder="kg (empty = BW)"
                            aria-label="Weight in kilograms"
                            className="w-full min-w-0 bg-[#111] border border-[#2a2a2a] px-3 h-12 text-base font-inter text-white focus:border-cyan-500/50 focus:outline-none"
                        />
                    </div>
                    {/* -1 selects nothing, so RIR stays optional; tapping the chosen value clears it. */}
                    <RIRSlider value={rir ?? -1} onChange={(picked) => setRir(toggleRir(rir, picked))} />
                    {formError && <p className="text-xs font-inter text-red-400">{formError}</p>}
                </div>
            </div>

            <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/90 to-transparent">
                <div className="max-w-lg mx-auto flex gap-3">
                    <Button onClick={addSet} disabled={isPending} className="flex-1 h-14">Add Set</Button>
                    <Button onClick={end} variant="outline" disabled={isPending} className="flex-1 h-14">
                        End Protocol
                    </Button>
                </div>
            </div>
        </div>
    )
}
