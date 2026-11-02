import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getWorkoutById } from "@/lib/actions/workout.actions"
import { getMovementSuggestions } from "@/lib/actions/blank-session.actions"
import { getSessionRanking } from "@/lib/actions/session-ranking.actions"
import { BlankSessionLogger } from "@/components/workout/BlankSessionLogger"
import { SessionRankingCard } from "@/components/workout/SessionRankingCard"

// Ranking runs as a Server Action from this page: one Claude call, 60s target.
export const maxDuration = 60

export default async function BlankSessionPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>
    searchParams: Promise<{ rank?: string }>
}) {
    const { id } = await params
    const { rank } = await searchParams
    const result = await getWorkoutById(id)
    if (!result.success) notFound()

    const workout = result.data
    if (workout.source !== "blank") redirect(`/workout/${id}`)

    if (!workout.is_completed) {
        const suggestions = await getMovementSuggestions()
        return <BlankSessionLogger workout={workout} suggestions={suggestions.success ? suggestions.data : []} />
    }

    const ranking = await getSessionRanking(id)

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
                <SessionRankingCard
                    workoutId={id}
                    initial={ranking.success ? ranking.data : null}
                    autoRank={rank === "1"}
                />
                <Link href="/dashboard" className="block text-center text-[11px] font-mono uppercase tracking-wider text-neutral-500 h-11 leading-[44px]">
                    Return to Command Center
                </Link>
            </div>
        </div>
    )
}
