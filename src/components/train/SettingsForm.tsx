"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { callAction } from "@/components/workout/blank-session.state"
import { saveTrainSettings } from "@/lib/actions/train-programs.actions"
import { DOMAINS, type TrainSettings } from "@/lib/actions/train-programs.helpers"
import type { Domain, Level } from "@/lib/train/format"
import { DOMAIN_LABELS, LEVEL_LABELS, loadErrorSentence } from "./program-text"
import { buildSettings, STEP_CHOICES } from "./settings-form.state"
import { parseDecimal } from "./start-form.state"

const LEVELS = Object.keys(LEVEL_LABELS) as Level[]
const DAYS = [1, 2, 3, 4, 5, 6, 7]
const LABEL = "block text-xs font-mono uppercase tracking-wider text-neutral-400"

function Choice({ pressed, onClick, children, className }: {
    pressed: boolean
    onClick: () => void
    children: React.ReactNode
    className?: string
}) {
    return (
        <Button
            type="button"
            aria-pressed={pressed}
            variant={pressed ? "default" : "outline"}
            onClick={onClick}
            className={cn("px-1 normal-case", className)}
        >
            {children}
        </Button>
    )
}

/** Days a week, a level per domain, the smallest weight jump. `onSaved` runs after a successful save. */
export function SettingsForm({ initial, onSaved }: { initial: TrainSettings; onSaved: () => void }) {
    const [days, setDays] = useState(initial.daysPerWeek)
    const [levels, setLevels] = useState<Record<Domain, Level>>(initial.levels)
    const [stepText, setStepText] = useState(String(initial.weightStepKg))
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const inFlight = useRef(false)
    // Strict mode runs effects twice, so set on mount as well as clear on cleanup.
    const mounted = useRef(false)
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
    }, [])

    const save = async () => {
        if (inFlight.current) return
        const built = buildSettings({ days, levels, stepText })
        if ("error" in built) {
            setError(built.error)
            return
        }
        inFlight.current = true
        setSaving(true)
        setError(null)
        const result = await callAction(() => saveTrainSettings(built.settings))
        if (!mounted.current) return
        inFlight.current = false
        setSaving(false)
        if (result.success) onSaved()
        else setError(loadErrorSentence(result.error))
    }

    const stepValue = parseDecimal(stepText)

    return (
        <form
            onSubmit={e => { e.preventDefault(); void save() }}
            className="space-y-6"
        >
            <fieldset className="space-y-2">
                <legend className={LABEL}>Days a week you can train</legend>
                <div className="grid grid-cols-4 gap-2">
                    {DAYS.map(d => (
                        <Choice key={d} pressed={days === d} onClick={() => setDays(d)}>{d}</Choice>
                    ))}
                </div>
            </fieldset>

            {DOMAINS.map(domain => (
                <fieldset key={domain} className="space-y-2">
                    <legend className={LABEL}>{DOMAIN_LABELS[domain]} level</legend>
                    <div className="grid grid-cols-3 gap-2">
                        {LEVELS.map(level => (
                            <Choice
                                key={level}
                                pressed={levels[domain] === level}
                                onClick={() => setLevels(prev => ({ ...prev, [domain]: level }))}
                                className="text-xs"
                            >
                                {LEVEL_LABELS[level]}
                            </Choice>
                        ))}
                    </div>
                </fieldset>
            ))}

            <fieldset className="space-y-2">
                <legend className={LABEL}>Smallest jump you can load on the bar</legend>
                <div className="grid grid-cols-3 gap-2">
                    {STEP_CHOICES.map(step => (
                        <Choice key={step} pressed={stepValue === step} onClick={() => setStepText(String(step))}>
                            {step} kg
                        </Choice>
                    ))}
                </div>
                <label htmlFor="train-step" className="block text-sm font-inter text-neutral-300">Or type your own (kg)</label>
                <Input
                    id="train-step"
                    inputMode="decimal"
                    value={stepText}
                    onChange={e => setStepText(e.target.value)}
                    aria-describedby={error ? "train-settings-error" : undefined}
                />
            </fieldset>

            {error && <p id="train-settings-error" role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            <Button type="submit" disabled={saving} className="w-full h-14">{saving ? "Saving..." : "Save"}</Button>
        </form>
    )
}
