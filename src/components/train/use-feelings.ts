"use client"

import { useEffect, useState } from "react"
import { callAction, guardUnload } from "@/components/workout/blank-session.state"
import { saveTrainFeeling } from "@/lib/actions/train-feelings.actions"
import { createFeelingSaver, type FeelingEntry } from "./feelings.state"

/**
 * The faces and notes changed on this screen, over the ones it was opened with. Held above the
 * lifts, because only one lift is on screen at a time and its answer may come after he moved on.
 */
export function useFeelings(workoutId: string) {
    const [changed, setChanged] = useState<Record<string, FeelingEntry>>({})
    const [saver] = useState(() => createFeelingSaver(
        (part, feeling) => callAction(() => saveTrainFeeling({ workoutId, part, ...feeling })),
        (part, entry) => setChanged(all => ({ ...all, [part]: entry })),
    ))

    const unsaved = Object.values(changed).some(e => e.status !== "saved")
    useEffect(() => {
        if (!unsaved) return
        return guardUnload(window)
    }, [unsaved])

    return { changed, ...saver }
}
