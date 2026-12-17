"use client"

import { useEffect, useState } from "react"
import { guardUnload } from "@/components/workout/blank-session.state"
import { createFeelingSaver, keepFeelings, keptFeelings, sendFeeling, type FeelingEntry } from "./feelings.state"
import { browserStorage } from "./unsaved-sets"

/**
 * The faces and notes changed on this screen, over the ones it was opened with. Held above the
 * lifts, because only one lift is on screen at a time and its answer may come after he moved on.
 */
export function useFeelings(workoutId: string) {
    const [changed, setChanged] = useState<Record<string, FeelingEntry>>({})
    const [saver] = useState(() => {
        const entries: Record<string, FeelingEntry> = {}
        return createFeelingSaver(
            (part, feeling) => sendFeeling(workoutId, part, feeling),
            (part, entry) => {
                // Kept here and not in an effect: the answer may come after he has left the screen.
                entries[part] = entry
                keepFeelings(browserStorage(), workoutId, entries)
                setChanged({ ...entries })
            },
        )
    })

    // What an earlier visit could not save is sent again, and so is whatever failed once there is signal.
    useEffect(() => {
        for (const [part, feeling] of keptFeelings(browserStorage(), workoutId)) saver.change(part, feeling)
        window.addEventListener("online", saver.retry)
        return () => window.removeEventListener("online", saver.retry)
    }, [saver, workoutId])

    const unsaved = Object.values(changed).some(e => e.status !== "saved")
    useEffect(() => {
        if (!unsaved) return
        return guardUnload(window)
    }, [unsaved])

    return { changed, ...saver }
}
