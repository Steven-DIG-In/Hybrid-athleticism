"use client"

import { useEffect, useState } from "react"
import type { ActionResult } from "@/lib/types/training.types"
import { callAction } from "@/components/workout/blank-session.state"
import { loadErrorSentence } from "./program-text"

export type Loaded<T> =
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; data: T }

/**
 * Runs a read action when the screen opens, and again on retry. `load` must be stable
 * (module-level, or wrapped in useCallback) or it will run on every render.
 */
export function useLoad<T>(load: () => Promise<ActionResult<T>>): { state: Loaded<T>; retry: () => void } {
    const [state, setState] = useState<Loaded<T>>({ status: "loading" })
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        let current = true
        callAction(load).then(result => {
            if (!current) return
            setState(result.success
                ? { status: "ready", data: result.data }
                : { status: "error", message: loadErrorSentence(result.error) })
        })
        return () => { current = false }
    }, [load, attempt])

    const retry = () => {
        setState({ status: "loading" })
        setAttempt(n => n + 1)
    }
    return { state, retry }
}
