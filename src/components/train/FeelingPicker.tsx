"use client"

import { useId, useState } from "react"
import { NO_CONNECTION } from "@/components/workout/blank-session.state"
import { FACES, NOTE_LIMIT, type Face, type Feeling } from "@/lib/actions/train-feelings.helpers"
import { cn } from "@/lib/utils"
import { NOTE_PAUSE_MS, type FeelingEntry } from "./feelings.state"

export const SESSION_QUESTION = "How did the whole session feel?"
/** Draws the picker for one lift, or the session. Draws nothing when the feelings could not be read. */
export type Feel = (part: string, question: string) => React.ReactNode

const COLOURS: Record<Face, { on: string; off: string }> = {
    1: { on: "border-red-500 bg-red-500/30", off: "border-red-500/50 bg-red-500/5" },
    2: { on: "border-orange-500 bg-orange-500/30", off: "border-orange-500/50 bg-orange-500/5" },
    3: { on: "border-yellow-400 bg-yellow-400/30", off: "border-yellow-400/50 bg-yellow-400/5" },
    4: { on: "border-lime-500 bg-lime-500/30", off: "border-lime-500/50 bg-lime-500/5" },
    5: { on: "border-emerald-500 bg-emerald-500/30", off: "border-emerald-500/50 bg-emerald-500/5" },
}

/** Five faces and a note. A tap saves; a tap on the chosen face takes it away. */
export function FeelingPicker({ question, feeling, entry, onChange, onRetry }: {
    question: string
    feeling: Feeling
    /** What became of the newest change, if he changed anything here. */
    entry: FeelingEntry | undefined
    onChange: (feeling: Feeling, pauseMs?: number) => void
    onRetry: () => void
}) {
    const id = useId()
    const [adding, setAdding] = useState(false)
    const [typed, setTyped] = useState(false)
    const noteOpen = adding || typed || feeling.face !== null || feeling.note !== ""

    return (
        <section aria-labelledby={id} className="space-y-3 border border-[#222222] bg-[#0a0a0a] p-3">
            <h3 id={id} className="text-sm font-inter font-semibold text-neutral-100">{question}</h3>
            <div className="grid grid-cols-5 gap-2">
                {FACES.map(({ face, emoji, label }) => {
                    const on = feeling.face === face
                    return (
                        <button
                            key={face}
                            type="button"
                            aria-pressed={on}
                            aria-label={label}
                            onClick={() => onChange({ ...feeling, face: on ? null : face })}
                            className={cn(
                                "flex min-h-16 flex-col items-center justify-center gap-1 border-2",
                                on ? COLOURS[face].on : COLOURS[face].off,
                                feeling.face !== null && !on && "opacity-50",
                            )}
                        >
                            <span aria-hidden className="text-2xl leading-none">{emoji}</span>
                            <span aria-hidden className="text-xs font-inter text-neutral-200">{label}</span>
                        </button>
                    )
                })}
            </div>
            {noteOpen ? (
                <textarea
                    aria-label={`${question} Note`}
                    placeholder="Note (optional)"
                    rows={2}
                    // Only there because he asked for it: the button he tapped is gone.
                    autoFocus={adding}
                    maxLength={NOTE_LIMIT}
                    value={feeling.note}
                    onChange={e => {
                        // Stays open when he empties it.
                        setTyped(true)
                        onChange({ ...feeling, note: e.target.value }, NOTE_PAUSE_MS)
                    }}
                    className="w-full border border-[#333333] bg-[#111111] p-3 text-base font-inter text-white placeholder:text-neutral-500 focus:border-cyan-500 focus:outline-none"
                />
            ) : (
                <button type="button" onClick={() => setAdding(true)} className="min-h-11 text-sm font-inter text-cyan-400 underline">
                    Add a note
                </button>
            )}
            {/* Always there, because a live region added together with its text is not read out. */}
            <p role="status" className="text-xs font-inter text-neutral-300">
                {entry?.status === "saving" && "Saving..."}
                {entry?.status === "saved" && "Saved"}
                {entry?.status === "failed" && (
                    <span className="text-amber-300">
                        Not saved. {entry.error === NO_CONNECTION ? "No connection." : entry.error}
                    </span>
                )}
            </p>
            {entry?.status === "failed" && (
                <button type="button" onClick={onRetry} className="min-h-11 text-sm font-inter text-cyan-400 underline">Try again</button>
            )}
        </section>
    )
}
