"use client"

import { useRouter } from "next/navigation"
import { getTrainSettings } from "@/lib/actions/train-programs.actions"
import { LoadView } from "./LoadView"
import { SettingsForm } from "./SettingsForm"
import { useLoad } from "./use-load"

/** The settings form with its values loaded. The home screen shows it on a first visit. */
export function LoadedSettings({ onSaved }: { onSaved: () => void }) {
    const { state, retry } = useLoad(getTrainSettings)
    return (
        <LoadView state={state} retry={retry}>
            {({ settings, saved, kit }) => (
                <div className="space-y-4">
                    {!saved && (
                        <p className="text-sm font-inter text-neutral-300">
                            These are starting guesses. Check them, then save.
                        </p>
                    )}
                    <SettingsForm initial={settings} kit={kit} onSaved={onSaved} />
                </div>
            )}
        </LoadView>
    )
}

export function SettingsScreen({ returnTo }: { returnTo: string }) {
    const router = useRouter()
    return <LoadedSettings onSaved={() => router.push(returnTo)} />
}
