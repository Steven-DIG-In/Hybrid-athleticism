import type { ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import type { Guidance, ProgramDefinition, Tip } from "@/lib/train/format"
import { EstimateText } from "./EstimateText"
import { FOLLOW_AS_WRITTEN, shortOnTimeTips, TIP_FROM, warmUpLine } from "./program-text"
import { SECTION_HEADING } from "./styles"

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

function GuidanceSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-2">
            <h2 className={SECTION_HEADING}>{title}</h2>
            {children}
        </section>
    )
}

function BeforeAndAfterBody({ guidance }: { guidance: Guidance }) {
    const line = warmUpLine(guidance)
    return (
        <>
            <p className="text-sm font-inter text-neutral-300">
                {line.text}
                {line.estimate && <EstimateText />}
            </p>
            <TipList tips={guidance.beforeAndAfter} />
        </>
    )
}

export function BeforeAndAfter({ guidance }: { guidance: Guidance }) {
    return (
        <GuidanceSection title="Warm-up and cool-down">
            <BeforeAndAfterBody guidance={guidance} />
        </GuidanceSection>
    )
}

/** Folded, with a chevron that turns when it opens. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
    return (
        <details className="group border border-[#222222] bg-[#0a0a0a]">
            <summary className="flex items-center justify-between gap-3 min-h-11 px-4 text-sm font-space-grotesk font-semibold cursor-pointer list-none [&::-webkit-details-marker]:hidden hover:bg-white/5">
                {title}
                <ChevronDown aria-hidden className="size-4 shrink-0 text-neutral-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="p-4 border-t border-[#222222] space-y-2">{children}</div>
        </details>
    )
}

/** The session page: folded, so a daily session starts with the logger, not the reading. */
export function WarmUpReminder({ guidance }: { guidance: Guidance }) {
    return (
        <Fold title="Warm-up and cool-down">
            <BeforeAndAfterBody guidance={guidance} />
        </Fold>
    )
}

export function ShortOnTime({ def }: { def: ProgramDefinition }) {
    return (
        <GuidanceSection title="Short on time">
            <p className="text-sm font-inter text-neutral-300">{FOLLOW_AS_WRITTEN}</p>
            <TipList tips={shortOnTimeTips(def)} />
        </GuidanceSection>
    )
}

/**
 * Open on the program page; folded on the enrolment page, where it is not the first thing he came for.
 * Folded or not, the headings stay h2: they are sections of the page like their neighbours, not
 * children of the one before.
 */
export function ProgramGuidance({ def, folded = false }: { def: ProgramDefinition; folded?: boolean }) {
    const body = (
        <div className="space-y-6">
            <BeforeAndAfter guidance={def} />
            <ShortOnTime def={def} />
        </div>
    )
    if (!folded) return body
    return <Fold title="Warm-up, cool-down and short on time">{body}</Fold>
}
