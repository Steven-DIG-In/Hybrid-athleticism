"use client"

import { useId } from "react"
import { Button } from "@/components/ui/button"
import type { ProgramDefinition } from "@/lib/train/format"
import { DOMAIN_ACTIVITY, daysLabel } from "./program-text"
import { shortDay, toggleDay, WEEKDAYS } from "./train-days.state"

/** The weekdays for one kind of training, with the program's own advice. Any number is fine, and so is none. */
export function DaysPicker({ def, days, onChange, disabled = false }: {
    def: ProgramDefinition
    days: number[]
    onChange: (days: number[]) => void
    disabled?: boolean
}) {
    const adviceId = useId()
    return (
        <fieldset disabled={disabled} aria-describedby={adviceId} className="min-w-0 space-y-2">
            <legend className="text-xs font-mono uppercase tracking-wider text-neutral-400">
                Days for {DOMAIN_ACTIVITY[def.domain]}
            </legend>
            {/* The gap is this small so that each button is still 44 px wide on a 360 px phone. */}
            <div className="grid grid-cols-7 gap-0.5">
                {WEEKDAYS.map((name, i) => {
                    const day = i + 1
                    const picked = days.includes(day)
                    return (
                        <Button
                            key={name}
                            type="button"
                            variant={picked ? "default" : "outline"}
                            aria-pressed={picked}
                            aria-label={name}
                            onClick={() => onChange(toggleDay(days, day))}
                            className="px-0 text-xs normal-case tracking-normal"
                        >
                            {shortDay(day)}
                        </Button>
                    )
                })}
            </div>
            <div id={adviceId} className="space-y-1 text-sm font-inter text-neutral-300">
                <p>{daysLabel(def)}</p>
                <p>{def.spacing}</p>
            </div>
        </fieldset>
    )
}
