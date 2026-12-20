"use client"

import { useEffect, useReducer, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { RestTimer, suggestRestSeconds } from "@/components/workout/RestTimer"
import { callAction, guardUnload, localDateString, NO_CONNECTION } from "@/components/workout/blank-session.state"
import { clearTrainSet, saveTrainSet } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { platesText } from "@/lib/train/loading"
import { ConfirmPanel } from "./ConfirmPanel"
import { focusSoon } from "./focus"
import { isSessionOver } from "./session-check"
import { SetRow } from "./SetRow"
import {
    canFinish,
    dayToSend,
    firstOpenItem,
    finishQuestion,
    hasUnsavedSets,
    readSet,
    refusal,
    setsFromSession,
    tickAction,
    trainSetsReducer,
    type TrainSet,
} from "./train-session.state"
import { browserStorage, keepUnsaved, restoreUnsaved } from "./unsaved-sets"
import { useMounted } from "./use-action"
import type { useFinish } from "./use-finish"
import type { Feel } from "./FeelingPicker"

const FINISH_ID = "train-finish"
const LIFT_ID = "train-lift"
const said = (error: string) => (error === NO_CONNECTION ? "No connection." : error)

/** Logs a lifting session one lift at a time: the numbers of each set are typed, and its tick saves them. */
export function LiftingLogger({ view, finishing, recheck, feel }: {
    view: TrainSessionView
    finishing: ReturnType<typeof useFinish>
    /** Reads the session again after a refusal that says it has ended. */
    recheck: () => Promise<void>
    feel: Feel
}) {
    const { rx, workout } = view
    const [sets, dispatch] = useReducer(trainSetsReducer, view, v =>
        restoreUnsaved(browserStorage(), v.workout.id, setsFromSession(v.rx, v.workout.exercise_sets)))
    const lifts = rx.items.flatMap((item, i) => (item.kind === "lift" ? [{ ...item, i }] : []))
    const [shown, setShown] = useState(() => firstOpenItem(sets))
    const at = Math.max(0, lifts.findIndex(l => l.i === shown))
    const lift = lifts[at]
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
        const result = await callAction(() => clearTrainSet({ workoutId: workout.id, setId: set.id }))
        if (!mounted.current) return
        if (result.success) {
            dispatch({ type: "cleared", id: set.id, no })
            return dispatch({ type: "badges", badges: result.data.badges })
        }
        dispatch({ type: "clearFailed", id: set.id, no, error: said(result.error) })
        if (isSessionOver(result.error)) await recheck()
    }

    const tick = (set: TrainSet) => {
        const action = tickAction(set)
        if (action === "save") void save(set)
        if (action === "clear") void clear(set)
    }

    const show = (item: number) => {
        setShown(item)
        focusSoon(LIFT_ID)
    }

    const finish = (confirmed: boolean) => {
        const check = canFinish(sets)
        finishing.setError(null)
        if (!check.ok) {
            setAsking(false)
            // The set in the way may be under a lift that is not on screen.
            if (check.item !== undefined && check.item !== lift.i) show(check.item)
            return setRefused(true)
        }
        if (check.unlogged > 0 && !confirmed) return setAsking(true)
        finishing.finish({ kind: "lifting" })
    }

    const reason = refusal(refused, sets)
    // Once it is no longer true it is over, so a later change does not bring it back by itself.
    if (refused && reason === null) setRefused(false)
    const message = reason ?? finishing.error

    const next = lifts[at + 1]
    const question = asking ? finishQuestion(sets) : null
    return (
        <div className={cn("space-y-6", rest && "pb-20")}>
            <section className="space-y-4">
                <div className="space-y-2">
                    <p className="text-xs font-mono text-cyan-400">Lift {at + 1} of {lifts.length}</p>
                    <h2 id={LIFT_ID} tabIndex={-1} className="scroll-mt-24 text-3xl font-space-grotesk font-bold leading-tight focus:outline-none">
                        {lift.exerciseName}
                    </h2>
                    <p className="text-sm font-inter text-neutral-300">{lift.why}</p>
                </div>
                <p className="text-sm font-inter text-neutral-300">Type what you did, then tap the tick to save the set.</p>
                <ol className="space-y-3">
                    {sets.filter(s => s.item === lift.i).map(set => (
                        <li key={set.id}>
                            <SetRow
                                set={set}
                                onType={(field, text) => dispatch({ type: "type", id: set.id, field, text })}
                                onTick={() => tick(set)}
                                onUndo={() => dispatch({ type: "cancel", id: set.id })}
                                disabled={finishing.busy}
                                plates={platesText(set.target.weight, rx.loading, lift.lift)}
                            />
                        </li>
                    ))}
                </ol>
                {feel(lift.lift, `How did ${lift.exerciseName} feel?`)}
            </section>

            <nav aria-label="Lifts" className="grid" style={{ gridTemplateColumns: `repeat(${lifts.length}, minmax(0, 1fr))` }}>
                {lifts.map(l => {
                    const own = sets.filter(s => s.item === l.i)
                    const done = own.filter(s => s.status === "saved").length
                    return (
                        <button
                            key={l.i}
                            type="button"
                            onClick={() => show(l.i)}
                            aria-current={l.i === lift.i ? "true" : undefined}
                            className={cn(
                                "min-h-14 px-1 border-t-2 text-xs font-inter",
                                l.i === lift.i ? "border-cyan-400 text-white" : "border-[#333333] text-neutral-400",
                            )}
                        >
                            <span className="block break-words">{l.exerciseName}</span>
                            <span className="font-mono">{done}/{own.length}</span>
                        </button>
                    )
                })}
            </nav>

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
                    {next && (
                        <Button onClick={() => show(next.i)} disabled={finishing.busy} className="w-full h-14">Next lift</Button>
                    )}
                    <Button
                        id={FINISH_ID}
                        variant={next ? "outline" : "default"}
                        onClick={() => finish(false)}
                        disabled={finishing.busy}
                        className="w-full h-14"
                    >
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
