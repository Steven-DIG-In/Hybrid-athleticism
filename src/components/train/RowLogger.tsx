"use client"

import type { TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { PrescriptionView } from "./PrescriptionView"
import { RowForm } from "./RowForm"
import type { useFinish } from "./use-finish"

/** What to row, then what was rowed. */
export function RowLogger({ view, finishing }: { view: TrainSessionView; finishing: ReturnType<typeof useFinish> }) {
    return (
        <div className="space-y-6">
            <section className="border border-[#222222] bg-[#0a0a0a] p-4">
                <PrescriptionView rx={view.rx} named={false} />
            </section>
            <RowForm
                rx={view.rx}
                saved={null}
                submit="Finish"
                busyLabel="Finishing..."
                busy={finishing.busy}
                error={finishing.error}
                onSubmit={input => finishing.finish({ kind: "row", ...input })}
            />
        </div>
    )
}
