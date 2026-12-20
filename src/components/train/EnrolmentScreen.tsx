"use client"

import { useCallback } from "react"
import Link from "next/link"
import { localDateString } from "@/components/workout/blank-session.state"
import { FACES } from "@/lib/actions/train-feelings.helpers"
import { getEnrolmentPage } from "@/lib/actions/train-sessions.actions"
import type { EnrolmentPage } from "@/lib/actions/train-sessions.helpers"
import type { ActionResult } from "@/lib/types/training.types"
import { EnrolmentActions } from "./EnrolmentActions"
import { EnrolmentDays } from "./EnrolmentDays"
import { LoadView } from "./LoadView"
import { ProgramGuidance } from "./ProgramGuidance"
import { currentNumbers, dayLabel, isLive, progressLine, repeatWeekOffer, statusLabel } from "./train-home.state"
import { usesCardioSlots } from "@/lib/train/runner"
import { useLoad } from "./use-load"
import { SECTION_HEADING } from "./styles"

function Numbers({ title, rows }: { title: string; rows: { label: string; value: string; date?: string; detail?: string }[] }) {
    return (
        <section className="space-y-2">
            <h2 className={SECTION_HEADING}>{title}</h2>
            <dl className="border border-[#222222] bg-[#0a0a0a] divide-y divide-[#222222]">
                {rows.map(row => (
                    <div key={row.label} className="flex items-baseline justify-between gap-4 px-4 py-3 text-sm font-inter">
                        <dt className="text-neutral-300">{row.label}</dt>
                        <dd className="text-right text-white">
                            {row.value}
                            {row.date && <span className="block text-xs text-neutral-400">{row.date}</span>}
                            {row.detail && <span className="block text-xs text-neutral-400">{row.detail}</span>}
                        </dd>
                    </div>
                ))}
            </dl>
        </section>
    )
}

function PastSession({ session: s, today }: { session: EnrolmentPage["history"][number]; today: string }) {
    const face = FACES.find(f => f.face === s.feeling?.face)
    return (
        <Link
            href={`/train/session/${s.workoutId}`}
            className="block min-h-11 border border-[#222222] bg-[#0a0a0a] px-4 py-3 space-y-1 hover:bg-white/5"
        >
            <span className="flex items-baseline justify-between gap-3 text-sm font-space-grotesk font-semibold">
                {s.name}
                <span className="shrink-0 text-xs font-inter font-normal text-neutral-400">{dayLabel(s.date, today)}</span>
            </span>
            {s.variant === "short" && <span className="block text-xs font-inter text-amber-300">Rough day</span>}
            {s.feeling && (
                <span className="flex gap-2 text-sm font-inter text-neutral-200">
                    {face && <span role="img" aria-label={`Felt ${face.label.toLowerCase()}`}>{face.emoji}</span>}
                    {/* Two lines here; the session itself has the whole note. */}
                    <span className="min-w-0 break-words line-clamp-2">{s.feeling.note}</span>
                </span>
            )}
            {s.reasons[0] && <span className="block text-sm font-inter text-neutral-300">{s.reasons[0]}</span>}
        </Link>
    )
}

/** One program he is on, or was: numbers, bests, its days, past sessions, and pausing or stopping it. */
export function EnrolmentScreen({ enrolmentId }: { enrolmentId: string }) {
    const load = useCallback(async (): Promise<ActionResult<{ page: EnrolmentPage; today: string }>> => {
        const result = await getEnrolmentPage(enrolmentId)
        return result.success ? { success: true, data: { page: result.data, today: localDateString() } } : result
    }, [enrolmentId])
    const { state, retry, refresh } = useLoad(load)

    const refreshError = state.status === "ready" ? state.refreshError : null
    return (
        <LoadView state={state} retry={retry}>
            {({ page, today }) => {
                const { def, status, bests, history } = page
                const numbers = currentNumbers(page, today)
                const progress = progressLine(def, page.state, status)
                return (
                    <div className="space-y-6">
                        <div className="space-y-1">
                            <h1 className="text-xl font-space-grotesk font-bold">{def.name}</h1>
                            <p role="status" className="text-sm font-inter text-neutral-300">{statusLabel(status)}</p>
                            {progress && <p className="text-sm font-inter text-neutral-100">{progress}</p>}
                        </div>
                        {refreshError && (
                            <p role="alert" className="text-sm font-inter text-amber-300">This may be out of date. {refreshError}</p>
                        )}

                        {(numbers.rows.length > 0 || numbers.note) && (
                            <div className="space-y-2">
                                {numbers.rows.length > 0 && (
                                    <Numbers
                                        title={usesCardioSlots(def) ? "Your numbers" : def.domain === "rower" ? "Target paces" : def.domain === "run" ? "Your times" : "Next top weights"}
                                        rows={numbers.rows}
                                    />
                                )}
                                {numbers.note && <p className="text-sm font-inter text-amber-300">{numbers.note}</p>}
                            </div>
                        )}
                        {bests.length > 0 && (
                            <Numbers title="Bests in this program" rows={bests.map(b => ({ ...b, date: dayLabel(b.date, today) }))} />
                        )}

                        {isLive(status) && page.days && <EnrolmentDays def={def} initial={page.days} />}

                        <ProgramGuidance def={def} folded />

                        <section className="space-y-2">
                            <h2 className={SECTION_HEADING}>Past sessions</h2>
                            {history.length === 0 && <p className="text-sm font-inter text-neutral-300">No sessions yet.</p>}
                            <ul className="space-y-2">
                                {history.map(s => <li key={s.workoutId}><PastSession session={s} today={today} /></li>)}
                            </ul>
                        </section>

                        <EnrolmentActions enrolmentId={enrolmentId} def={def} status={status} repeat={repeatWeekOffer(page)} onChanged={refresh} />
                    </div>
                )
            }}
        </LoadView>
    )
}
