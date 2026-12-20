import { Check, CircleDashed } from "lucide-react"
import { cn } from "@/lib/utils"
import { spokenDay, type StripDay } from "./train-days.state"

/** The week at a glance, in seven columns. Read aloud it is a list of seven sentences. */
export function WeekStrip({ days }: { days: StripDay[] }) {
    return (
        <ul role="list" className="grid grid-cols-7 border border-[#222222] bg-[#0a0a0a]">
            {days.map(day => (
                <li key={day.label} className={cn("min-w-0 py-2 text-center text-xs font-inter", day.isToday && "bg-white/10")}>
                    <span className="sr-only">{spokenDay(day)}</span>
                    <div aria-hidden className="space-y-1">
                        <p className={day.isToday ? "font-semibold text-white" : "text-neutral-400"}>{day.label}</p>
                        {day.items.map(item => (
                            <p key={item.domain} className={cn("flex items-center justify-center gap-0.5", item.done ? "text-cyan-400" : item.notFinished ? "text-neutral-400" : "text-neutral-100")}>
                                {item.text}
                                {item.done && <Check className="h-3 w-3 shrink-0" />}
                                {item.notFinished && <CircleDashed aria-hidden className="h-3 w-3 shrink-0" />}
                            </p>
                        ))}
                        {day.items.length === 0 && <p className="text-neutral-400">–</p>}
                        {day.isToday && <p className="text-neutral-300">today</p>}
                    </div>
                </li>
            ))}
        </ul>
    )
}
