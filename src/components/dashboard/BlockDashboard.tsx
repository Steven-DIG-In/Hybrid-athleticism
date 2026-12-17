import { createClient } from "@/lib/supabase/server"
import { evaluateOverrunSignal } from "@/lib/analytics/overrun-signal"
import { getDueCheckIn } from "@/lib/actions/check-in.actions"
import type { DashboardData } from "@/lib/types/training.types"
import { OverrunSignalBanner } from "@/components/reality-check/OverrunSignalBanner"
import { BlankSessionEntry } from "./BlankSessionEntry"
import { BlockEmptyRecoveryBanner } from "./BlockEmptyRecoveryBanner"
import { CheckInBanner } from "./CheckInBanner"
import { CloseBlockCta } from "./CloseBlockCta"
import { CloseBlockNudgeBanner } from "./CloseBlockNudgeBanner"
import { SessionPoolClient } from "./SessionPoolClient"
import { StaleSessionsBanner } from "./StaleSessionsBanner"

/** The AI planner's dashboard, for the block that is running. `children` come after Blank session. */
export async function BlockDashboard({ data, block, children }: {
    data: DashboardData
    block: NonNullable<DashboardData['currentMesocycle']>
    children?: React.ReactNode
}) {
    // Compute nudge condition (end_date passed OR all sessions resolved)
    const today = new Date()
    const endPassed = block.end_date != null
        && new Date(block.end_date) < today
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
            .eq('mesocycle_id', block.id)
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
        ? await getDueCheckIn(block.id, data.currentWeek.week_number)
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
                        {block.name}
                    </p>
                    {hasAnyCompleted && (
                        <CloseBlockCta mesocycleId={block.id} />
                    )}
                </div>
            </div>

            <BlankSessionEntry />
            {children}

            {dueCheckIn?.due && !dueCheckIn.alreadyReported && (
                <CheckInBanner weekNumber={dueCheckIn.weekNumber} />
            )}

            {overrunSignal.shouldFire && overrunSignal.evidence && (
                <OverrunSignalBanner
                    evidence={overrunSignal.evidence}
                    defaults={overrunDefaults}
                />
            )}

            {showNudge && !blockIsEmpty && block.end_date && (
                <CloseBlockNudgeBanner
                    mesocycleId={block.id}
                    blockName={block.name}
                    endDate={block.end_date}
                />
            )}

            {blockIsEmpty && (
                <BlockEmptyRecoveryBanner
                    mesocycleId={block.id}
                    blockName={block.name}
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
