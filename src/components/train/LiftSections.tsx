import type { ReactNode } from "react"
import type { Prescription } from "@/lib/train/format"
import type { TrainSet } from "./train-session.state"

/** The sets of a session under their lifts, each lift with its reason. Shared by logging, correcting and the log. */
export function LiftSections({
    rx,
    sets,
    children,
    after,
}: {
    rx: Prescription
    sets: TrainSet[]
    children: (set: TrainSet) => ReactNode
    /** What comes under the sets of a lift. */
    after?: (lift: { lift: string; exerciseName: string }) => ReactNode
}) {
    return (
        <div className="space-y-4">
            {rx.items.map((item, i) => item.kind === "lift" && (
                <section key={i} className="space-y-3 border border-[#222222] bg-[#0a0a0a] p-3">
                    <div className="space-y-1">
                        <h2 className="text-base font-space-grotesk font-bold">{item.exerciseName}</h2>
                        <p className="text-sm font-inter text-neutral-300">{item.why}</p>
                    </div>
                    <ol className="space-y-2">
                        {sets.filter(s => s.item === i).map(s => <li key={s.id}>{children(s)}</li>)}
                    </ol>
                    {after?.(item)}
                </section>
            ))}
        </div>
    )
}

export function CountsMark({ set }: { set: TrainSet }) {
    return set.progresses ? <p className="text-xs font-inter font-semibold text-cyan-400">This one counts</p> : null
}
