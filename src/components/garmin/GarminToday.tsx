"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { getGarminDashboard } from "@/lib/actions/garmin.actions"
import { localDateString } from "@/components/workout/blank-session.state"
import { SECTION_HEADING } from "@/components/train/styles"
import { computeShown, shouldReload, type LastLoad, type Shown } from "./garmin-today.state"

/** Readiness and this week from Garmin. Shows nothing while loading, on any failure, or before the first pull. */
export function GarminToday() {
    const [shown, setShown] = useState<Shown | null>(null)

    useEffect(() => {
        let alive = true
        let latest = 0
        let last: LastLoad | null = null

        const load = () => {
            // Recomputed on every load: a tab left open overnight must not keep yesterday's "today".
            const today = localDateString()
            const now = new Date()
            const mine = ++latest
            last = { date: today, at: now.getTime() }
            getGarminDashboard(today)
                .then(result => {
                    if (!alive || mine !== latest) return
                    setShown(result.success && result.data.lastOkAt ? computeShown(result.data, today, now) : null)
                })
                .catch(() => {
                    if (alive && mine === latest) setShown(null)
                })
        }
        const onVisible = () => {
            if (document.visibilityState === "visible" && shouldReload(last, localDateString(), Date.now())) load()
        }

        load()
        document.addEventListener("visibilitychange", onVisible)
        return () => {
            alive = false
            document.removeEventListener("visibilitychange", onVisible)
        }
    }, [])

    if (!shown) return null
    const { tiles, updated, week: { items, total } } = shown

    return (
        <div className="space-y-6">
            <section className="space-y-3">
                <h2 className={SECTION_HEADING}>Readiness</h2>
                {/* 2 across at 820 px wide, 4 across from 1024 px */}
                <ul role="list" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {tiles.map(tile => (
                        <li key={tile.title} className="rounded-lg border border-[#222222] bg-[#0a0a0a] p-4 space-y-1">
                            <p className="text-xs font-inter text-neutral-400">{tile.title}</p>
                            <p className="text-xl font-space-grotesk font-bold text-white">{tile.value}</p>
                            {tile.detail.map((line, i) => (
                                <p key={i} className="text-xs font-inter text-neutral-500">{line}</p>
                            ))}
                        </li>
                    ))}
                </ul>
                {updated && <p className="text-xs font-inter text-neutral-500">{updated}</p>}
            </section>

            <section className="space-y-3">
                <h2 className={SECTION_HEADING}>This week from Garmin</h2>
                {items.length > 0 && (
                    <ul role="list" className="rounded-lg border border-[#222222] bg-[#0a0a0a] divide-y divide-[#222222]">
                        {items.map(item => (
                            <li key={item.id} className="px-4 py-3 text-sm font-inter text-neutral-300 space-y-1">
                                <p>
                                    <span className="text-white">{item.day}</span>
                                    {" · "}{item.kind}{" · "}{item.time}{" · "}{item.duration}
                                    {item.hr && <>{" · "}{item.hr}</>}
                                    {item.load && <>{" · "}{item.load}</>}
                                </p>
                                {item.session && (
                                    <Link
                                        href={`/train/session/${item.session.workoutId}`}
                                        className="inline-flex min-h-11 items-center text-cyan-400 underline underline-offset-2"
                                    >
                                        {item.session.name}
                                    </Link>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
                <p className="text-sm font-inter text-neutral-400">{total}</p>
            </section>
        </div>
    )
}
