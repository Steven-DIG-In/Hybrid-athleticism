"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { acceptMaxChange } from "@/lib/actions/blank-session.actions"
import { resolveMaxDecision, type MaxDecision, type MaxOutcome } from "@/components/workout/max-prompt.state"
import type { MaxSuggestion } from "@/lib/training/max-suggestion"

/** Old to new, per lift. A training max changes here or not at all. */
export function MaxChangePrompt({ suggestions }: { suggestions: MaxSuggestion[] }) {
    const [outcomes, setOutcomes] = useState<Record<string, MaxOutcome>>({})
    const [isPending, startTransition] = useTransition()
    // Which lift's Accept was tapped, so only that button reads "Updating…".
    const [updating, setUpdating] = useState<string | null>(null)

    const decide = (decision: MaxDecision, suggestion: MaxSuggestion) => {
        setUpdating(decision === "accept" ? suggestion.liftKey : null)
        startTransition(async () => {
            // Never rejects: a lost connection comes back as a failed outcome, shown below.
            const outcome = await resolveMaxDecision(decision, suggestion, acceptMaxChange)
            setOutcomes(prev => ({ ...prev, [suggestion.liftKey]: outcome }))
        })
    }

    if (suggestions.length === 0) return null

    return (
        <div className="border border-amber-500/30 bg-[#0c0a06] p-5 space-y-4">
            <p className="text-[10px] font-mono text-amber-400 uppercase tracking-widest">Training Max</p>
            {suggestions.map(s => {
                const outcome = outcomes[s.liftKey]
                const settled = outcome?.status === "accepted" || outcome?.status === "declined"
                return (
                    <div key={s.liftKey}>
                        <p className="font-space-grotesk font-bold">{s.exercise}</p>
                        <p className="text-sm font-inter text-neutral-300">
                            {s.currentKg} kg → {s.suggestedKg} kg
                        </p>
                        <p className="text-[11px] font-mono text-neutral-500">
                            From {s.evidence.weightKg} kg × {s.evidence.reps}
                            {s.evidence.rirActual != null ? ` @ RIR ${s.evidence.rirActual}` : ""}
                        </p>
                        {outcome?.status === "failed" && (
                            <p className="text-xs font-inter text-red-400 mt-1">
                                Not updated: {outcome.error}. Tap Accept to try again.
                            </p>
                        )}
                        {settled ? (
                            <p className="text-xs font-mono text-neutral-500 mt-2">
                                {outcome.status === "accepted" ? "Updated." : "Kept as it was."}
                            </p>
                        ) : (
                            <div className="flex gap-2 mt-2">
                                <Button className="flex-1 h-11" disabled={isPending} onClick={() => decide("accept", s)}>
                                    {isPending && updating === s.liftKey ? "Updating…" : "Accept"}
                                </Button>
                                <Button variant="outline" className="flex-1 h-11" disabled={isPending} onClick={() => decide("decline", s)}>
                                    Decline
                                </Button>
                            </div>
                        )}
                    </div>
                )
            })}
        </div>
    )
}
