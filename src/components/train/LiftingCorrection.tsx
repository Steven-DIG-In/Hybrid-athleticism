"use client"

import { useReducer } from "react"
import { Button } from "@/components/ui/button"
import { correctTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { inputStep } from "@/lib/train/loading"
import { focusSoon } from "./focus"
import { CountsMark, LiftSections } from "./LiftSections"
import { SetEditor } from "./SetEditor"
import { correctionFrom, readSet, setLabel, setsFromSession, trainSetsReducer, type TrainSet } from "./train-session.state"
import { useAction } from "./use-action"

/** The sets of a finished session, changed together and sent once. */
export function LiftingCorrection({
    view,
    onCorrected,
    onCancel,
}: {
    view: TrainSessionView
    onCorrected: (reasons: string[]) => void
    onCancel: () => void
}) {
    const { rx, workout } = view
    const [sets, dispatch] = useReducer(
        trainSetsReducer, view, v => setsFromSession(v.rx, v.workout.exercise_sets, { correcting: true }),
    )
    const { run, busy, error, setError } = useAction()

    const close = (type: "close" | "cancel", set: TrainSet) => {
        dispatch({ type, id: set.id })
        focusSoon(`${set.id}-button`)
    }
    const keep = (set: TrainSet) => {
        const empty = set.weightText.trim() === "" && set.repsText.trim() === ""
        const read = readSet(set)
        if (read.ok || (empty && set.status === "planned")) close("close", set)
        else dispatch({ type: "invalid", id: set.id, error: read.error })
    }

    const save = () => {
        const correction = correctionFrom(sets)
        if (!correction.ok) {
            for (const [id, message] of Object.entries(correction.errors)) dispatch({ type: "invalid", id, error: message })
            return setError("Some sets need another look.")
        }
        if (correction.changes.length === 0) return setError("You have not changed anything.")
        void run(
            () => correctTrainSession(workout.id, { kind: "lifting" }, correction.changes),
            { done: ({ reasons }) => onCorrected(reasons) },
        )
    }

    return (
        <div className="space-y-6">
            <p className="text-sm font-inter text-neutral-300">Change the sets that are wrong, then save them together.</p>
            <LiftSections rx={rx} sets={sets}>
                {set => (
                    <div className="space-y-1">
                        <CountsMark set={set} />
                        {set.editing ? (
                            <SetEditor
                                set={set}
                                step={inputStep(rx.loading)}
                                onType={(field, text) => dispatch({ type: "type", id: set.id, field, text })}
                                save={{ label: "Keep", onClick: () => keep(set) }}
                                cancel={{ label: "Undo", onClick: () => close("cancel", set) }}
                                disabled={busy}
                            />
                        ) : (
                            <button
                                id={`${set.id}-button`}
                                type="button"
                                onClick={() => {
                                    dispatch({ type: "open", id: set.id })
                                    focusSoon(`${set.id}-weight`)
                                }}
                                disabled={busy}
                                aria-label={`Change set ${set.setNumber}: ${setLabel(set)}`}
                                className="w-full min-h-14 px-3 flex items-center gap-3 border border-[#333333] text-left text-base font-inter"
                            >
                                <span className="w-4 text-xs font-mono text-neutral-400">{set.setNumber}</span>
                                {setLabel(set)}
                            </button>
                        )}
                    </div>
                )}
            </LiftSections>
            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            <div className="space-y-3">
                <Button onClick={save} disabled={busy} className="w-full h-14">{busy ? "Saving..." : "Save correction"}</Button>
                <Button variant="outline" onClick={onCancel} disabled={busy} className="w-full">Cancel</Button>
            </div>
        </div>
    )
}
