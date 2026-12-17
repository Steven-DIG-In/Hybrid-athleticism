"use client"

import { useCallback, useState } from "react"
import { getTrainSession } from "@/lib/actions/train-sessions.actions"
import { isLifting } from "@/lib/actions/train-sessions.helpers"
import { DiscardSession } from "./DiscardSession"
import { FinishedSession } from "./FinishedSession"
import { LiftingLogger } from "./LiftingLogger"
import { LoadView } from "./LoadView"
import { RowLogger } from "./RowLogger"
import { SessionResult } from "./SessionResult"
import { useLoad } from "./use-load"

/** One session: logged while it is open, read or corrected once it is finished. */
export function SessionScreen({ workoutId }: { workoutId: string }) {
    const load = useCallback(() => getTrainSession(workoutId), [workoutId])
    const { state, retry } = useLoad(load)
    /** Set by finishing or correcting here. */
    const [result, setResult] = useState<string[] | null>(null)

    return (
        <LoadView state={state} retry={retry}>
            {view => {
                const Logger = isLifting(view.rx) ? LiftingLogger : RowLogger
                return (
                    <div className="space-y-6">
                        <div className="space-y-1">
                            <p className="text-sm font-inter text-neutral-400">
                                {view.programName}{view.rx.variant === "short" && " (short version)"}
                            </p>
                            <h1 className="text-xl font-space-grotesk font-bold">{view.rx.name}</h1>
                            {!result && !view.finished && <DiscardSession workoutId={workoutId} />}
                        </div>
                        {result ? (
                            <SessionResult reasons={result} justSaved />
                        ) : view.finished ? (
                            <FinishedSession view={view} onCorrected={setResult} />
                        ) : (
                            <Logger view={view} onFinished={setResult} />
                        )}
                    </div>
                )
            }}
        </LoadView>
    )
}
