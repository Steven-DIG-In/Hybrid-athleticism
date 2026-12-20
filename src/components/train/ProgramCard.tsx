import Link from "next/link"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import type { ProgramDefinition } from "@/lib/train/format"
import type { Recommendation } from "@/lib/train/coaches"
import { commitment, ESTIMATE_NOTE, LEVEL_LABELS, verdictLabel } from "./program-text"

const MAX_REASONS = 3

/**
 * One program on a shelf. With `href` the whole card opens the program page; the link to a
 * program he is already on sits outside it, since a link cannot hold a link.
 */
export function ProgramCard({
    def,
    rec,
    activeEnrolmentId,
    href,
    allReasons = false,
}: {
    def: ProgramDefinition
    rec: Recommendation
    activeEnrolmentId: string | null
    href?: string
    /** The shelf shows three reasons; the program page shows all of them. */
    allReasons?: boolean
}) {
    const body = (
        <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
                <h3 className="text-lg font-space-grotesk font-bold leading-tight">{def.name}</h3>
                <Badge variant={rec.verdict === "recommended" ? "default" : rec.verdict === "fits" ? "secondary" : "outline"} className="shrink-0">
                    {verdictLabel(rec.verdict)}
                </Badge>
            </div>
            <p className="text-sm font-inter text-neutral-300">{LEVEL_LABELS[def.level]}</p>
            <ul className="space-y-1">
                {commitment(def).map(line => (
                    <li key={line.text} className="text-sm font-inter text-neutral-300">
                        {line.text}
                        {line.estimate && <span className="text-neutral-400"> {ESTIMATE_NOTE}</span>}
                    </li>
                ))}
            </ul>
            <ul className="space-y-1">
                {(allReasons ? rec.reasons : rec.reasons.slice(0, MAX_REASONS)).map((reason, i) => (
                    <li key={i} className="text-sm font-inter text-neutral-400">{reason}</li>
                ))}
            </ul>
        </div>
    )

    return (
        <Card className="bg-[#0a0a0a]">
            {href ? <Link href={href} className="block hover:bg-white/5">{body}</Link> : body}
            {activeEnrolmentId && (
                <Link
                    href={`/train/programs/${activeEnrolmentId}`}
                    className="flex items-center h-11 px-4 border-t border-[#222222] text-sm font-space-grotesk font-semibold text-cyan-400 hover:bg-white/5"
                >
                    You are on this
                </Link>
            )}
        </Card>
    )
}
