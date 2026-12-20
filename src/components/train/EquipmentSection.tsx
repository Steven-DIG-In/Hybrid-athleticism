"use client"

import { Button } from "@/components/ui/button"
import { MAX_PLATE_COUNT } from "@/lib/actions/train-programs.helpers"
import { cn } from "@/lib/utils"
import { BAR_OPTIONS, EQUIPMENT_OPTIONS, PLATE_OPTIONS } from "@/lib/train/kit"
import { heaviestLine, liftChoices, oddCountNote, toggleBar, type EquipmentForm } from "./settings-form.state"
import { SECTION_HEADING } from "./styles"

const SUB_HEADING = "block text-xs font-mono uppercase tracking-wider text-neutral-400"

/** What he has: the kit list, his bars, his plates and the bar for each lift. The form saves it. */
export function EquipmentSection({ kit, onKit, form, onForm, liftKeys }: {
    /** null when the list could not be loaded. */
    kit: string[] | null
    onKit: (kit: string[]) => void
    form: EquipmentForm
    onForm: (form: EquipmentForm) => void
    liftKeys: string[]
}) {
    const odd = oddCountNote(form)
    const setCount = (kg: number, count: number) =>
        onForm({ ...form, counts: { ...form.counts, [kg]: Math.min(MAX_PLATE_COUNT, Math.max(0, count)) } })

    return (
        <section className="space-y-5 border border-[#222222] bg-[#0a0a0a] p-4">
            <h2 className={SECTION_HEADING}>Equipment</h2>

            <fieldset className="space-y-2">
                <legend className={SUB_HEADING}>What you have</legend>
                {kit === null && (
                    <p className="text-sm font-inter text-amber-300">Your kit list could not be loaded, so it is left as it is. Reload to change it.</p>
                )}
                {kit !== null && <div className="grid grid-cols-2 gap-2 min-[1000px]:grid-cols-3">
                    {EQUIPMENT_OPTIONS.map(option => {
                        const has = kit.includes(option.id)
                        return (
                            <label
                                key={option.id}
                                className={cn(
                                    "flex min-h-11 cursor-pointer items-center gap-3 border px-3 text-sm font-inter",
                                    has ? "border-cyan-500/60 text-white" : "border-[#222222] text-neutral-300",
                                )}
                            >
                                <input
                                    type="checkbox"
                                    checked={has}
                                    onChange={() => onKit(has ? kit.filter(id => id !== option.id) : [...kit, option.id])}
                                    className="h-5 w-5 shrink-0 accent-cyan-500"
                                />
                                {option.label}
                            </label>
                        )
                    })}
                </div>}
            </fieldset>

            <div className="space-y-4">
                <h3 className={SECTION_HEADING}>Barbell</h3>

                <fieldset className="space-y-2">
                    <legend className={SUB_HEADING}>Bars</legend>
                    <div className="grid grid-cols-3 gap-2">
                        {BAR_OPTIONS.map(bar => (
                            <Button
                                key={bar}
                                type="button"
                                aria-pressed={form.bars.includes(bar)}
                                variant={form.bars.includes(bar) ? "default" : "outline"}
                                onClick={() => onForm(toggleBar(form, bar))}
                                className="min-h-11 normal-case"
                            >
                                {bar} kg
                            </Button>
                        ))}
                    </div>
                </fieldset>

                <fieldset className="space-y-2">
                    <legend className={SUB_HEADING}>Plates</legend>
                    <div className="grid grid-cols-2 gap-2 min-[1000px]:grid-cols-4">
                        {PLATE_OPTIONS.map(kg => (
                            <div key={kg} className="flex items-center justify-between gap-2 border border-[#222222] px-2 py-1">
                                <span className="text-sm font-inter text-neutral-300">{kg} kg</span>
                                <div className="flex items-center">
                                    <button
                                        type="button"
                                        aria-label={`One less ${kg} kg plate`}
                                        disabled={form.counts[kg] <= 0}
                                        onClick={() => setCount(kg, form.counts[kg] - 1)}
                                        className="h-11 w-11 text-xl text-neutral-200 disabled:opacity-30"
                                    >
                                        −
                                    </button>
                                    <span aria-label={`${kg} kg plates`} className="w-7 text-center text-base font-space-grotesk text-white">
                                        {form.counts[kg]}
                                    </span>
                                    <button
                                        type="button"
                                        aria-label={`One more ${kg} kg plate`}
                                        disabled={form.counts[kg] >= MAX_PLATE_COUNT}
                                        onClick={() => setCount(kg, form.counts[kg] + 1)}
                                        className="h-11 w-11 text-xl text-neutral-200 disabled:opacity-30"
                                    >
                                        +
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                    {odd && <p className="text-sm font-inter text-amber-300">{odd}</p>}
                </fieldset>

                <fieldset className="space-y-2">
                    <legend className={SUB_HEADING}>Bar for each lift</legend>
                    <div className="grid grid-cols-1 gap-2 min-[700px]:grid-cols-2">
                        {liftChoices(form, liftKeys).map(lift => (
                            <label key={lift.key} className="flex min-h-11 items-center justify-between gap-3 border border-[#222222] px-3 text-sm font-inter text-neutral-300">
                                {lift.name}
                                <select
                                    value={lift.bar}
                                    onChange={e => onForm({ ...form, liftBars: { ...form.liftBars, [lift.key]: Number(e.target.value) } })}
                                    className="h-11 border border-[#333333] bg-[#111111] px-2 text-base text-white"
                                >
                                    {form.bars.map(bar => <option key={bar} value={bar}>{bar} kg</option>)}
                                </select>
                            </label>
                        ))}
                    </div>
                </fieldset>

                <p className="text-sm font-inter text-neutral-100">{heaviestLine(form)}</p>
            </div>
        </section>
    )
}
