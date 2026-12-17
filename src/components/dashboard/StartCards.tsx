import { Suspense } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { getLatestBlockRetrospective } from "@/lib/actions/block-retrospective.actions"

const WAYS = [
    {
        title: "Proven Programs",
        line: "A catalogue of ready made plans for you to choose from",
        button: "Browse Programs",
        href: "/train/catalogue",
    },
    {
        title: "AI Programming",
        line: "A coaching plan written for you by AI agents",
        button: "Start generating",
        href: "/data/blocks/new",
    },
]

/** Shown with no program and no block running: the two ways to start, then how the last block went. */
export function StartCards() {
    return (
        <div className="max-w-3xl mx-auto space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
                {WAYS.map(way => (
                    <Card key={way.title} className="flex flex-col gap-4 bg-[#0a0a0a] p-5">
                        <div className="flex-1 space-y-1">
                            <h2 className="text-lg font-space-grotesk font-bold">{way.title}</h2>
                            <p className="text-sm font-inter text-neutral-300">{way.line}</p>
                        </div>
                        <Link href={way.href} className={cn(buttonVariants(), "w-full h-14")}>{way.button}</Link>
                    </Card>
                ))}
            </div>
            {/* Not worth waiting for. */}
            <Suspense fallback={null}><LastBlock /></Suspense>
        </div>
    )
}

async function LastBlock() {
    const result = await getLatestBlockRetrospective()
    const last = result.success ? result.data : null
    if (!last) return null
    const { completed, prescribed, pct } = last.adherence.overall
    return (
        <p className="flex flex-wrap items-center gap-x-3 text-sm font-inter text-neutral-400">
            {last.block.name} closed: {completed} of {prescribed} sessions ({pct}%).
            <Link
                href={`/data/blocks/${last.block.id}/retrospective`}
                className="inline-flex items-center gap-1.5 min-h-11 text-cyan-400 underline underline-offset-4"
            >
                Review last block
                <ArrowRight aria-hidden className="w-3 h-3" />
            </Link>
        </p>
    )
}
