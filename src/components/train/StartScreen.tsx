"use client"

import { useCallback } from "react"
import type { Loading } from "@/lib/train/loading"
import { getProgramStart, getTrainSettings, type ProgramStart } from "@/lib/actions/train-programs.actions"
import { loadingFrom } from "@/lib/actions/train-programs.helpers"
import { callAction, localDateString } from "@/components/workout/blank-session.state"
import type { ActionResult } from "@/lib/types/training.types"
import { LoadView } from "./LoadView"
import { StartForm } from "./StartForm"
import { useLoad } from "./use-load"

/** Loads his best lifts, the program he would replace, any old block and his weight step, then shows the form. */
export function StartScreen({ programKey }: { programKey: string }) {
    const load = useCallback(async (): Promise<ActionResult<{ start: ProgramStart; loading: Loading }>> => {
        const [start, settings] = await Promise.all([
            callAction(() => getProgramStart(programKey, localDateString())),
            callAction(() => getTrainSettings()),
        ])
        if (!start.success) return start
        if (!settings.success) return settings
        return {
            success: true,
            data: { start: start.data, loading: loadingFrom(settings.data.settings) },
        }
    }, [programKey])
    const { state, retry } = useLoad(load)

    return (
        <LoadView state={state} retry={retry}>
            {({ start, loading }) => <StartForm start={start} loading={loading} />}
        </LoadView>
    )
}
