import { AlertTriangle } from "lucide-react"
import { getDashboardData } from "@/lib/actions/workout.actions"
import { hasActivePrograms } from "@/lib/actions/train-programs.actions"
import { BlankSessionEntry } from "@/components/dashboard/BlankSessionEntry"
import { BlockDashboard } from "@/components/dashboard/BlockDashboard"
import { EntryLink } from "@/components/dashboard/EntryLink"
import { StartCards } from "@/components/dashboard/StartCards"
import { GarminToday } from "@/components/garmin/GarminToday"
import { ProgramsDashboard } from "@/components/train/ProgramsDashboard"

// Lazy next-week generation (generateNextWeekPool / regenerateCurrentWeekPool)
// runs as a Server Action on this route and makes a single large Claude call
// (~150s). Without this, the action inherits the Hobby default (60s) and is
// killed mid-generation. Mirrors the block-creation wizard page.
export const maxDuration = 300

/** The programs he is on and the AI planner's block, each only when there is one. Neither changes the other. */
export default async function DashboardPage({
    searchParams,
}: {
    searchParams: Promise<{ week?: string }>
}) {
    const params = await searchParams
    const weekNumber = params.week ? parseInt(params.week, 10) : undefined
    const [result, active] = await Promise.all([
        getDashboardData(weekNumber && !isNaN(weekNumber) ? weekNumber : undefined),
        hasActivePrograms(),
    ])
    const block = result.success ? result.data.currentMesocycle : null
    const noBlock = result.success && !block
    const proven = <EntryLink href="/train/catalogue">Proven Programs</EntryLink>

    // Not known counts as yes: that view reads them itself, and shows its own error.
    const programs = active !== false && (
        <ProgramsDashboard
            whenNone={noBlock ? <StartCards /> : proven}
            withPrograms={noBlock && <EntryLink href="/data/blocks/new">AI Programming</EntryLink>}
        >
            {!block && <BlankSessionEntry />}
        </ProgramsDashboard>
    )

    if (noBlock) {
        return (
            <>
                <h1 className="sr-only">Dashboard</h1>
                <GarminToday />
                {programs || (
                    <>
                        <StartCards />
                        <div className="w-full max-w-3xl mx-auto"><BlankSessionEntry /></div>
                    </>
                )}
            </>
        )
    }

    return (
        <>
            <GarminToday />
            {programs}
            {programs && (
                <h2 className="border-t border-[#222222] pt-6 text-lg font-space-grotesk font-bold">AI Programming</h2>
            )}
            {result.success && block ? (
                <BlockDashboard data={result.data} block={block}>{!programs && proven}</BlockDashboard>
            ) : (
                <div className="p-6 text-center mt-12">
                    <AlertTriangle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                    <h2 className="text-xl font-space-grotesk text-white mb-2">Failed to Sync</h2>
                    <p className="text-neutral-500 font-inter">{!result.success && result.error}</p>
                </div>
            )}
        </>
    )
}
