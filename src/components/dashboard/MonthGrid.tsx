'use client'

import { useCallback, useState, type HTMLAttributes, type ReactNode } from 'react'
import {
    Activity, Bike, ChevronLeft, ChevronRight, Dumbbell,
    Flame, Footprints, Heart, Mountain, Target, Waves,
} from 'lucide-react'
import { DAY_HEADERS, MONTH_NAMES, monthOf, shiftMonth, type Month } from './month-grid'

/** What the month calendars of the AI planner and of the programs share. */

// ─── Modality Config ───────────────────────────────────────────────────────

/** The icon and colors of a kind of training on a calendar. */
export function getModalityMiniConfig(modality: string, name: string) {
    const lowerName = name.toLowerCase()

    if (modality === 'CARDIO' && (lowerName.includes('mobility') || lowerName.includes('stretch') || lowerName.includes('recovery'))) {
        return { icon: Activity, color: 'text-teal-500', accentColor: 'rgba(13,148,136,0.5)' }
    }

    switch (modality) {
        case 'LIFTING': return { icon: Dumbbell, color: 'text-amber-500', accentColor: 'rgba(217,119,6,0.5)' }
        case 'CARDIO': {
            if (lowerName.includes('run')) return { icon: Footprints, color: 'text-emerald-500', accentColor: 'rgba(5,150,105,0.5)' }
            if (lowerName.includes('row')) return { icon: Waves, color: 'text-emerald-500', accentColor: 'rgba(5,150,105,0.5)' }
            if (lowerName.includes('cycle') || lowerName.includes('bike')) return { icon: Bike, color: 'text-emerald-500', accentColor: 'rgba(5,150,105,0.5)' }
            if (lowerName.includes('swim')) return { icon: Waves, color: 'text-emerald-500', accentColor: 'rgba(5,150,105,0.5)' }
            if (lowerName.includes('ruck')) return { icon: Mountain, color: 'text-stone-400', accentColor: 'rgba(146,64,14,0.5)' }
            return { icon: Heart, color: 'text-emerald-500', accentColor: 'rgba(5,150,105,0.5)' }
        }
        case 'RUCKING': return { icon: Mountain, color: 'text-stone-400', accentColor: 'rgba(146,64,14,0.5)' }
        case 'METCON': return { icon: Flame, color: 'text-orange-500', accentColor: 'rgba(234,88,12,0.5)' }
        default: return { icon: Target, color: 'text-neutral-400', accentColor: 'rgba(163,163,163,0.5)' }
    }
}

// ─── Month ─────────────────────────────────────────────────────────────────

/** The month on screen. `show` goes to the month of a date. */
export function useMonth(initialDate: string) {
    const [month, setMonth] = useState<Month>(() => monthOf(initialDate))
    const show = useCallback((date: string) => setMonth(monthOf(date)), [])
    return { month, show, prev: () => setMonth(shiftMonth(month, -1)), next: () => setMonth(shiftMonth(month, 1)) }
}

/** `large` gives the buttons a finger's size. `children` sits before them. */
export function MonthHeader({ month, onToday, onPrev, onNext, large = false, children }: {
    month: Month
    onToday: () => void
    onPrev: () => void
    onNext: () => void
    large?: boolean
    children?: ReactNode
}) {
    const arrow = `${large ? 'flex h-11 w-11 items-center justify-center' : 'p-1.5'} text-neutral-500 hover:text-white transition-colors rounded-md hover:bg-white/5`
    return (
        <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
                <h2 className="text-lg font-space-grotesk font-bold tracking-tight text-white uppercase">
                    {MONTH_NAMES[month.month]}
                </h2>
                <span className="text-sm font-space-grotesk text-neutral-500">{month.year}</span>
            </div>

            <div className="flex items-center gap-1.5">
                {children}

                <button
                    type="button"
                    onClick={onToday}
                    className={`${large ? 'h-11 px-3 text-xs' : 'px-2.5 py-1 text-[9px]'} font-mono text-neutral-400 uppercase tracking-wider border border-[#222] bg-[#0a0a0a] rounded-md hover:border-cyan-500/30 hover:text-cyan-400 transition-colors`}
                >
                    Today
                </button>
                <button type="button" aria-label="Previous month" onClick={onPrev} className={arrow}>
                    <ChevronLeft className="w-4 h-4" />
                </button>
                <button type="button" aria-label="Next month" onClick={onNext} className={arrow}>
                    <ChevronRight className="w-4 h-4" />
                </button>
            </div>
        </div>
    )
}

/** Monday to Sunday. `gap` must be that of the grid below it. */
export function DayHeaders({ gap = 'gap-1.5' }: { gap?: string }) {
    return (
        <div className={`grid grid-cols-7 ${gap} mb-1.5`}>
            {DAY_HEADERS.map((day) => (
                <div key={day} className="px-2 py-1.5 text-center">
                    <span className="text-[10px] font-mono text-neutral-500 uppercase tracking-[0.15em]">
                        {day}
                    </span>
                </div>
            ))}
        </div>
    )
}

// ─── Day ───────────────────────────────────────────────────────────────────

/** The box of one day: its number, the mark for today, and whatever the calendar puts in it. */
export function DayFrame({ date, inMonth, isToday, isCurrentWeek, marks, className = '', children, ...div }: {
    date: string
    inMonth: boolean
    isToday: boolean
    isCurrentWeek: boolean
    /** Shown across from the number. */
    marks?: ReactNode
} & HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            className={`relative group min-h-[80px] border border-[#1a1a1a] rounded-lg overflow-hidden transition-all duration-150 ${
                !inMonth
                    ? 'bg-[#050505]/50'
                    : isCurrentWeek
                        ? 'bg-[#0c0c0c]'
                        : 'bg-[#080808]'
            } ${className}`}
            {...div}
        >
            {/* Today highlight — left edge accent */}
            {isToday && (
                <div className="absolute left-0 top-0 bottom-0 w-[2px] bg-cyan-500 rounded-l-lg" />
            )}

            {/* Header row */}
            <div className="flex items-center justify-between px-2 pt-1.5">
                <span className={`text-[11px] font-space-grotesk font-bold ${
                    !inMonth
                        ? 'text-neutral-700'
                        : isToday
                            ? 'text-cyan-400'
                            : 'text-neutral-400'
                }`}>
                    {Number(date.slice(8))}
                </span>

                <div className="flex items-center gap-1">{marks}</div>
            </div>

            {children}
        </div>
    )
}
