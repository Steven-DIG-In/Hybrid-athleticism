"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { callAction } from "@/components/workout/blank-session.state"
import { setCardioEffort, uploadCardioFile } from "@/lib/actions/cardio-upload.actions"
import { MAX_FIT_BYTES, OVERSIZE_MESSAGE, type ActivitySummary } from "@/lib/actions/cardio-upload.helpers"

export function CardioUpload() {
    const router = useRouter()
    const [error, setError] = useState<string | null>(null)
    const [existingId, setExistingId] = useState<string | null>(null)
    const [uploaded, setUploaded] = useState<{ workoutId: string; summary: ActivitySummary } | null>(null)
    const [isPending, startTransition] = useTransition()

    const onFile = (file: File | undefined) => {
        if (!file) return
        setError(null)
        setExistingId(null)
        // Over Next's body limit the action never runs, so this check must be here.
        if (file.size > MAX_FIT_BYTES) return setError(OVERSIZE_MESSAGE)

        const form = new FormData()
        form.set("file", file)
        startTransition(async () => {
            try {
                const result = await uploadCardioFile(form)
                if (result.success) {
                    setUploaded(result.data)
                } else {
                    setError(result.error)
                    setExistingId(result.existingWorkoutId ?? null)
                }
            } catch {
                setError("The upload did not finish. Check your connection and try again.")
            }
        })
    }

    /**
     * The upload does not rank. Ranking runs on the session page (?rank=1), where the
     * 60s maxDuration lives and a failed score can offer a retry. It starts only after
     * this step, so the RPE is saved before the score reads it.
     */
    const finish = (rpe: number | null) => {
        if (!uploaded) return
        setError(null)
        startTransition(async () => {
            if (rpe != null) {
                const result = await callAction(() => setCardioEffort(uploaded.workoutId, rpe))
                if (!result.success) return setError(`Effort not saved: ${result.error}`)
            }
            router.push(`/session/${uploaded.workoutId}?rank=1`)
        })
    }

    if (uploaded) {
        const { summary } = uploaded
        return (
            <div className="space-y-5">
                <div className="border border-[#222222] bg-[#0a0a0a] p-5">
                    <p className="font-space-grotesk font-bold text-lg">{summary.name}</p>
                    <p className="text-[11px] font-mono text-neutral-500">{summary.localDate}</p>
                    <p className="text-sm font-inter text-neutral-300 mt-2">
                        {summary.durationMinutes} min
                        {summary.distanceKm != null ? ` · ${summary.distanceKm} km` : ""}
                        {summary.avgHeartRateBpm != null ? ` · avg HR ${summary.avgHeartRateBpm}` : ""}
                        {` · ${summary.lapCount} laps`}
                    </p>
                </div>
                <div>
                    <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">
                        How hard was it? (optional)
                    </p>
                    <div className="grid grid-cols-5 gap-2">
                        {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                            <button
                                key={n}
                                type="button"
                                disabled={isPending}
                                onClick={() => finish(n)}
                                className="h-12 border border-[#333333] bg-[#111] text-sm font-mono text-neutral-200 hover:border-cyan-500/50 disabled:opacity-50"
                            >
                                {n}
                            </button>
                        ))}
                    </div>
                </div>
                {error && <p className="text-xs font-inter text-red-400">{error}</p>}
                <Button variant="outline" disabled={isPending} onClick={() => finish(null)} className="w-full h-12">
                    Skip
                </Button>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <label className="flex items-center justify-center border border-dashed border-[#333333] h-32 text-sm font-inter text-neutral-300 cursor-pointer">
                {isPending ? "Reading file…" : "Choose a .fit or .zip file"}
                {/* No accept filter: iOS can grey out files with an unregistered extension. The server rejects non-FIT files with a clear message. */}
                <input
                    type="file"
                    className="hidden"
                    disabled={isPending}
                    onChange={(e) => {
                        const file = e.target.files?.[0]
                        // Cleared so choosing the same file again, after an error, still fires onChange.
                        e.target.value = ""
                        onFile(file)
                    }}
                />
            </label>
            {error && (
                <p className="text-xs font-inter text-red-400">
                    {error}{" "}
                    {existingId && (
                        <Link href={`/session/${existingId}`} className="underline">Open that session</Link>
                    )}
                </p>
            )}
        </div>
    )
}
