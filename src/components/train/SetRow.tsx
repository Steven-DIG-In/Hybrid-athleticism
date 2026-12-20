import { Check } from "lucide-react"
import { cn } from "@/lib/utils"
import { CountsMark } from "./LiftSections"
import { canUndo, failureText, textLabel, textsOf, tickAction, type TrainSet } from "./train-session.state"

const TICK_LABEL = { save: "Save", clear: "Saved. Mark as not done:", wait: "Saving" }

/** One set while logging: a box for the weight, a box for the reps and a tick that saves them. */
export function SetRow({ set, onType, onTick, onUndo, disabled, plates }: {
    set: TrainSet
    /** The plates a side for the planned weight, e.g. "20 + 10 a side"; nothing when null. */
    plates?: string | null
    onType: (field: "weight" | "reps", text: string) => void
    onTick: () => void
    onUndo: () => void
    disabled: boolean
}) {
    const errorId = `${set.id}-error`
    const action = tickAction(set)
    const done = action === "clear"
    const plan = textsOf(set.target.weight, set.target.reps)
    const differs = plan.weight !== set.weightText || plan.reps !== set.repsText
    const boxes = [
        { field: "weight" as const, label: "KG", name: "weight in kg", mode: "decimal" as const, text: set.weightText },
        { field: "reps" as const, label: "REPS", name: "reps", mode: "numeric" as const, text: set.repsText },
    ]
    return (
        <div className={cn("space-y-2 border p-3", done ? "border-cyan-500/50 bg-[#050505]" : "border-[#333333] bg-[#0c0c0c]")}>
            <CountsMark set={set} />
            <div className="flex items-center gap-3">
                <span className="w-5 shrink-0 text-center text-sm font-mono text-neutral-400">{set.setNumber}</span>
                {boxes.map(box => (
                    <div key={box.field} className="relative min-w-0 flex-1">
                        <span aria-hidden className="absolute left-2 top-1 text-[10px] font-mono text-neutral-400">{box.label}</span>
                        <input
                            type="text"
                            inputMode={box.mode}
                            autoComplete="off"
                            aria-label={`Set ${set.setNumber}, ${box.name}`}
                            aria-invalid={set.error ? true : undefined}
                            aria-describedby={set.error ? errorId : undefined}
                            value={box.text}
                            onFocus={e => e.target.select()}
                            onChange={e => onType(box.field, e.target.value)}
                            disabled={disabled || set.clearing}
                            className="h-14 w-full border border-[#333333] bg-[#111111] pt-2 text-center text-xl font-space-grotesk text-white focus:border-cyan-500 focus:outline-none disabled:opacity-50"
                        />
                    </div>
                ))}
                <button
                    type="button"
                    onClick={onTick}
                    disabled={disabled}
                    aria-label={`${TICK_LABEL[action]} set ${set.setNumber}`}
                    className={cn(
                        "flex h-14 w-14 shrink-0 items-center justify-center border",
                        done ? "border-cyan-400 bg-cyan-500 text-black" : "border-neutral-500 bg-[#1a1a1a] text-neutral-200",
                        action === "wait" && "opacity-50",
                    )}
                >
                    <Check className="h-7 w-7" />
                </button>
            </div>
            {/* Under the weight box: the first box, after the set number. */}
            {plates && <p className="pl-8 text-xs font-inter text-neutral-400">{plates}</p>}
            <div className="flex items-center justify-between gap-3 text-xs font-inter text-neutral-300">
                {/* Always there, because a live region added together with its text is not read out. */}
                <p role="status">
                    {action === "wait" && "Saving..."}
                    {done && "Saved"}
                    {done && set.isPr && <span className="ml-2 font-semibold text-amber-300">Personal best</span>}
                    {set.status === "failed" && <span className="text-amber-300">{failureText(set)}</span>}
                    {set.status === "saved" && action === "save" && "Changed. Tap the tick to save."}
                </p>
                {differs && <p className="shrink-0 text-neutral-400">Plan: {textLabel(plan)}</p>}
            </div>
            {set.error && <p id={errorId} role="alert" className="text-sm font-inter text-red-400">{set.error}</p>}
            {canUndo(set) && (
                <button type="button" onClick={onUndo} disabled={disabled} className="min-h-11 text-sm font-inter text-cyan-400 underline">
                    Undo change
                </button>
            )}
        </div>
    )
}
