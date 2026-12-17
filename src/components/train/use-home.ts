"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { localDateString } from "@/components/workout/blank-session.state"
import { getTrainHome, startTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainHome } from "@/lib/actions/train-sessions.helpers"
import type { Prescription } from "@/lib/train/format"
import type { ActionResult } from "@/lib/types/training.types"
import { useAction } from "./use-action"
import { useLoad } from "./use-load"

/** The day it was asked for comes along, so "yesterday" and the offers always speak of the same day. */
async function loadHome(): Promise<ActionResult<{ home: TrainHome; today: string }>> {
    const today = localDateString()
    const result = await getTrainHome(today)
    return result.success ? { success: true, data: { home: result.data, today } } : result
}

/** His programs, kept up to date, and starting a session: for the Train page and the dashboard. */
export function useHome() {
    const router = useRouter()
    const { state, retry, refresh, update } = useLoad(loadHome)
    const { run, busy, error } = useAction()
    /** The program the last action was on, so its error shows there. */
    const [actedOn, setActedOn] = useState<string | null>(null)
    /** The program he tapped Start on, until it fails or the session opens. */
    const [starting, setStarting] = useState<string | null>(null)
    /** Whether the answer to that is still to come. */
    const [startPending, setStartPending] = useState(false)

    // A phone keeps tabs open overnight: read again whenever the page comes back into view.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState === "visible") void refresh()
        }
        document.addEventListener("visibilitychange", onVisible)
        return () => document.removeEventListener("visibilitychange", onVisible)
    }, [refresh])

    const start = (enrolmentId: string, rx: Prescription) => {
        if (busy) return
        setActedOn(enrolmentId)
        setStarting(enrolmentId)
        setStartPending(true)
        void run(
            () => startTrainSession({
                enrolmentId, sessionKey: rx.sessionKey, variant: rx.variant, today: localDateString(),
            }),
            {
                done: ({ workoutId }) => {
                    setStartPending(false)
                    router.push(`/train/session/${workoutId}`)
                },
                // A refusal usually means that something changed on another device.
                failed: () => {
                    setStartPending(false)
                    setStarting(null)
                    return refresh()
                },
                leaves: true,
            },
        )
    }
    const change = (enrolmentId: string, action: () => Promise<ActionResult<unknown>>) => {
        setActedOn(enrolmentId)
        void run(action, { done: refresh, failed: refresh })
    }

    return { state, retry, refresh, update, start, starting, startPending, change, busy, error, actedOn }
}
