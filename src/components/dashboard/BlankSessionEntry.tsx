import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { getOpenBlankSession } from "@/lib/actions/blank-session.actions"

/** Entry to off-programme training, or the way back into a session left open. */
export async function BlankSessionEntry() {
    const open = await getOpenBlankSession()
    const session = open.success ? open.data : null

    return (
        <Link
            href={session ? `/session/${session.id}` : "/session/new"}
            className={`flex items-center justify-between px-4 h-12 my-3 border text-[12px] font-mono uppercase tracking-wider transition-colors ${session
                ? "border-amber-500/50 text-amber-400"
                : "border-neutral-700 text-neutral-300 hover:text-white hover:border-neutral-500"
                }`}
        >
            {session ? `Resume blank session (${session.exercise_sets.length} sets)` : "Blank session"}
            <ArrowRight className="w-3 h-3" />
        </Link>
    )
}
