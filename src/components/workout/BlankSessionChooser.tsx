"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button, buttonVariants } from "@/components/ui/button"
import { callAction, localDateString } from "@/components/workout/blank-session.state"
import { startBlankSession } from "@/lib/actions/blank-session.actions"

export function BlankSessionChooser() {
    const router = useRouter()
    const [error, setError] = useState<string | null>(null)
    const [isPending, startTransition] = useTransition()

    const start = () => {
        setError(null)
        startTransition(async () => {
            const result = await callAction(() => startBlankSession(localDateString()))
            if (result.success) router.push(`/session/${result.data.workoutId}`)
            else setError(`Could not start the session: ${result.error}`)
        })
    }

    return (
        <div className="space-y-3">
            <Button onClick={start} disabled={isPending} className="w-full h-14">Start lifting</Button>
            {/* Not <Button asChild>: this Button wraps its children in a span, so Slot would clone that span, not the link. */}
            <Link
                href="/session/upload"
                className={buttonVariants({ variant: "outline", className: "w-full h-14" })}
            >
                Upload cardio .fit
            </Link>
            {error && <p className="text-xs font-inter text-red-400">{error}</p>}
        </div>
    )
}
