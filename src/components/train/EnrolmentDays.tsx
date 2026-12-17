"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { saveTrainDays } from "@/lib/actions/train-programs.actions"
import type { ProgramDefinition } from "@/lib/train/format"
import { DaysPicker } from "./DaysPicker"
import { focusSoon } from "./focus"
import { DAYS_HASH, sameDays } from "./train-days.state"
import { useAction } from "./use-action"

const STATUS_ID = "train-days-status"

/** The day picker on a program's page. It saves by itself: days are not part of the program. */
export function EnrolmentDays({ def, initial }: { def: ProgramDefinition; initial: number[] }) {
    const [saved, setSaved] = useState(initial)
    const [days, setDays] = useState(initial)
    const [justSaved, setJustSaved] = useState(false)
    const { run, busy, error, setError } = useAction()
    const section = useRef<HTMLDivElement>(null)

    // The page has loaded by now, which is too late for the browser to find the place in the link.
    useEffect(() => {
        if (window.location.hash === DAYS_HASH) section.current?.scrollIntoView()
    }, [])

    const pick = (next: number[]) => {
        setError(null)
        setJustSaved(false)
        setDays(next)
    }
    const save = () =>
        void run(() => saveTrainDays(def.domain, days), {
            done: () => {
                setSaved(days)
                setJustSaved(true)
                // The button he tapped goes away.
                focusSoon(STATUS_ID)
            },
        })

    return (
        <div ref={section} className="scroll-mt-20 space-y-3">
            <DaysPicker def={def} days={days} onChange={pick} disabled={busy} />
            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            {!sameDays(days, saved) && (
                <Button onClick={save} disabled={busy} className="w-full">{busy ? "Saving..." : "Save days"}</Button>
            )}
            <p id={STATUS_ID} role="status" tabIndex={-1} className="text-sm font-inter text-neutral-300 focus:outline-none">
                {justSaved && "Saved"}
            </p>
        </div>
    )
}
