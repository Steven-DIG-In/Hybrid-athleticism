"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ActionResult } from "@/lib/types/training.types"
import { callAction } from "@/components/workout/blank-session.state"
import { loadErrorSentence } from "./program-text"

export type Loaded<T> =
    | { status: "loading" }
    | { status: "error"; message: string }
    /** `refreshError` is set when a later refresh failed, so what is shown may be old. */
    | { status: "ready"; data: T; refreshError: string | null }

/** A refresh that fails keeps what is on screen: old numbers with a warning beat none. */
export function afterLoad<T>(before: Loaded<T>, result: ActionResult<T>): Loaded<T> {
    if (result.success) return { status: "ready", data: result.data, refreshError: null }
    const message = loadErrorSentence(result.error)
    return before.status === "ready" ? { ...before, refreshError: message } : { status: "error", message }
}

/**
 * Runs a read action when the screen opens. `retry` starts over from the loading state;
 * `refresh` reads again behind what is on screen and resolves when the answer is in. Only the
 * newest read counts. `update` changes what is on screen at once, for a save that is on its way;
 * a read asked for before it is dropped, since it would undo it. `load` must be stable (module-level, or wrapped in useCallback) or it
 * will run on every render.
 */
export function useLoad<T>(load: () => Promise<ActionResult<T>>): {
    state: Loaded<T>
    retry: () => void
    refresh: () => Promise<void>
    update: (change: (data: T) => T) => void
} {
    const [state, setState] = useState<Loaded<T>>({ status: "loading" })
    const newest = useRef(0)

    const refresh = useCallback(() => {
        const mine = ++newest.current
        return callAction(load).then(result => {
            if (mine === newest.current) setState(before => afterLoad(before, result))
        })
    }, [load])

    useEffect(() => {
        void refresh()
        // Leaving the screen outdates any answer still on its way.
        return () => { newest.current += 1 }
    }, [refresh])

    const retry = () => {
        setState({ status: "loading" })
        void refresh()
    }
    const update = useCallback((change: (data: T) => T) => {
        newest.current += 1
        setState(before => (before.status === "ready" ? { ...before, data: change(before.data) } : before))
    }, [])
    return { state, retry, refresh, update }
}
