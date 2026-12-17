"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ActionResult } from "@/lib/types/training.types"
import { callAction } from "@/components/workout/blank-session.state"
import { loadErrorSentence } from "./program-text"

/** Whether the component is still on screen. Strict mode runs effects twice, so it is set on mount as well. */
export function useMounted() {
    const mounted = useRef(false)
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
    }, [])
    return mounted
}

type After<T> = {
    done: (data: T) => void | Promise<void>
    /** Gets the error as the action gave it. */
    failed?: (error: string) => void | Promise<void>
    /** The screen is about to change: stay busy, so that a second tap does nothing. */
    leaves?: boolean
}

/**
 * Runs one action at a time. Busy until it and what follows are finished; a failure becomes a
 * sentence in `error`. An answer that arrives after he has left the screen does nothing.
 */
export function useAction() {
    const mounted = useMounted()
    const inFlight = useRef(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const run = useCallback(async <T,>(action: () => Promise<ActionResult<T>>, after: After<T>) => {
        if (inFlight.current) return
        inFlight.current = true
        setBusy(true)
        setError(null)
        const result = await callAction(action)
        if (!mounted.current) return
        if (result.success) {
            await after.done(result.data)
            if (after.leaves) return
        } else {
            setError(loadErrorSentence(result.error))
            await after.failed?.(result.error)
        }
        if (!mounted.current) return
        inFlight.current = false
        setBusy(false)
    }, [mounted])

    return { run, busy, error, setError }
}
