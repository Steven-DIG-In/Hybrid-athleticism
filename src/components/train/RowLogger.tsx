"use client"

import { localDateString } from "@/components/workout/blank-session.state"
import { finishTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { PrescriptionView } from "./PrescriptionView"
import { RowForm } from "./RowForm"
import { useAction } from "./use-action"

/** What to row, then what was rowed. */
export function RowLogger({ view, onFinished }: { view: TrainSessionView; onFinished: (reasons: string[]) => void }) {
    const { run, busy, error } = useAction()
    return (
        <div className="space-y-6">
            <section className="border border-[#222222] bg-[#0a0a0a] p-4">
                <PrescriptionView rx={view.rx} />
            </section>
            <RowForm
                rx={view.rx}
                saved={null}
                submit="Finish"
                busyLabel="Finishing..."
                busy={busy}
                error={error}
                onSubmit={input => void run(
                    () => finishTrainSession(view.workout.id, { kind: "row", ...input }, localDateString()),
                    { done: ({ reasons }) => onFinished(reasons) },
                )}
            />
        </div>
    )
}
