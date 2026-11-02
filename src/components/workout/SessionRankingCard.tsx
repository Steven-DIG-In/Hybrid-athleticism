"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { rankSession, type SessionRankingView } from "@/lib/actions/session-ranking.actions"

/**
 * Score, verdict, week fit, retry. The session is already saved when this renders,
 * so a failure here is an offer to retry and never an error about the workout.
 */
export function SessionRankingCard({
    workoutId,
    initial,
    autoRank,
}: {
    workoutId: string
    initial: SessionRankingView | null
    /** True right after a session ends. False when revisiting, to avoid a paid call per view. */
    autoRank: boolean
}) {
    const [ranking, setRanking] = useState(initial)
    const [error, setError] = useState<string | null>(null)
    const [isPending, startTransition] = useTransition()
    const started = useRef(false)

    /** `force` is the button: the automatic run must never re-score a stored session. */
    const run = (force: boolean) => {
        setError(null)
        startTransition(async () => {
            try {
                const result = await rankSession(workoutId, { force })
                if (result.success) setRanking(result.data)
                else setError(result.error)
            } catch {
                // A timed-out server action rejects instead of returning a result.
                setError("The scoring request did not finish.")
            }
        })
    }

    useEffect(() => {
        if (!autoRank || ranking || started.current) return
        started.current = true
        run(false)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    if (ranking) {
        return (
            <div className="border border-[#222222] bg-[#0a0a0a] p-5">
                <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Session Score</p>
                <p className="text-4xl font-space-grotesk font-bold text-cyan-300">
                    {ranking.score}<span className="text-lg text-cyan-500/60"> / 10</span>
                </p>
                <p className="text-sm font-inter text-neutral-300 mt-3">{ranking.verdict}</p>
                {ranking.weekFit && (
                    <p className="text-xs font-inter text-neutral-500 mt-2">{ranking.weekFit}</p>
                )}
            </div>
        )
    }

    return (
        <div className="border border-[#222222] bg-[#0a0a0a] p-5">
            <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Session Score</p>
            {isPending ? (
                <p className="text-sm font-inter text-neutral-400">Scoring against your history…</p>
            ) : (
                <>
                    <p className="text-sm font-inter text-neutral-400 mb-3">
                        {error ? `Not scored yet. Your session is saved. ${error}` : "Not scored yet."}
                    </p>
                    <Button variant="outline" onClick={() => run(true)} className="h-11 w-full">
                        {error ? "Retry score" : "Score this session"}
                    </Button>
                </>
            )}
        </div>
    )
}
