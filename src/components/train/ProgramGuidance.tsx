import { ChevronDown } from "lucide-react"
import type { Guidance, ProgramDefinition, Tip } from "@/lib/train/format"
import { guidanceOf } from "@/lib/train/format"
import { ESTIMATE_NOTE, FOLLOW_AS_WRITTEN, shortOnTimeTips, TIP_FROM, warmUpLine } from "./program-text"

const HEADING = "text-xs font-mono uppercase tracking-wider text-neutral-400"

/** Each tip, then on its own line whose advice it is. */
export function TipList({ tips }: { tips: Tip[] }) {
    return (
        <ul className="space-y-2">
            {tips.map(tip => (
                <li key={tip.text} className="text-sm font-inter text-neutral-300">
                    {tip.text}
                    <span className="block text-xs text-neutral-400">{TIP_FROM[tip.from]}</span>
                </li>
            ))}
        </ul>
    )
}

export function BeforeAndAfter({ guidance, heading: Heading = "h2" }: { guidance: Guidance; heading?: "h2" | "h3" }) {
    const line = warmUpLine(guidance)
    return (
        <section className="space-y-2">
            <Heading className={HEADING}>Warm-up and cool-down</Heading>
            <p className="text-sm font-inter text-neutral-300">
                {line.text}
                {line.estimate && <span className="text-neutral-400"> {ESTIMATE_NOTE}</span>}
            </p>
            <TipList tips={guidance.beforeAndAfter} />
        </section>
    )
}

export function ShortOnTime({ def, heading: Heading = "h2" }: { def: ProgramDefinition; heading?: "h2" | "h3" }) {
    return (
        <section className="space-y-2">
            <Heading className={HEADING}>Short on time</Heading>
            <p className="text-sm font-inter text-neutral-300">{FOLLOW_AS_WRITTEN}</p>
            <TipList tips={shortOnTimeTips(def)} />
        </section>
    )
}

/** Open on the program page; folded on the enrolment page, where it is not the first thing he came for. */
export function ProgramGuidance({ def, folded = false }: { def: ProgramDefinition; folded?: boolean }) {
    const heading = folded ? "h3" : "h2"
    const body = (
        <div className="space-y-6">
            <BeforeAndAfter guidance={guidanceOf(def)} heading={heading} />
            <ShortOnTime def={def} heading={heading} />
        </div>
    )
    if (!folded) return body
    return (
        <details className="group border border-[#222222] bg-[#0a0a0a]">
            <summary className="flex items-center justify-between gap-3 min-h-11 px-4 text-sm font-space-grotesk font-semibold cursor-pointer hover:bg-white/5">
                Warm-up, cool-down and short on time
                <ChevronDown aria-hidden className="size-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="p-4 border-t border-[#222222]">{body}</div>
        </details>
    )
}
