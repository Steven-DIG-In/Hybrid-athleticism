"use client"

import { useEffect, useState } from "react"
import { guardUnload } from "@/components/workout/blank-session.state"
import { createFeelingSaver, keepFeelings, keptFeelings, sendFeeling, type FeelingEntry } from "./feelings.state"
import { browserStorage } from "./unsaved-sets"

/**
 * The newest visit to each session. Only that one writes to the phone: a save left hanging by an
 * earlier visit may fail late, and would put back a face he has changed since.
 */
const newestVisit = new Map<string, symbol>()

/**
 * The faces and notes changed on this screen, over the ones it was opened with. Held above the
 * lifts, because only one lift is on screen at a time and its answer may come after he moved on.
 */
export function useFeelings(workoutId: string) {
    const [changed, setChanged] = useState<Record<string, FeelingEntry>>({})
    const [{ visit, saver }] = useState(() => {
        const visit = Symbol(workoutId)
        const entries: Record<string, FeelingEntry> = {}
        const saver = createFeelingSaver(
            (part, feeling) => sendFeeling(workoutId, part, feeling),
            (part, entry) => {
                // Kept here and not in an effect: the answer may come after he has left the screen.
                entries[part] = entry
                if (newestVisit.get(workoutId) === visit) keepFeelings(browserStorage(), workoutId, entries)
                setChanged({ ...entries })
            },
        )
        return { visit, saver }
    })

    // What an earlier visit could not save is sent again, and so is whatever failed once there is signal.
    useEffect(() => {
        newestVisit.set(workoutId, visit)
        for (const [part, feeling] of keptFeelings(browserStorage(), workoutId)) saver.change(part, feeling)
        window.addEventListener("online", saver.retry)
        return () => window.removeEventListener("online", saver.retry)
    }, [saver, visit, workoutId])

    const unsaved = Object.values(changed).some(e => e.status !== "saved")
    useEffect(() => {
        if (!unsaved) return
        return guardUnload(window)
    }, [unsaved])

    return { changed, ...saver }
}
