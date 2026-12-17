"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { discardTrainSession } from "@/lib/actions/train-sessions.actions"
import { ConfirmPanel } from "./ConfirmPanel"
import { useAction } from "./use-action"

/** At the top of an open session, far from Finish at the bottom. */
export function DiscardSession({ workoutId }: { workoutId: string }) {
    const router = useRouter()
    const [asking, setAsking] = useState(false)
    const { run, busy, error } = useAction()

    if (!asking) {
        return (
            <button
                type="button"
                onClick={() => setAsking(true)}
                className="min-h-11 text-sm font-inter text-neutral-400 underline underline-offset-4 hover:text-red-400"
            >
                Discard this session
            </button>
        )
    }
    return (
        <ConfirmPanel
            question="Discard this session? What you logged is deleted."
            yes="Discard"
            no="Keep it"
            // Replaced, so that going back does not open a session that is gone.
            onYes={() => void run(() => discardTrainSession(workoutId), { done: () => router.replace("/train"), leaves: true })}
            onNo={() => setAsking(false)}
            busy={busy}
            error={error}
            takeFocus
        />
    )
}
