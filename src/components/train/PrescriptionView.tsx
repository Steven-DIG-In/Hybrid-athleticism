import type { Prescription } from "@/lib/train/format"
import { describePrescribed, summarisePrescribed } from "./program-text"

/**
 * A prescribed session as sets, weights, rests and target, each with its reason. Used by the start
 * preview, the home card (`brief`: one line per lift) and the row screen (`named={false}`: its heading has the name).
 * `heading` is the level below the heading it sits under.
 */
export function PrescriptionView({ rx, brief = false, named = true, heading: Heading = "h3" }: {
    rx: Prescription
    brief?: boolean
    named?: boolean
    heading?: "h3" | "h4"
}) {
    const describe = brief ? summarisePrescribed : describePrescribed
    return (
        <div className="space-y-4">
            {named && <p className="text-sm font-space-grotesk font-bold">{rx.name}</p>}
            {rx.items.map((item, i) => {
                const text = describe(item)
                return (
                    <section key={i} className="space-y-1">
                        <Heading className="text-sm font-space-grotesk font-semibold">{text.title}</Heading>
                        <ul className="space-y-0.5">
                            {text.lines.map((line, j) => (
                                <li key={j} className="text-sm font-inter text-neutral-200">{line}</li>
                            ))}
                        </ul>
                        {text.why && <p className="text-xs font-inter text-neutral-400">{text.why}</p>}
                    </section>
                )
            })}
        </div>
    )
}
