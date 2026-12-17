"use client"

import { useEffect, useState } from "react"

const PATIENCE_MS = 5000

/**
 * Says after a while why a start takes so long. Next runs the server actions of one page one after
 * the other, so a start waits for an AI plan that is being written on the same dashboard.
 */
export function StillWaiting() {
    const [long, setLong] = useState(false)
    useEffect(() => {
        const timer = setTimeout(() => setLong(true), PATIENCE_MS)
        return () => clearTimeout(timer)
    }, [])
    return (
        // There from the start: a screen reader announces only what changes inside it.
        <div role="status" className={long ? undefined : "sr-only"}>
            {long && (
                <p className="text-sm font-inter text-neutral-200">
                    Still waiting. If your AI plan is being written, start from the{" "}
                    {/* A new page load, not next/link: React holds every navigation inside the app back until
                        the plan is written. It also drops the waiting start, so there he starts afresh. */}
                    <a href="/train" className="inline-flex items-center min-h-11 text-cyan-400 underline underline-offset-4">
                        Train tab
                    </a>{" "}
                    instead.
                </p>
            )}
        </div>
    )
}
