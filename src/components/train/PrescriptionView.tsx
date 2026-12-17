import type { Prescription } from "@/lib/train/format"
import { describePrescribed } from "./program-text"

/** A prescribed session as sets, weights, rests and target, each with its reason. Used by the start preview and the home screen. */
export function PrescriptionView({ rx }: { rx: Prescription }) {
    return (
        <div className="space-y-4">
            <p className="text-sm font-space-grotesk font-bold">{rx.name}</p>
            {rx.items.map((item, i) => {
                const text = describePrescribed(item)
                return (
                    <section key={i} className="space-y-1">
                        <h3 className="text-sm font-space-grotesk font-semibold">{text.title}</h3>
                        <ul className="space-y-0.5">
                            {text.lines.map((line, j) => (
                                <li key={j} className="text-sm font-inter text-neutral-200">{line}</li>
                            ))}
                        </ul>
                        <p className="text-xs font-inter text-neutral-400">{text.why}</p>
                    </section>
                )
            })}
        </div>
    )
}
