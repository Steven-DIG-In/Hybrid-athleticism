"use client"

import { useRef } from "react"
import type { ActionResult } from "@/lib/types/training.types"
import { callAction, localDateString } from "@/components/workout/blank-session.state"
import { finishTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionInput, TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { finishSafely, type Ended } from "./session-check"
import { browserStorage, forgetUnsaved } from "./unsaved-sets"
import { useAction } from "./use-action"

/** Finish for both loggers. `read` reads the session again when it may have ended already. */
export function useFinish({ workoutId, read, onEnded }: {
    workoutId: string
    read: () => Promise<ActionResult<TrainSessionView>>
    onEnded: (ended: Ended) => void
}) {
    const { run, busy, error, setError } = useAction()
    const lost = useRef(false)

    const finish = (input: TrainSessionInput) => {
        const today = localDateString()
        void run(async (): Promise<ActionResult<Ended>> => {
            const answer = await finishSafely({
                lost: lost.current,
                read,
                finish: () => callAction(() => finishTrainSession(workoutId, input, today)),
            })
            lost.current = answer.kind === "failed" && answer.lost
            if (answer.kind === "failed") return { success: false, error: answer.error }
            forgetUnsaved(browserStorage(), workoutId)
            return { success: true, data: answer }
        }, { done: onEnded })
    }
    return { finish, busy, error, setError }
}
