"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { callAction } from "@/components/workout/blank-session.state"
import { getTrainSession } from "@/lib/actions/train-sessions.actions"
import { isLifting, type TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { DiscardSession } from "./DiscardSession"
import { FinishedSession } from "./FinishedSession"
import { LiftingLogger } from "./LiftingLogger"
import { LoadView } from "./LoadView"
import { RowLogger } from "./RowLogger"
import { ignoredNote, sessionNow, type Ended } from "./session-check"
import { SessionResult } from "./SessionResult"
import { browserStorage, forgetUnsaved } from "./unsaved-sets"
import { useFinish } from "./use-finish"
import { useLoad } from "./use-load"

/** Says how the session turned out to have ended. Takes the focus, because what he was using is gone. */
function EndedNote({ children }: { children: string }) {
    const note = useRef<HTMLParagraphElement>(null)
    useEffect(() => note.current?.focus(), [])
    return (
        <p
            ref={note}
            tabIndex={-1}
            role="status"
            className="scroll-mt-24 border border-cyan-500/40 bg-[#0a0a0a] p-4 text-sm font-inter text-neutral-100 focus:outline-none"
        >
            {children}
        </p>
    )
}

type Read = () => ReturnType<typeof getTrainSession>

/** The session while it is open. */
function OpenSession({ view, read, onEnded }: { view: TrainSessionView; read: Read; onEnded: (ended: Ended) => void }) {
    const finishing = useFinish({ workoutId: view.workout.id, read, onEnded })
    const recheck = async () => {
        const now = sessionNow(await read())
        if (now.kind === "finished" || now.kind === "gone") onEnded(now)
    }
    return (
        <>
            <DiscardSession workoutId={view.workout.id} recheck={recheck} />
            {isLifting(view.rx)
                ? <LiftingLogger view={view} finishing={finishing} recheck={recheck} />
                : <RowLogger view={view} finishing={finishing} />}
        </>
    )
}

/** One session: logged while it is open, read or corrected once it is finished. */
export function SessionScreen({ workoutId }: { workoutId: string }) {
    const read = useCallback(async () => {
        const result = await callAction(() => getTrainSession(workoutId))
        const { kind } = sessionNow(result)
        // Nothing more can be saved to a session that has ended.
        if (kind === "finished" || kind === "gone") forgetUnsaved(browserStorage(), workoutId)
        return result
    }, [workoutId])
    const { state, retry } = useLoad(read)
    /** How it ended, once it has ended or was corrected here. */
    const [ended, setEnded] = useState<Ended | null>(null)
    const corrected = (reasons: string[]) => setEnded({ kind: "saved", reasons })

    return (
        <LoadView state={state} retry={retry}>
            {view => (
                <div className="space-y-6">
                    <div className="space-y-1">
                        <p className="text-sm font-inter text-neutral-400">
                            {view.programName}{view.rx.variant === "short" && " (short version)"}
                        </p>
                        <h1 className="text-xl font-space-grotesk font-bold">{view.rx.name}</h1>
                    </div>
                    {ended?.kind === "saved" && (
                        <SessionResult reasons={ended.reasons} note={ended.numbersIgnored && ignoredNote(true)} justSaved />
                    )}
                    {ended?.kind === "finished" && (
                        <>
                            <EndedNote>
                                {ended.numbersIgnored ? ignoredNote(ended.view.correctable) : "This session was saved."}
                            </EndedNote>
                            <FinishedSession view={ended.view} onCorrected={corrected} />
                        </>
                    )}
                    {ended?.kind === "gone" && (
                        <>
                            <EndedNote>This session was discarded.</EndedNote>
                            <Link href="/train" className={cn(buttonVariants(), "w-full h-14")}>Go to Train</Link>
                        </>
                    )}
                    {!ended && (view.finished
                        ? <FinishedSession view={view} onCorrected={corrected} />
                        : <OpenSession view={view} read={read} onEnded={setEnded} />)}
                </div>
            )}
        </LoadView>
    )
}
