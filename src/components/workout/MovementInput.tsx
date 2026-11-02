"use client"

import { useState } from "react"
import { filterSuggestions } from "@/components/workout/blank-session.state"
import type { MovementSuggestion } from "@/lib/actions/blank-session.helpers"

/** Typeahead over the athlete's own movements. Free text is always allowed. */
export function MovementInput({
    value,
    onChange,
    suggestions,
    disabled,
}: {
    value: string
    onChange: (value: string) => void
    suggestions: MovementSuggestion[]
    disabled?: boolean
}) {
    const [open, setOpen] = useState(false)
    const matches = filterSuggestions(suggestions, value)

    return (
        <div className="relative">
            <input
                type="text"
                value={value}
                onChange={(e) => { onChange(e.target.value); setOpen(true) }}
                onFocus={() => setOpen(true)}
                // Delayed so a tap on a suggestion lands before the list closes.
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                disabled={disabled}
                placeholder="Movement"
                autoCapitalize="words"
                className="w-full bg-[#111] border border-[#2a2a2a] px-3 h-12 text-base font-inter text-white focus:border-cyan-500/50 focus:outline-none"
            />
            {open && matches.length > 0 && (
                <ul className="absolute z-20 left-0 right-0 mt-1 bg-[#0c0c0c] border border-[#2a2a2a] max-h-60 overflow-y-auto">
                    {matches.map(s => (
                        <li key={s.name}>
                            <button
                                type="button"
                                onClick={() => { onChange(s.name); setOpen(false) }}
                                className="w-full text-left px-3 h-11 text-sm font-inter text-neutral-200 hover:bg-white/5"
                            >
                                {s.name}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
