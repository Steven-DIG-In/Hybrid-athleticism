"use client"

import { Button } from "@/components/ui/button"
import { correctTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { isTestSession } from "@/lib/train/format"
import { RowForm } from "./RowForm"
import { useAction } from "./use-action"

/** The row form, filled with what was saved. */
export function RowCorrection({
    view,
    onCorrected,
    onCancel,
}: {
    view: TrainSessionView
    onCorrected: (reasons: string[]) => void
    onCancel: () => void
}) {
    const { run, busy, error } = useAction()
    return (
        <RowForm
            rx={view.rx}
            saved={view.cardio}
            submit="Save correction"
            busyLabel="Saving..."
            busy={busy}
            error={error}
            finishedLocked={view.endsProgram && isTestSession(view.rx)}
            onSubmit={input => void run(
                () => correctTrainSession(view.workout.id, { kind: "row", ...input }, []),
                { done: ({ reasons }) => onCorrected(reasons) },
            )}
        >
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy} className="w-full">Cancel</Button>
        </RowForm>
    )
}
