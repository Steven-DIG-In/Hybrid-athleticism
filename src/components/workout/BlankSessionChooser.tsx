"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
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
            {/* Not <Button asChild>: this Button renders two children, so Slot throws. cn() lets h-14 win over the default h-12. */}
            <Link
                href="/session/upload"
                className={cn(buttonVariants({ variant: "outline" }), "w-full h-14")}
            >
                Upload cardio .fit
            </Link>
            {error && <p className="text-xs font-inter text-red-400">{error}</p>}
        </div>
    )
}
