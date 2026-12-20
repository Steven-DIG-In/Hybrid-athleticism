"use client"

import { useState } from "react"
import Link from "next/link"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { localDateString } from "@/components/workout/blank-session.state"
import { acceptDrop, restartEnrolment } from "@/lib/actions/train-programs.actions"
import type { TrainHomeProgram } from "@/lib/actions/train-sessions.helpers"
import { HomeCard } from "./HomeCard"
import { HomeNotices, RESUME_ID } from "./HomeNotices"
import { LoadView } from "./LoadView"
import { SECTION_HEADING } from "./styles"
import { LoadedSettings } from "./SettingsScreen"
import { DAYS_HASH, groupPrograms, weekStrip } from "./train-days.state"
import { pastLabel } from "./train-home.state"
import { useHome } from "./use-home"
import { WeekStrip } from "./WeekStrip"

const ROW = "flex items-center min-h-11 text-sm font-space-grotesk font-semibold"

export function TrainHome() {
    const { state, retry, refresh, start, starting, change, busy, error, actedOn } = useHome()
    const [hidden, setHidden] = useState<string[]>([])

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
                        starting={starting === p.enrolmentId}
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
                        <HomeNotices home={home} refreshError={refreshError} onRefresh={() => void refresh()} />
                        {error && !errorHasCard && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}

                        {!home.settingsSaved && <LoadedSettings onSaved={() => void refresh()} />}

                        {groups.mode === "days" ? (
                            <>
                                <section className="space-y-2">
                                    <h2 className={SECTION_HEADING}>This week</h2>
                                    <WeekStrip days={weekStrip(home, today)} />
                                </section>
                                <section className="space-y-3">
                                    <h2 className={SECTION_HEADING}>Today</h2>
                                    {groups.note && <p className="text-sm font-inter text-neutral-300">{groups.note}</p>}
                                    {groups.today.map(({ program, extra }) => card(program, { extra }))}
                                </section>
                                {groups.other.length > 0 && (
                                    <section className="space-y-3">
                                        <h2 className={SECTION_HEADING}>Another day</h2>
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
                                            : "Strength, rowing and running programs."}
                                    </p>
                                </Card>
                            </Link>
                        )}

                        {home.paused.length > 0 && (
                            <section className="space-y-1">
                                <h2 className={SECTION_HEADING}>Paused</h2>
                                {home.paused.map(p => (
                                    <Link key={p.enrolmentId} href={`/train/programs/${p.enrolmentId}`} className={cn(ROW, "text-cyan-400")}>
                                        {p.name}
                                    </Link>
                                ))}
                            </section>
                        )}
                        {home.past.length > 0 && (
                            <section className="space-y-1">
                                <h2 className={SECTION_HEADING}>Past programs</h2>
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
