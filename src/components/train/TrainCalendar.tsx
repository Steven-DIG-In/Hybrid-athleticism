"use client"

import { useState } from "react"
import Link from "next/link"
import { Check, CircleDashed } from "lucide-react"
import { monthDays } from "@/components/dashboard/month-grid"
import { DayFrame, DayHeaders, getModalityMiniConfig, MonthHeader, type useMonth } from "@/components/dashboard/MonthGrid"
import { cn } from "@/lib/utils"
import type { TrainHome } from "@/lib/actions/train-sessions.helpers"
import { mondayOf } from "@/lib/train/dates"
import { calendarSessions, DRAG_TYPE, fullDate, isTrainDrag, pastTheEnd, type CalendarSession, type SessionRef } from "./dashboard.state"

/** Ids of what focus goes to: a session, and a day it may move to. */
export const chipId = (id: string) => `train-chip-${id}`
export const dayId = (date: string) => `train-day-${date}`

const CHIP = "w-full min-h-11 flex items-center gap-1 px-1.5 text-left text-[11px] leading-tight font-inter rounded-md transition-colors " +
    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-cyan-500"

const iconOf = (session: CalendarSession) =>
    session.domain === "strength"
        ? getModalityMiniConfig("LIFTING", "")
        : getModalityMiniConfig("CARDIO", session.domain === "run" ? "run" : "row")
const edgeOf = (session: CalendarSession) => ({ borderLeft: `2px solid ${iconOf(session).accentColor}` })

/** Where there is room the program's letters and the session, else the letters only. Read aloud it is the full name. */
function ChipText({ session }: { session: CalendarSession }) {
    const { icon: Icon, color } = iconOf(session)
    return (
        <>
            {session.notFinished
                ? <CircleDashed aria-hidden className="w-3 h-3 shrink-0 text-neutral-400" />
                : session.doneId
                ? <Check aria-hidden className="w-3 h-3 shrink-0 text-cyan-400" />
                : <Icon aria-hidden className={`hidden @xl:block w-3 h-3 shrink-0 ${color}`} />}
            <span aria-hidden className="@xl:hidden">{session.short}</span>
            <span aria-hidden className="hidden @xl:line-clamp-2 min-w-0">{session.wide}</span>
        </>
    )
}

/** A month of finished and planned sessions. While one is being moved, the days it may go to are buttons. */
export function TrainCalendar({ home, today, month, moving, allowed, onSelect, onDragStart, onDragEnd, onMoveTo }: {
    home: TrainHome
    today: string
    month: ReturnType<typeof useMonth>
    /** Id of the session he is moving, and the days it may go to. */
    moving: string | null
    allowed: string[]
    onSelect: (session: SessionRef, buttonId: string) => void
    onDragStart: (session: SessionRef) => void
    onDragEnd: () => void
    onMoveTo: (date: string) => void
}) {
    const [over, setOver] = useState<string | null>(null)
    const sessions = calendarSessions(home)
    const days = monthDays(month.month.year, month.month.month)
    const thisMonday = mondayOf(today)
    const lastDay = days.filter(d => d.inMonth).at(-1)!.date

    return (
        <div className="@container">
            <MonthHeader month={month.month} onToday={() => month.show(today)} onPrev={month.prev} onNext={month.next} large />
            <DayHeaders gap="gap-0.5 @xl:gap-1.5" />
            <div className="grid grid-cols-7 gap-0.5 @xl:gap-1.5">
                {days.map(({ key, date, inMonth }) => {
                    const open = allowed.includes(date)
                    return (
                        <DayFrame
                            key={key}
                            date={date}
                            inMonth={inMonth}
                            isToday={date === today}
                            isCurrentWeek={mondayOf(date) === thisMonday}
                            marks={date === today && <span className="sr-only">today</span>}
                        >
                            <div className="pt-1 space-y-0.5 @xl:px-1 @xl:pb-1">
                                {(sessions.get(date) ?? []).map(session => {
                                    const { planned } = session
                                    return planned === null ? (
                                        <Link
                                            key={session.id}
                                            href={`/train/session/${session.doneId}`}
                                            aria-label={session.label}
                                            className={cn(CHIP, "text-neutral-400 hover:bg-white/5")}
                                            style={edgeOf(session)}
                                        >
                                            <ChipText session={session} />
                                        </Link>
                                    ) : (
                                        <button
                                            key={session.id}
                                            id={chipId(session.id)}
                                            type="button"
                                            aria-label={session.label}
                                            aria-pressed={moving === session.id}
                                            draggable
                                            onDragStart={e => {
                                                e.dataTransfer.setData(DRAG_TYPE, session.id)
                                                e.dataTransfer.effectAllowed = "move"
                                                // Changing the page inside this event makes Chrome end the drag at once.
                                                setTimeout(() => onDragStart(planned))
                                            }}
                                            onDragEnd={() => {
                                                setOver(null)
                                                onDragEnd()
                                            }}
                                            onClick={() => onSelect(planned, chipId(session.id))}
                                            className={cn(
                                                CHIP,
                                                "text-neutral-100 cursor-grab active:cursor-grabbing",
                                                moving === session.id ? "bg-cyan-500/15 ring-1 ring-inset ring-cyan-500/40" : "bg-white/[0.03] hover:bg-white/10",
                                            )}
                                            style={edgeOf(session)}
                                        >
                                            <ChipText session={session} />
                                        </button>
                                    )
                                })}
                            </div>
                            {open && (
                                <button
                                    id={dayId(date)}
                                    type="button"
                                    aria-label={fullDate(date)}
                                    onClick={() => onMoveTo(date)}
                                    onDragOver={e => {
                                        if (!isTrainDrag(e.dataTransfer.types)) return
                                        e.preventDefault()
                                        e.dataTransfer.dropEffect = "move"
                                        setOver(date)
                                    }}
                                    onDragLeave={() => setOver(null)}
                                    onDrop={e => {
                                        setOver(null)
                                        if (!isTrainDrag(e.dataTransfer.types)) return
                                        e.preventDefault()
                                        onMoveTo(date)
                                    }}
                                    className={cn(
                                        "absolute inset-0 z-10 rounded-lg border border-dashed border-cyan-400/70 bg-cyan-500/10 hover:bg-cyan-500/25",
                                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400",
                                        over === date && "bg-cyan-500/30",
                                    )}
                                />
                            )}
                        </DayFrame>
                    )
                })}
            </div>
            {pastTheEnd(lastDay, today) && (
                <p className="mt-3 text-sm font-inter text-neutral-400">Sessions show up to 8 weeks ahead.</p>
            )}
        </div>
    )
}
