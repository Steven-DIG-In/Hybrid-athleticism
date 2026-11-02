import { AlertTriangle } from "lucide-react"
import { getDashboardData } from "@/lib/actions/workout.actions"
import { SessionPoolClient } from "@/components/dashboard/SessionPoolClient"
import { DashboardNoActiveBlockEmpty } from "@/components/dashboard/DashboardNoActiveBlockEmpty"
import { CloseBlockCta } from "@/components/dashboard/CloseBlockCta"
import { CloseBlockNudgeBanner } from "@/components/dashboard/CloseBlockNudgeBanner"
import { BlockEmptyRecoveryBanner } from "@/components/dashboard/BlockEmptyRecoveryBanner"
import { StaleSessionsBanner } from "@/components/dashboard/StaleSessionsBanner"
import { createClient } from "@/lib/supabase/server"
import { evaluateOverrunSignal } from "@/lib/analytics/overrun-signal"
import { OverrunSignalBanner } from "@/components/reality-check/OverrunSignalBanner"
import { CheckInBanner } from "@/components/dashboard/CheckInBanner"
import { getDueCheckIn } from "@/lib/actions/check-in.actions"
import { BlankSessionEntry } from "@/components/dashboard/BlankSessionEntry"

// Lazy next-week generation (generateNextWeekPool / regenerateCurrentWeekPool)
// runs as a Server Action on this route and makes a single large Claude call
// (~150s). Without this, the action inherits the Hobby default (60s) and is
// killed mid-generation. Mirrors the block-creation wizard page.
export const maxDuration = 300

export default async function DashboardPage({
    searchParams,
}: {
    searchParams: Promise<{ week?: string }>
}) {
    const params = await searchParams
    const weekNumber = params.week ? parseInt(params.week, 10) : undefined
    const result = await getDashboardData(weekNumber && !isNaN(weekNumber) ? weekNumber : undefined)

    if (!result.success) {
        return (
            <div className="p-6 text-center mt-12">
                <AlertTriangle className="w-12 h-12 text-red-500 mx-auto mb-4" />
                <h2 className="text-xl font-space-grotesk text-white mb-2">Failed to Sync</h2>
                <p className="text-neutral-500 font-inter">{result.error}</p>
            </div>
        )
    }

    const { data } = result

    // No active block — empty state with link to last retrospective
    if (!data.currentMesocycle) {
        return (
            <>
                <DashboardNoActiveBlockEmpty />
                <div className="max-w-md mx-auto"><BlankSessionEntry /></div>
            </>
        )
    }

    // Compute nudge condition (end_date passed OR all sessions resolved)
    const today = new Date()
    const endPassed = data.currentMesocycle.end_date != null
        && new Date(data.currentMesocycle.end_date) < today
    const allResolved = data.allSessionsResolved === true
    const showNudge = endPassed || allResolved
    const hasAnyCompleted = (data.completedSessionCount ?? 0) > 0

    // Evaluate overrun signal for the mid-block reality-check banner.
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    const overrunSignal = user
        ? await evaluateOverrunSignal(user.id)
        : { shouldFire: false as const, evidence: null }

    // Detect "active block with zero week-1 inventory" — a stuck state when the
    // wizard's generation step silently produced no sessions. Surfaces a
    // recovery banner with a regenerate CTA instead of letting the session-pool
    // poll spin forever.
    const { count: week1InventoryCount } = user
        ? await supabase
            .from('session_inventory')
            .select('id', { count: 'exact', head: true })
            .eq('mesocycle_id', data.currentMesocycle.id)
            .eq('user_id', user.id)
            .eq('week_number', 1)
        : { count: 0 }
    const blockIsEmpty = (week1InventoryCount ?? 0) === 0

    // Profile defaults for the modal that opens from the banner.
    // available_days + session_duration_minutes live on profiles, not mesocycles.
    const profileResult = user
        ? await supabase
            .from('profiles')
            .select('available_days, session_duration_minutes')
            .eq('id', user.id)
            .maybeSingle()
        : { data: null }
    const profileForDefaults = profileResult.data as
        | { available_days: number | null; session_duration_minutes: number | null }
        | null
    const overrunDefaults = {
        daysPerWeek: profileForDefaults?.available_days ?? 5,
        sessionMinutes: profileForDefaults?.session_duration_minutes ?? 60,
        warmupMinutes: 0,
        cooldownMinutes: 0,
    }

    // Weekly check-in. Read-only here — asking whether one is due must not advance the
    // coaching cycle just because the dashboard rendered.
    const dueCheckIn = data.currentWeek
        ? await getDueCheckIn(data.currentMesocycle.id, data.currentWeek.week_number)
        : null

    // Greeting based on time of day
    const hour = new Date().getHours()
    const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
    const firstName = data.athleteName?.split(' ')[0] ?? null

    return (
        <div className="animate-in fade-in duration-500">
            {/* Personalized greeting */}
            <div className="mb-2">
                <h1 className="text-xl font-space-grotesk font-bold text-white tracking-tight">
                    {greeting}{firstName ? `, ${firstName}` : ''}
                </h1>
                <div className="flex items-center gap-3 mt-1 flex-wrap">
                    <p className="text-[11px] font-mono text-neutral-500 uppercase tracking-wider">
                        {data.currentMesocycle.name}
                    </p>
                    {hasAnyCompleted && (
                        <CloseBlockCta mesocycleId={data.currentMesocycle.id} />
                    )}
                </div>
            </div>

            <BlankSessionEntry />

            {dueCheckIn?.due && !dueCheckIn.alreadyReported && (
                <CheckInBanner weekNumber={dueCheckIn.weekNumber} />
            )}

            {overrunSignal.shouldFire && overrunSignal.evidence && (
                <OverrunSignalBanner
                    evidence={overrunSignal.evidence}
                    defaults={overrunDefaults}
                />
            )}

            {showNudge && !blockIsEmpty && data.currentMesocycle.end_date && (
                <CloseBlockNudgeBanner
                    mesocycleId={data.currentMesocycle.id}
                    blockName={data.currentMesocycle.name}
                    endDate={data.currentMesocycle.end_date}
                />
            )}

            {blockIsEmpty && (
                <BlockEmptyRecoveryBanner
                    mesocycleId={data.currentMesocycle.id}
                    blockName={data.currentMesocycle.name}
                />
            )}

            {/* Sessions stranded in weeks already moved past. Sits lowest in the
                banner stack — it is a backlog to clear, not a mid-block concern. */}
            {!blockIsEmpty && <StaleSessionsBanner sessions={data.staleSessions} />}

            {/* Session Pool — all interactivity lives in the client component */}
            <SessionPoolClient data={data} blockIsEmpty={blockIsEmpty} />
        </div>
    )
}
