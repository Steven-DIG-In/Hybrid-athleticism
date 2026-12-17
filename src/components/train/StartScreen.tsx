"use client"

import { useCallback } from "react"
import { getProgramStart } from "@/lib/actions/train-programs.actions"
import { localDateString } from "@/components/workout/blank-session.state"
import { LoadView } from "./LoadView"
import { StartForm } from "./StartForm"
import { useLoad } from "./use-load"

/** Loads his best lifts, the program he would replace, any old block and his weight step, then shows the form. */
export function StartScreen({ programKey }: { programKey: string }) {
    const load = useCallback(() => getProgramStart(programKey, localDateString()), [programKey])
    const { state, retry } = useLoad(load)

    return (
        <LoadView state={state} retry={retry}>
            {start => <StartForm start={start} />}
        </LoadView>
    )
}
