"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** What the session did to the program. `justSaved` is the answer to Finish or a correction, with the way out. */
export function SessionResult({ reasons, note, justSaved = false, children }: {
    reasons: string[]
    /** Something to know about the save itself, said first. */
    note?: string
    justSaved?: boolean
    /** Between the answer and the way out. */
    children?: React.ReactNode
}) {
    const heading = useRef<HTMLHeadingElement>(null)
    // The button he pressed is gone, so move to the answer.
    useEffect(() => {
        if (justSaved) heading.current?.focus()
    }, [justSaved])

    return (
        <div className="space-y-4">
            <section role={justSaved ? "status" : undefined} className="space-y-3 border border-cyan-500/40 bg-[#0a0a0a] p-4">
                {note && <p className="text-sm font-inter text-amber-300">{note}</p>}
                <h2 ref={heading} tabIndex={-1} className="scroll-mt-24 text-base font-space-grotesk font-bold focus:outline-none">
                    What changes next time
                </h2>
                <ul className="space-y-2">
                    {reasons.map((reason, i) => (
                        <li key={i} className="text-sm font-inter text-neutral-100">{reason}</li>
                    ))}
                </ul>
            </section>
            {children}
            {justSaved && <Link href="/train" className={cn(buttonVariants(), "w-full h-14")}>Done</Link>}
        </div>
    )
}
