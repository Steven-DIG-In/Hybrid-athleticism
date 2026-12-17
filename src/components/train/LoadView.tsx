"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import type { Loaded } from "./use-load"

/** One loading state and one error state for every Train screen that reads from the server. */
export function LoadView<T>({
    state,
    retry,
    children,
}: {
    state: Loaded<T>
    retry: () => void
    children: (data: T) => ReactNode
}) {
    if (state.status === "loading") {
        return <p role="status" className="py-6 text-sm font-inter text-neutral-400">Loading...</p>
    }
    if (state.status === "error") {
        return (
            <div role="alert" className="space-y-3 py-2">
                <p className="text-sm font-inter text-red-400">{state.message}</p>
                <Button variant="outline" onClick={retry} className="w-full">Try again</Button>
            </div>
        )
    }
    return <>{children(state.data)}</>
}
