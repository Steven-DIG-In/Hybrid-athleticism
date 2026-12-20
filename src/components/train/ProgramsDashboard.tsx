"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { Check, CircleDashed, X } from "lucide-react"
import { DayHeaders, useMonth } from "@/components/dashboard/MonthGrid"
import { LoadInterferenceGraph } from "@/components/dashboard/LoadInterferenceGraph"
import { monthDays } from "@/components/dashboard/month-grid"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { moveTrainSession } from "@/lib/actions/train-sessions.actions"
import type { TrainHome } from "@/lib/actions/train-sessions.helpers"
import { addDays, mondayOf } from "@/lib/train/dates"
import { allowedDays, fullDate, insideSession, movingSentence, sessionId, todaySessions, weekLoad, withMove, type SessionRef } from "./dashboard.state"
import { focusSoon } from "./focus"
import { HomeNotices, RESUME_ID } from "./HomeNotices"
import { LoadView } from "./LoadView"
import { SessionInsideView } from "./SessionInsideView"
import { TodayCard } from "./TodayCard"
import { chipId, dayId, TrainCalendar } from "./TrainCalendar"
import { UpcomingWeek } from "./UpcomingWeek"
import { useAction } from "./use-action"
import { useHome } from "./use-home"

const HEADING = "text-xs font-mono uppercase tracking-wider text-neutral-400"
const MOVE_HINT = "Choose a session to see what is in it or move it. You can also drag it."
const CANCEL_ID = "train-move-cancel"

type Hook = ReturnType<typeof useHome>
type Shown = { home: TrainHome; today: string }

/**
 * The programs on the dashboard. `whenNone` takes their place when he turns out to have none, and
 * `children` always follow. `withPrograms` comes last, and only when `whenNone` is not there.
 */
export function ProgramsDashboard({ whenNone, withPrograms, children }: {
    whenNone: ReactNode
    withPrograms?: ReactNode
    children?: ReactNode
}) {
    const hook = useHome()
    const { state, retry, refresh } = hook
    const none = state.status === "ready" && state.data.home.programs.length === 0
    return (
        <div className="space-y-4">
            <LoadView state={state} retry={retry}>
                {({ home, today }) => (
                    <div className="space-y-4">
                        <HomeNotices
                            home={home}
                            refreshError={state.status === "ready" ? state.refreshError : null}
                            onRefresh={() => void refresh()}
                        />
                        {none ? whenNone : home.daysKnown
                            ? <Programs home={home} today={today} hook={hook} />
                            : <DaysUnknown home={home} onRetry={retry} />}
                    </div>
                )}
            </LoadView>
            {children}
            {!none && state.status !== "loading" && withPrograms}
        </div>
    )
}

/** Without his days there is nothing to put on a date, but he can still train. */
function DaysUnknown({ home, onRetry }: { home: TrainHome; onRetry: () => void }) {
    return (
        <div className="space-y-4">
            <div role="alert" className="space-y-3">
                <p className="text-sm font-inter text-amber-300">Your training days could not be read, so your sessions have no dates right now.</p>
                <Button variant="outline" onClick={onRetry} className="w-full">Try again</Button>
            </div>
            <section className="space-y-2">
                <h2 className={HEADING}>You can still train</h2>
                <ul role="list" className="space-y-2">
                    {home.programs.map(p => (
                        <li key={p.enrolmentId}>
                            <Link href="/train" className={cn(buttonVariants({ variant: "secondary" }), "w-full h-auto min-h-12 px-4 py-3 whitespace-normal normal-case")}>
                                Start {p.name} in Train
                            </Link>
                        </li>
                    ))}
                </ul>
            </section>
        </div>
    )
}

