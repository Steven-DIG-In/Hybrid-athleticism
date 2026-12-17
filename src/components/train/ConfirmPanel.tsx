"use client"

import { useEffect, useId, useRef } from "react"
import { Button } from "@/components/ui/button"

/** A question with two answers, in the page rather than in a browser dialog. Also used for the offers. */
export function ConfirmPanel({
    question,
    yes,
    no,
    onYes,
    onNo,
    busy,
    error,
    takeFocus = false,
}: {
    question: string
    yes: string
    no: string
    onYes: () => void
    onNo: () => void
    busy: boolean
    error?: string | null
    /** For a question that answers a tap: moves there, so it is read out and scrolled into view. */
    takeFocus?: boolean
}) {
    const id = useId()
    const panel = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (takeFocus) panel.current?.focus()
    }, [takeFocus])

    return (
        <div
            ref={panel}
            tabIndex={-1}
            role="group"
            aria-labelledby={id}
            className="scroll-mb-40 space-y-3 border border-amber-500/40 bg-[#0a0a0a] p-4 focus:outline-none"
        >
            <p id={id} className="text-sm font-inter text-neutral-100">{question}</p>
            <div className="grid grid-cols-2 gap-3">
                <Button type="button" onClick={onYes} disabled={busy} className="h-auto min-h-12 px-2 py-2 whitespace-normal">
                    {yes}
                </Button>
                <Button type="button" variant="outline" onClick={onNo} disabled={busy} className="h-auto min-h-12 px-2 py-2 whitespace-normal">
                    {no}
                </Button>
            </div>
            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
        </div>
    )
}
