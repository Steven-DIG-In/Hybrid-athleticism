import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getWorkoutById } from "@/lib/actions/workout.actions"
import { getCurrentMaxes, getMovementSuggestions } from "@/lib/actions/blank-session.actions"
import { getSessionRanking } from "@/lib/actions/session-ranking.actions"
import { BlankSessionLogger } from "@/components/workout/BlankSessionLogger"
import { MaxChangePrompt } from "@/components/workout/MaxChangePrompt"
import { SessionRankingCard } from "@/components/workout/SessionRankingCard"
import { completedMaxSuggestions, resolveSessionPage } from "@/components/workout/blank-session.view"

// Ranking runs as a Server Action from this page: one Claude call, 60s target.
export const maxDuration = 60

export default async function BlankSessionPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>
    searchParams: Promise<{ rank?: string | string[] }>
}) {
    const { id } = await params
    const { rank } = await searchParams
    const result = await getWorkoutById(id)
    if (!result.success) notFound()

    const workout = result.data
    const view = resolveSessionPage(workout, rank)
    if (view.kind === "train") redirect(`/train/session/${id}`)
    if (view.kind === "programmed") redirect(`/workout/${id}`)

    if (view.kind === "logger") {
        const suggestions = await getMovementSuggestions()
        return <BlankSessionLogger workout={workout} suggestions={suggestions.success ? suggestions.data : []} />
    }

    const [ranking, maxes] = await Promise.all([
        getSessionRanking(id),
        view.offerMaxes ? getCurrentMaxes() : null,
    ])
    // A failed read costs the prompt, never the page: the session is already saved.
    const maxSuggestions = maxes?.success ? completedMaxSuggestions(workout.exercise_sets, maxes.data) : []

    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10 space-y-4">
                <div>
                    <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest">{workout.scheduled_date}</p>
                    <h1 className="text-xl font-space-grotesk font-bold">{workout.name}</h1>
                    {workout.actual_duration_minutes != null && (
                        <p className="text-sm font-inter text-neutral-400">{workout.actual_duration_minutes} min</p>
                    )}
                </div>
                {/* Keyed because the card only auto-ranks on mount, should a render without ?rank=1 commit first. */}
                <SessionRankingCard
                    key={String(view.autoRank)}
                    workoutId={id}
                    initial={ranking.success ? ranking.data : null}
                    autoRank={view.autoRank}
                />
                <MaxChangePrompt suggestions={maxSuggestions} />
                <Link href="/dashboard" className="block text-center text-[11px] font-mono uppercase tracking-wider text-neutral-500 h-11 leading-[44px]">
                    Return to Command Center
                </Link>
            </div>
        </div>
    )
}
