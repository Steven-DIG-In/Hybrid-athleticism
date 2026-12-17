"use client"

import { useEffect, useReducer, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { RestTimer, suggestRestSeconds } from "@/components/workout/RestTimer"
import { callAction, guardUnload, localDateString, NO_CONNECTION } from "@/components/workout/blank-session.state"
import { clearTrainSet, saveTrainSet } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { ConfirmPanel } from "./ConfirmPanel"
import { focusSoon } from "./focus"
import { CountsMark, LiftSections } from "./LiftSections"
import { isSessionOver } from "./session-check"
import { SetEditor } from "./SetEditor"
import {
    canClear,
    canFinish,
    dayToSend,
    failureText,
    finishQuestion,
    hasUnsavedSets,
    readSet,
    refusal,
    setLabel,
    setsFromSession,
    tapAction,
    trainSetsReducer,
    type TrainSet,
} from "./train-session.state"
import { browserStorage, keepUnsaved, restoreUnsaved } from "./unsaved-sets"
import { useMounted } from "./use-action"
import type { useFinish } from "./use-finish"

const TAP_HINT = { save: "Log", open: "Change", wait: "Saving" }
const FINISH_ID = "train-finish"
const said = (error: string) => (error === NO_CONNECTION ? "No connection." : error)

/** Logs a lifting session one set at a time: a tap saves the set as shown. */
export function LiftingLogger({ view, finishing, recheck }: {
    view: TrainSessionView
    finishing: ReturnType<typeof useFinish>
    /** Reads the session again after a refusal that says it has ended. */
    recheck: () => Promise<void>
}) {
    const { rx, workout } = view
    const [sets, dispatch] = useReducer(trainSetsReducer, view, v =>
        restoreUnsaved(browserStorage(), v.workout.id, setsFromSession(v.rx, v.workout.exercise_sets)))
    const [rest, setRest] = useState<{ key: number; seconds: number } | null>(null)
    const [asking, setAsking] = useState(false)
    const [refused, setRefused] = useState(false)
    const saves = useRef(0)
    const mounted = useMounted()

    // Unsaved sets are kept on the phone, and come back as "not saved yet" on the next visit.
    useEffect(() => keepUnsaved(browserStorage(), workout.id, sets), [workout.id, sets])

    const unsaved = hasUnsavedSets(sets)
    useEffect(() => {
        if (!unsaved) return
        return guardUnload(window)
    }, [unsaved])

    const save = async (set: TrainSet) => {
        const read = readSet(set)
        if (!read.ok) return dispatch({ type: "invalid", id: set.id, error: read.error })
        const day = dayToSend(set, read, localDateString())
        finishing.setError(null)
        const no = ++saves.current
        dispatch({ type: "save", id: set.id, no, reps: read.reps, weight: read.weight, day })
        if (set.editing) focusSoon(`${set.id}-button`)
        // Only the first time: changing a logged set, or trying it again, is not a new effort.
        if (set.status === "planned") setRest({ key: no, seconds: suggestRestSeconds(set.target.reps, null) })
        const result = await callAction(() => saveTrainSet({
            workoutId: workout.id, setId: set.id, reps: read.reps, weightKg: read.weight, today: day,
        }))
        if (!mounted.current) return
        dispatch(result.success
            ? { type: "saved", id: set.id, no, isPr: result.data.isPr }
            : { type: "failed", id: set.id, no, error: said(result.error) })
        if (result.success && result.data.badges) dispatch({ type: "badges", badges: result.data.badges })
        if (!result.success && isSessionOver(result.error)) await recheck()
    }

    const clear = async (set: TrainSet) => {
        finishing.setError(null)
        const no = ++saves.current
        dispatch({ type: "clear", id: set.id, no })
        focusSoon(`${set.id}-button`)
        const result = await callAction(() => clearTrainSet({ workoutId: workout.id, setId: set.id }))
        if (!mounted.current) return
        if (result.success) {
            dispatch({ type: "cleared", id: set.id, no })
            return dispatch({ type: "badges", badges: result.data.badges })
        }
        dispatch({ type: "clearFailed", id: set.id, no, error: said(result.error) })
        if (isSessionOver(result.error)) await recheck()
    }

    const open = (set: TrainSet) => {
        dispatch({ type: "open", id: set.id })
        focusSoon(`${set.id}-weight`)
    }
    const tap = (set: TrainSet) => {
        const action = tapAction(set)
        if (action === "save") void save(set)
        if (action === "open") open(set)
    }

    const finish = (confirmed: boolean) => {
        const check = canFinish(sets)
        finishing.setError(null)
        if (!check.ok) {
            setAsking(false)
            return setRefused(true)
        }
        if (check.unlogged > 0 && !confirmed) return setAsking(true)
        finishing.finish({ kind: "lifting" })
    }

    const reason = refusal(refused, sets)
    // Once it is no longer true it is over, so a later change does not bring it back by itself.
    if (refused && reason === null) setRefused(false)
    const message = reason ?? finishing.error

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
                                cancel={{
                                    label: "Cancel",
                                    onClick: () => {
                                        dispatch({ type: "cancel", id: set.id })
                                        focusSoon(`${set.id}-button`)
                                    },
                                }}
                                onNotDone={canClear(set) ? () => void clear(set) : undefined}
                                disabled={finishing.busy}
                            />
                        ) : (
                            <div className="flex gap-2">
                                <button
                                    id={`${set.id}-button`}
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
                                    onClick={() => open(set)}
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
                            {(set.status === "saving" || set.clearing) && "Saving..."}
                            {set.status === "saved" && !set.clearing && "Saved"}
                            {set.status === "saved" && !set.clearing && set.isPr && (
                                <span className="ml-2 font-semibold text-amber-300">Personal best</span>
                            )}
                            {set.status === "failed" && <span className="text-amber-300">{failureText(set)}</span>}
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
                    onNo={() => {
                        setAsking(false)
                        focusSoon(FINISH_ID)
                    }}
                    busy={finishing.busy}
                    error={finishing.error}
                    takeFocus
                />
            ) : (
                <div className="space-y-3">
                    {message && <p role="alert" className="text-sm font-inter text-red-400">{message}</p>}
                    <Button id={FINISH_ID} onClick={() => finish(false)} disabled={finishing.busy} className="w-full h-14">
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
