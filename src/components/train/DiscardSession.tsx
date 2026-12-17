"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { callAction } from "@/components/workout/blank-session.state"
import { discardTrainSession } from "@/lib/actions/train-sessions.actions"
import { ConfirmPanel } from "./ConfirmPanel"
import { focusSoon } from "./focus"
import { isSessionOver } from "./session-check"
import { browserStorage, forgetUnsaved } from "./unsaved-sets"
import { useAction } from "./use-action"

const DISCARD_ID = "train-discard"

/** At the top of an open session, far from Finish at the bottom. */
export function DiscardSession({ workoutId, recheck }: { workoutId: string; recheck: () => Promise<void> }) {
    const router = useRouter()
    const [asking, setAsking] = useState(false)
    const { run, busy, error } = useAction()

    const discard = async () => {
        const result = await callAction(() => discardTrainSession(workoutId))
        if (result.success) forgetUnsaved(browserStorage(), workoutId)
        return result
    }

    if (!asking) {
        return (
            <button
                id={DISCARD_ID}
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
            onYes={() => void run(discard, {
                done: () => router.replace("/train"),
                failed: error => (isSessionOver(error) ? recheck() : undefined),
                leaves: true,
            })}
            onNo={() => {
                setAsking(false)
                focusSoon(DISCARD_ID)
            }}
            busy={busy}
            error={error}
            takeFocus
        />
    )
}
