import { useState } from "react"
import Link from "next/link"
import { ChevronDown } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { TrainHome } from "@/lib/actions/train-sessions.helpers"
import { programsWithoutDays, sessionId, upcomingWeek, type SessionRef } from "./dashboard.state"
import { SessionInsideView } from "./SessionInsideView"
import { DAYS_HASH } from "./train-days.state"

const LINK = "inline-flex items-center min-h-11 text-sm font-inter text-cyan-400 underline underline-offset-4"

/** The seven days after today, then the programs that have no days, then the way to another program. */
export function UpcomingWeek({ home, today, movingId, onMove }: {
    home: TrainHome
    today: string
    /** Id of the session he is moving now. */
    movingId: string | null
    onMove: (session: SessionRef, buttonId: string) => void
}) {
    const sessions = upcomingWeek(home, today)
    /** The sessions he opened or closed himself. Until he does, only a program's next one is open. */
    const [opened, setOpened] = useState<Record<string, boolean>>({})
    const withoutDays = programsWithoutDays(home)
    return (
        <section className="space-y-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">Upcoming week</h2>
            {sessions.length > 0 && (
                <ul role="list" className="border border-[#222222] bg-[#0a0a0a] divide-y divide-[#222222]">
                    {sessions.map(({ session, title, day, fullDay, inside }) => {
                        const id = sessionId(session)
                        const buttonId = `train-move-${id}`
                        const insideId = `train-inside-${id}`
                        const open = opened[id] ?? session.isNext
                        return (
                            <li key={id} className="px-4 py-2 space-y-2">
                                <div className="flex items-center gap-3 min-h-11">
                                    <p className="w-8 shrink-0 text-xs font-mono uppercase text-neutral-400">
                                        <span aria-hidden>{day}</span>
                                        <span className="sr-only">{fullDay}</span>
                                    </p>
                                    {inside ? (
                                        <button
                                            type="button"
                                            aria-expanded={open}
                                            aria-controls={open ? insideId : undefined}
                                            onClick={() => setOpened(before => ({ ...before, [id]: !open }))}
                                            className="min-w-0 flex-1 min-h-11 flex items-center gap-2 text-left text-sm font-inter text-neutral-100 hover:text-white"
                                        >
                                            <span className="min-w-0">{title}</span>
                                            <ChevronDown aria-hidden className={cn("w-4 h-4 shrink-0 text-neutral-400 transition-transform", open && "rotate-180")} />
                                        </button>
                                    ) : (
                                        <p className="min-w-0 flex-1 text-sm font-inter text-neutral-100">{title}</p>
                                    )}
                                    <button
                                        id={buttonId}
                                        type="button"
                                        aria-label={`Move ${title}, ${fullDay}`}
                                        aria-pressed={movingId === id}
                                        onClick={() => onMove(session, buttonId)}
                                        className="h-11 min-w-11 shrink-0 text-sm font-inter text-cyan-400 underline underline-offset-4 hover:text-cyan-300 aria-pressed:text-white"
                                    >
                                        Move
                                    </button>
                                </div>
                                {inside && open && (
                                    <div id={insideId} className="pb-2 pl-11">
                                        <SessionInsideView inside={inside} />
                                    </div>
                                )}
                            </li>
                        )
                    })}
                </ul>
            )}
            {sessions.length === 0 && withoutDays.length < home.programs.length && (
                <p className="text-sm font-inter text-neutral-300">Nothing planned in the next seven days.</p>
            )}

            {withoutDays.length > 0 && (
                <div className="space-y-1">
                    <h3 className="text-sm font-space-grotesk font-semibold">No days picked</h3>
                    <ul role="list">
                        {withoutDays.map(p => (
                            <li key={p.enrolmentId} className="flex flex-wrap items-center gap-x-4">
                                <span className="text-sm font-inter text-neutral-100">{p.name}</span>
                                <Link
                                    href={`/train/programs/${p.enrolmentId}${DAYS_HASH}`}
                                    aria-label={`Pick days for ${p.name}`}
                                    className={LINK}
                                >
                                    Pick days
                                </Link>
                                <Link href="/train" aria-label={`Start ${p.name} in Train`} className={LINK}>Start in Train</Link>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <Link href="/train/catalogue" className={cn(buttonVariants({ variant: "outline" }), "w-full")}>
                Add a program
            </Link>
        </section>
    )
}
