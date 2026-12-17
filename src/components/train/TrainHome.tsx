"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { localDateString } from "@/components/workout/blank-session.state"
import { acceptDrop, restartEnrolment } from "@/lib/actions/train-programs.actions"
import { getTrainHome, startTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainHome as Home, TrainHomeProgram } from "@/lib/actions/train-sessions.helpers"
import type { Prescription } from "@/lib/train/format"
import type { ActionResult } from "@/lib/types/training.types"
import { HomeCard } from "./HomeCard"
import { LoadView } from "./LoadView"
import { LoadedSettings } from "./SettingsScreen"
import { DAYS_HASH, groupPrograms, weekStrip } from "./train-days.state"
import { pastLabel, resumeSentence } from "./train-home.state"
import { useAction } from "./use-action"
import { useLoad } from "./use-load"
import { WeekStrip } from "./WeekStrip"

const RESUME_ID = "train-open-session"
const ROW = "flex items-center min-h-11 text-sm font-space-grotesk font-semibold"
const HEADING = "text-xs font-mono uppercase tracking-wider text-neutral-400"

/** The day it was asked for comes along, so "yesterday" and the offers always speak of the same day. */
async function loadHome(): Promise<ActionResult<{ home: Home; today: string }>> {
    const today = localDateString()
    const result = await getTrainHome(today)
    return result.success ? { success: true, data: { home: result.data, today } } : result
}