function Programs({ home, today, hook }: Shown & { hook: Hook }) {
    const { refresh, update, start, starting, startPending, busy, error, actedOn } = hook
    const month = useMonth(today)
    const save = useAction()
    /**
     * The session he is moving, and the button he chose it with, which gets the focus back. `dragged`:
     * he is not asking what is in it, and a panel could cover the day he drags it to.
     */
    const [moving, setMoving] = useState<{ ref: SessionRef; buttonId: string; dragged?: true } | null>(null)
    const calendar = useRef<HTMLElement>(null)
    const panel = useRef<HTMLDivElement>(null)

    const now = todaySessions(home, today)
    const blockedBy = home.openWorkoutId ? RESUME_ID : null
    const errorHasCard = now.cards.some(c => c.program.enrolmentId === actedOn)

    // Looked up each time: a refresh may have taken the session away.
    const session = moving && home.plan.find(s => sessionId(s) === sessionId(moving.ref))
    const allowed = session ? allowedDays(session, today) : []
    const title = session && `${home.programs.find(p => p.enrolmentId === session.enrolmentId)?.name}: ${session.name}`

    // In the list he can open it where it is.
    const inside = session && !moving.dragged && moving.buttonId === chipId(sessionId(session)) ? insideSession(home, session) : null

    const cancelId = session ? moving.buttonId : null
    useEffect(() => {
        if (cancelId === null) return
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return
            setMoving(null)
            focusSoon(cancelId)
        }
        document.addEventListener("keydown", onKey)
        return () => document.removeEventListener("keydown", onKey)
    }, [cancelId])

    const cancel = () => {
        setMoving(null)
        if (moving) focusSoon(moving.buttonId)
    }

    /** On a phone the panel takes the lower half: brings the session and the days it may go to above it. */
    const clearOfPanel = (ids: string[]) => {
        const cover = panel.current?.getBoundingClientRect()
        const boxes = ids.flatMap(id => document.getElementById(id)?.getBoundingClientRect() ?? [])
        const top = Math.min(...boxes.map(b => b.top))
        if (cover && boxes.some(b => b.right > cover.left && b.bottom > cover.top)) window.scrollBy({ top: top - 16, behavior: "smooth" })
    }

    const select = (ref: SessionRef, buttonId: string) => {
        if (save.busy) return
        if (session && sessionId(session) === sessionId(ref)) return cancel()
        const chosen = home.plan.find(s => sessionId(s) === sessionId(ref))
        if (!chosen) return
        save.setError(null)
        setMoving({ ref, buttonId })

        const fromList = buttonId !== chipId(sessionId(ref))
        const inView = monthDays(month.month.year, month.month.month).some(d => d.date === chosen.date)
        if (!inView) month.show(chosen.date)
        // Once the days are buttons: the keyboard goes on from the first one, and on a phone the
        // calendar is far below the list.
        setTimeout(() => {
            if (fromList) {
                const wide = window.matchMedia("(min-width: 1024px)").matches
                calendar.current?.scrollIntoView({ block: wide ? "nearest" : "start" })
            }
            const day = allowedDays(chosen, today).map(d => document.getElementById(dayId(d))).find(el => el !== null)
            const target = day ?? document.getElementById(CANCEL_ID)
            target?.focus({ preventScroll: true })
            if (!fromList) clearOfPanel([buttonId, ...allowedDays(chosen, today).map(dayId)])
        })
    }

    const moveTo = (to: string) => {
        if (!session || save.busy) return
        const { enrolmentId, from, date: was } = session
        const chip = chipId(sessionId(session))
        const show = (date: string) => update(shown => ({ ...shown, home: withMove(shown.home, session, date) }))
        setMoving(null)
        show(to)
        focusSoon(chip)
        void save.run(() => moveTrainSession({ enrolmentId, from, to, today }), {
            done: refresh,
            failed: async () => {
                // On screen before the focus moves: the place it was moved to is about to go, and focus with it.
                flushSync(() => show(was))
                focusSoon(chip)
                await refresh()
            },
        })
    }

    return (
        <div className="space-y-6 lg:space-y-0 lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-6">
            <div className="min-w-0 space-y-6">
                <section className="space-y-3">
                    <h2 className={HEADING}>Today</h2>
                    {error && !errorHasCard && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
                    {now.cards.map(({ program, extra }) => (
                        <TodayCard
                            // A page left open overnight must not keep yesterday's choice of session.
                            key={`${program.enrolmentId}:${today}:${extra ?? ""}`}
                            program={program}
                            extra={extra}
                            blockedBy={blockedBy}
                            busy={busy}
                            starting={starting === program.enrolmentId}
                            waiting={startPending && starting === program.enrolmentId}
                            error={actedOn === program.enrolmentId ? error : null}
                            onStart={rx => start(program.enrolmentId, rx)}
                        />
                    ))}
                    {now.note && <p className="text-sm font-inter text-neutral-300">{now.note}</p>}
                    {now.finished.map(f => (
                        <Link
                            key={f.workoutId}
                            href={`/train/session/${f.workoutId}`}
                            className="flex items-center gap-2 min-h-11 border border-[#222222] bg-[#0a0a0a] px-4 py-2 text-sm font-inter text-neutral-200 hover:bg-white/5"
                        >
                            {f.completed
                                ? <Check aria-hidden className="w-4 h-4 shrink-0 text-cyan-400" />
                                : <CircleDashed aria-hidden className="w-4 h-4 shrink-0 text-neutral-500" />}
                            <span>
                                <span className="sr-only">{f.completed ? "Done: " : "Not finished: "}</span>
                                {f.title}{!f.completed && " · not finished"}
                            </span>
                        </Link>
                    ))}
                </section>
                <UpcomingWeek home={home} today={today} movingId={session ? sessionId(session) : null} onMove={select} />
            </div>

            <div className="min-w-0 space-y-6">
                <section>
                    <h2 className={HEADING}>This week&apos;s load</h2>
                    <DayHeaders />
                    <LoadInterferenceGraph
                        dayLoadSummaries={weekLoad(home, today)}
                        weekStartDate={mondayOf(today)}
                        weekEndDate={addDays(mondayOf(today), 6)}
                    />
                </section>
                <section ref={calendar} aria-label="Calendar" className="scroll-mt-20 space-y-2">
                    {/* Always there, so that the calendar does not jump away under a session he drags. */}
                    <div className="flex items-center justify-between gap-3 min-h-11">
                        <p role="status" className={cn("text-sm font-inter", title ? "text-cyan-300" : "text-neutral-400")}>
                            {save.busy ? "Saving..." : title ? movingSentence(title, allowed) : home.plan.length > 0 && MOVE_HINT}
                        </p>
                        {title && (
                            <Button id={CANCEL_ID} variant="outline" onClick={cancel} className="h-11 shrink-0 px-4">
                                {allowed.length > 0 ? "Cancel" : "Close"}
                            </Button>
                        )}
                    </div>
                    {save.error && <p role="alert" className="text-sm font-inter text-red-400">{save.error}</p>}
                    <TrainCalendar
                        home={home}
                        today={today}
                        month={month}
                        moving={session ? sessionId(session) : null}
                        allowed={allowed}
                        onSelect={select}
                        onDragStart={ref => {
                            if (!save.busy) setMoving({ ref, buttonId: chipId(sessionId(ref)), dragged: true })
                        }}
                        onDragEnd={() => setMoving(null)}
                        onMoveTo={moveTo}
                    />
                    {/* Over the page, and on a wide screen over the list, so that the calendar stays in sight. */}
                    {inside && <div aria-hidden className="h-[45vh] lg:hidden" />}
                    {inside && session && (
                        <div
                            ref={panel}
                            role="region"
                            aria-label="In this session"
                            className="fixed z-30 inset-x-4 bottom-20 max-h-[45vh] overflow-y-auto border border-cyan-500/40 bg-[#0a0a0a] p-4 space-y-3 shadow-2xl lg:right-auto lg:left-[max(1rem,calc(50vw-39rem))] lg:w-[360px]"
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <h3 className="text-sm font-space-grotesk font-bold">{title}</h3>
                                    <p className="text-xs font-inter text-neutral-400">{fullDate(session.date)}</p>
                                </div>
                                <Button variant="ghost" onClick={cancel} aria-label="Close" className="h-11 w-11 shrink-0 p-0">
                                    <X aria-hidden className="w-4 h-4" />
                                </Button>
                            </div>
                            <SessionInsideView inside={inside} />
                            <p className="text-sm font-inter text-cyan-300">
                                {allowed.length > 0 ? "To move it, choose a marked day." : "No free day to move it to."}
                            </p>
                        </div>
                    )}
                </section>
            </div>
        </div>
    )
}
