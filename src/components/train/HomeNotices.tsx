import Link from "next/link"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { TrainHome } from "@/lib/actions/train-sessions.helpers"
import { resumeSentence } from "./train-home.state"

/** The text that says why nothing can be started. The Start buttons point to it. */
export const RESUME_ID = "train-open-session"

/** What stands above the programs: that they may be out of date, and the session that is still open. */
export function HomeNotices({ home, refreshError, onRefresh }: {
    home: TrainHome
    refreshError: string | null
    onRefresh: () => void
}) {
    return (
        <>
            {refreshError && (
                <div role="alert" className="space-y-3">
                    <p className="text-sm font-inter text-amber-300">This may be out of date. {refreshError}</p>
                    <Button variant="outline" onClick={onRefresh} className="w-full">Try again</Button>
                </div>
            )}
            {home.openWorkoutId && (
                <div className="space-y-3 border border-cyan-500/40 bg-cyan-950/20 p-4">
                    <p id={RESUME_ID} className="text-sm font-inter text-neutral-100">
                        {resumeSentence(home)}
                    </p>
                    <Link href={`/train/session/${home.openWorkoutId}`} className={cn(buttonVariants(), "w-full h-14")}>
                        Resume
                    </Link>
                </div>
            )}
        </>
    )
}