export function TrainHome() {
    const router = useRouter()
    const { state, retry, refresh } = useLoad(loadHome)
    const { run, busy, error } = useAction()
    /** The card the last action was on, so its error shows there. */
    const [actedOn, setActedOn] = useState<string | null>(null)
    const [hidden, setHidden] = useState<string[]>([])

    // A phone keeps tabs open overnight: read again whenever the page comes back into view.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState === "visible") void refresh()
        }
        document.addEventListener("visibilitychange", onVisible)
        return () => document.removeEventListener("visibilitychange", onVisible)
    }, [refresh])

    const start = (enrolmentId: string, rx: Prescription) => {
        setActedOn(enrolmentId)
        void run(
            () => startTrainSession({
                enrolmentId, sessionKey: rx.sessionKey, variant: rx.variant, today: localDateString(),
            }),
            // A refusal usually means that something changed on another device.
            { done: ({ workoutId }) => router.push(`/train/session/${workoutId}`), failed: refresh, leaves: true },
        )
    }
    const change = (enrolmentId: string, action: () => Promise<ActionResult<unknown>>) => {
        setActedOn(enrolmentId)
        void run(action, { done: refresh, failed: refresh })
    }

    const refreshError = state.status === "ready" ? state.refreshError : null
    return (
        <LoadView state={state} retry={retry}>
            {({ home, today }) => {
                const errorHasCard = home.programs.some(p => p.enrolmentId === actedOn)
                const groups = groupPrograms(home, today)
                const card = (p: TrainHomeProgram, place?: { next?: string | null; extra?: string | null }) => (
                    <HomeCard
                        // A page left open overnight must not keep yesterday's choice of session.
                        key={`${p.enrolmentId}:${place?.extra ?? ""}`}
                        program={p}
                        today={today}
                        blockedBy={home.openWorkoutId ? RESUME_ID : null}
                        hidden={hidden}
                        busy={busy}
                        error={actedOn === p.enrolmentId ? error : null}
                        grouped={place !== undefined}
                        next={place?.next}
                        opensWith={place?.extra ?? null}
                        onStart={rx => start(p.enrolmentId, rx)}
                        onRestart={() => change(p.enrolmentId, () => restartEnrolment(p.enrolmentId, localDateString()))}
                        onDrop={lift => change(p.enrolmentId, () => acceptDrop(p.enrolmentId, lift))}
                        onHide={key => setHidden(keys => [...keys, key])}
                    />
                )
                return (
                    <div className="space-y-4">
                        {refreshError && (
                            <div role="alert" className="space-y-3">
                                <p className="text-sm font-inter text-amber-300">This may be out of date. {refreshError}</p>
                                <Button variant="outline" onClick={() => void refresh()} className="w-full">Try again</Button>
                            </div>
                        )}
                        {home.openWorkoutId && (
                            <div className="space-y-3 border border-cyan-500/40 bg-cyan-950/20 p-4">
                                <p id={RESUME_ID} className="text-sm font-inter text-neutral-100">
                                    {resumeSentence(home)}
                                </p>
                                <Link href={`/train/session/${home.openWorkoutId}`} className={cn(buttonVariants(), "w-full h-14")}>
                                    Resume
                                </Link>
                            </div>
                        )}
                        {error && !errorHasCard && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}

                        {!home.settingsSaved && <LoadedSettings onSaved={() => void refresh()} />}

                        {groups.mode === "days" ? (
                            <>
                                <section className="space-y-2">
                                    <h2 className={HEADING}>This week</h2>
                                    <WeekStrip days={weekStrip(home, today)} />
                                </section>
                                <section className="space-y-3">
                                    <h2 className={HEADING}>Today</h2>
                                    {groups.note && <p className="text-sm font-inter text-neutral-300">{groups.note}</p>}
                                    {groups.today.map(({ program, extra }) => card(program, { extra }))}
                                </section>
                                {groups.other.length > 0 && (
                                    <section className="space-y-3">
                                        <h2 className={HEADING}>Another day</h2>
                                        {groups.other.map(({ program, next }) => card(program, { next }))}
                                    </section>
                                )}
                            </>
                        ) : (
                            <>
                                {home.programs.map(p => card(p))}
                                {groups.offerDays && (
                                    <div className="text-sm font-inter text-neutral-300">
                                        <p>Want to see your week? Pick days for each program.</p>
                                        <ul className="flex flex-wrap gap-x-4">
                                            {home.programs.map(p => (
                                                <li key={p.enrolmentId}>
                                                    <Link
                                                        href={`/train/programs/${p.enrolmentId}${DAYS_HASH}`}
                                                        className="inline-flex items-center min-h-11 text-cyan-400 underline underline-offset-4"
                                                    >
                                                        {p.name}
                                                    </Link>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </>
                        )}

                        {home.settingsSaved && (
                            <Link href="/train/catalogue" className="block">
                                <Card className="bg-[#0a0a0a] p-4 hover:bg-white/5">
                                    <p className="text-lg font-space-grotesk font-bold">Catalogue</p>
                                    <p className="text-sm font-inter text-neutral-400">
                                        {home.programs.length === 0
                                            ? "You have no active program. Pick one to start."
                                            : "Strength and rower programs."}
                                    </p>
                                </Card>
                            </Link>
                        )}

                        {home.paused.length > 0 && (
                            <section className="space-y-1">
                                <h2 className={HEADING}>Paused</h2>
                                {home.paused.map(p => (
                                    <Link key={p.enrolmentId} href={`/train/programs/${p.enrolmentId}`} className={cn(ROW, "text-cyan-400")}>
                                        {p.name}
                                    </Link>
                                ))}
                            </section>
                        )}
                        {home.past.length > 0 && (
                            <section className="space-y-1">
                                <h2 className={HEADING}>Past programs</h2>
                                {home.past.map(p => (
                                    <Link key={p.enrolmentId} href={`/train/programs/${p.enrolmentId}`} className={cn(ROW, "text-neutral-300 hover:text-white")}>
                                        {pastLabel(p, today)}
                                    </Link>
                                ))}
                            </section>
                        )}
                        {home.settingsSaved && (
                            <Link href="/train/settings" className={cn(ROW, "text-neutral-300 hover:text-white")}>Settings</Link>
                        )}
                    </div>
                )
            }}
        </LoadView>
    )
}
