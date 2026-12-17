"use client"

import { Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { stepText, type TrainSet } from "./train-session.state"

/** Weight and reps of one set: typed, or moved with plus and minus. */
export function SetEditor({
    set,
    step,
    onType,
    save,
    cancel,
    onNotDone,
    disabled,
}: {
    set: TrainSet
    /** The smallest jump the bar can take. */
    step: number
    onType: (field: "weight" | "reps", text: string) => void
    save: { label: string; onClick: () => void }
    cancel: { label: string; onClick: () => void }
    /** Takes back a logged set. Left out where that is not possible. */
    onNotDone?: () => void
    disabled: boolean
}) {
    const errorId = `${set.id}-error`
    const fields = [
        { field: "weight" as const, label: "Weight (kg)", less: "Less weight", more: "More weight", text: set.weightText, by: step, planned: set.target.weight },
        { field: "reps" as const, label: "Reps", less: "Fewer reps", more: "More reps", text: set.repsText, by: 1, planned: set.target.reps },
    ]
    return (
        <fieldset disabled={disabled} aria-label={`Set ${set.setNumber}`} className="min-w-0 space-y-3 border border-cyan-500/40 p-3">
            {fields.map(f => (
                <div key={f.field} className="space-y-1">
                    <label htmlFor={`${set.id}-${f.field}`} className="block text-sm font-inter text-neutral-300">{f.label}</label>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            aria-label={f.less}
                            onClick={() => onType(f.field, stepText(f.text, -f.by, f.planned))}
                            className="w-14 shrink-0"
                        >
                            <Minus className="w-5 h-5" />
                        </Button>
                        <Input
                            id={`${set.id}-${f.field}`}
                            inputMode={f.field === "weight" ? "decimal" : "numeric"}
                            value={f.text}
                            onChange={e => onType(f.field, e.target.value)}
                            aria-invalid={set.error ? true : undefined}
                            aria-describedby={set.error ? errorId : undefined}
                            className="min-w-0 text-center text-base"
                        />
                        <Button
                            type="button"
                            variant="secondary"
                            size="icon"
                            aria-label={f.more}
                            onClick={() => onType(f.field, stepText(f.text, f.by, f.planned))}
                            className="w-14 shrink-0"
                        >
                            <Plus className="w-5 h-5" />
                        </Button>
                    </div>
                </div>
            ))}
            {set.error && <p id={errorId} role="alert" className="text-sm font-inter text-red-400">{set.error}</p>}
            <div className="grid grid-cols-2 gap-2">
                <Button type="button" onClick={save.onClick} className="px-2">{save.label}</Button>
                <Button type="button" variant="outline" onClick={cancel.onClick} className="px-2">{cancel.label}</Button>
            </div>
            {onNotDone && (
                <Button type="button" variant="ghost" onClick={onNotDone} className="w-full normal-case">Not done</Button>
            )}
        </fieldset>
    )
}
