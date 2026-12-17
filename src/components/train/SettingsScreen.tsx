"use client"

import { useRouter } from "next/navigation"
import { getTrainSettings } from "@/lib/actions/train-programs.actions"
import { LoadView } from "./LoadView"
import { SettingsForm } from "./SettingsForm"
import { useLoad } from "./use-load"

export function SettingsScreen({ returnTo }: { returnTo: string }) {
    const router = useRouter()
    const { state, retry } = useLoad(getTrainSettings)
    return (
        <LoadView state={state} retry={retry}>
            {({ settings, saved }) => (
                <div className="space-y-4">
                    {!saved && (
                        <p className="text-sm font-inter text-neutral-300">
                            These are starting guesses. Check them, then save.
                        </p>
                    )}
                    <SettingsForm initial={settings} onSaved={() => router.push(returnTo)} />
                </div>
            )}
        </LoadView>
    )
}
