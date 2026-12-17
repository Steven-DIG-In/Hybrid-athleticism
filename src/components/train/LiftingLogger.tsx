"use client"

import { useEffect, useReducer, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { RestTimer, suggestRestSeconds } from "@/components/workout/RestTimer"
import { callAction, guardUnload, localDateString, NO_CONNECTION } from "@/components/workout/blank-session.state"
import { finishTrainSession, saveTrainSet } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { ConfirmPanel } from "./ConfirmPanel"
import { CountsMark, LiftSections } from "./LiftSections"
import { SetEditor } from "./SetEditor"
import {
    canFinish,
    finishQuestion,
    hasUnsavedSets,
    readSet,
    setLabel,
    setsFromSession,
    tapAction,
    trainSetsReducer,
    type TrainSet,
} from "./train-session.state"
import { useAction, useMounted } from "./use-action"

const TAP_HINT = { save: "Log", open: "Change", wait: "Saving" }

/** Logs a lifting session one set at a time: a tap saves the set as shown. */
export function LiftingLogger({ view, onFinished }: { view: TrainSessionView; onFinished: (reasons: string[]) => void }) {
    const { rx, workout } = view
    const [sets, dispatch] = useReducer(trainSetsReducer, view, v => setsFromSession(v.rx, v.workout.exercise_sets))
    const [rest, setRest] = useState<{ key: number; seconds: number } | null>(null)
    const [asking, setAsking] = useState(false)
    const finishing = useAction()
    const saves = useRef(0)
    const mounted = useMounted()

    // Nothing is stored offline, so an unsaved set lives only in this tab.
    const unsaved = hasUnsavedSets(sets)
    useEffect(() => {
        if (!unsaved) return
        return guardUnload(window)
    }, [unsaved])

    const save = async (set: TrainSet) => {
        const read = readSet(set)
        if (!read.ok) return dispatch({ type: "invalid", id: set.id, error: read.error })
        // What stopped him from finishing may be this very set.
        finishing.setError(null)
        const no = ++saves.current
        dispatch({ type: "save", id: set.id, no, reps: read.reps, weight: read.weight })
        // Only the first time: changing a logged set, or trying it again, is not a new effort.
        if (set.status === "planned") setRest({ key: no, seconds: suggestRestSeconds(set.target.reps, null) })
        const result = await callAction(() => saveTrainSet({
            workoutId: workout.id, setId: set.id, reps: read.reps, weightKg: read.weight, today: localDateString(),
        }))
        if (!mounted.current) return
        dispatch(result.success
            ? { type: "saved", id: set.id, no, isPr: result.data.isPr }
            : { type: "failed", id: set.id, no, error: result.error === NO_CONNECTION ? "No connection." : result.error })
    }

    const tap = (set: TrainSet) => {
        const action = tapAction(set)
        if (action === "save") void save(set)
        if (action === "open") dispatch({ type: "open", id: set.id })
    }

    const finish = (confirmed: boolean) => {
        const check = canFinish(sets)
        if (!check.ok) {
            setAsking(false)
            return finishing.setError(check.reason)
        }
        if (check.unlogged > 0 && !confirmed) {
            finishing.setError(null)
            return setAsking(true)
        }
        void finishing.run(
            () => finishTrainSession(workout.id, { kind: "lifting" }, localDateString()),
            { done: ({ reasons }) => onFinished(reasons) },
        )
    }

    const question = asking ? finishQuestion(sets) : null
    return (
        <div className={cn("space-y-6", rest && "pb-20")}>
            <p className="text-sm font-inter text-neutral-300">Tap a set to log it as shown, or edit it first.</p>
            <LiftSections rx={rx} sets={sets}>
                {set => (
                    <div className="space-y-1">
                        <CountsMark set={set} />
                        {set.editing ? (
                            <SetEditor
                                set={set}
                                step={rx.loading.step}
                                onType={(field, text) => dispatch({ type: "type", id: set.id, field, text })}
                                save={{ label: "Save set", onClick: () => void save(set) }}
                                cancel={{ label: "Cancel", onClick: () => dispatch({ type: "cancel", id: set.id }) }}
                            />
                        ) : (
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => tap(set)}
                                    disabled={finishing.busy}
                                    aria-label={`${TAP_HINT[tapAction(set)]} set ${set.setNumber}: ${setLabel(set)}`}
                                    className={cn(
                                        "flex-1 min-h-14 px-3 flex items-center gap-3 border text-left text-base font-inter",
                                        set.status === "saved" && "border-emerald-500/40 bg-emerald-950/20 text-emerald-100",
                                        set.status === "failed" && "border-amber-500/60 text-amber-200",
                                        (set.status === "planned" || set.status === "saving") && "border-[#333333] text-white",
                                    )}
                                >
                                    <span className="w-4 text-xs font-mono text-neutral-400">{set.setNumber}</span>
                                    {setLabel(set)}
                                </button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => dispatch({ type: "open", id: set.id })}
                                    disabled={finishing.busy}
                                    aria-label={`Edit set ${set.setNumber}`}
                                    className="h-14 px-4"
                                >
                                    Edit
                                </Button>
                            </div>
                        )}
                        {/* Always there, because a live region added together with its text is not read out. */}
                        <p role="status" className="text-xs font-inter text-neutral-300">
                            {set.status === "saving" && "Saving..."}
                            {set.status === "saved" && "Saved"}
                            {set.status === "saved" && set.isPr && (
                                <span className="ml-2 font-semibold text-amber-300">Personal best</span>
                            )}
                            {set.status === "failed" && !set.editing && (
                                <span className="text-amber-300">Not saved. {set.error} Tap the set to try again.</span>
                            )}
                        </p>
                    </div>
                )}
            </LiftSections>

            {question ? (
                <ConfirmPanel
                    question={question}
                    yes="Finish"
                    no="Keep going"
                    onYes={() => finish(true)}
                    onNo={() => setAsking(false)}
                    busy={finishing.busy}
                    error={finishing.error}
                    takeFocus
                />
            ) : (
                <div className="space-y-3">
                    {finishing.error && <p role="alert" className="text-sm font-inter text-red-400">{finishing.error}</p>}
                    <Button onClick={() => finish(false)} disabled={finishing.busy} className="w-full h-14">
                        {finishing.busy ? "Finishing..." : "Finish"}
                    </Button>
                </div>
            )}

            {rest && (
                <RestTimer key={rest.key} suggestedSeconds={rest.seconds} onDismiss={() => setRest(null)} compact />
            )}
        </div>
    )
}
