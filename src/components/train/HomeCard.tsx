"use client"

import { useState } from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { TrainHomeProgram } from "@/lib/actions/train-sessions.helpers"
import type { Prescription } from "@/lib/train/format"
import { ConfirmPanel } from "./ConfirmPanel"
import { PrescriptionView } from "./PrescriptionView"
import { DAYS_HASH } from "./train-days.state"
import { dropKey, dropSentence, lastDoneSentence, queuedSessionLabel, restartKey, restartSentence } from "./train-home.state"

const WIDE = "w-full h-auto min-h-12 px-3 py-3 whitespace-normal normal-case"

/** One active program: its offers, its next session, and the short or optional ones in its place when chosen. */
export function HomeCard({
    program,
    today,
    blockedBy,
    hidden,
    busy,
    error,
    grouped = false,
    next,
    opensWith,
    onStart,
    onRestart,
    onDrop,
    onHide,
}: {
    program: TrainHomeProgram
    today: string
    /** Id of the text that says why nothing can be started, when a session is open. */
    blockedBy: string | null
    /** Keys of the offers he turned down since the page loaded. */
    hidden: string[]
    busy: boolean
    error: string | null
    /** It sits under a heading such as Today, so its own headings go one level down. */
    grouped?: boolean
    /** Under Another day: the next day picked for it, or null when none is. */
    next?: string | null
    /** Key of the optional session to show first, on a day the program's queue does not need. */
    opensWith: string | null
    onStart: (rx: Prescription) => void
    onRestart: () => void
    onDrop: (lift: string) => void
    onHide: (key: string) => void
}) {
    const [choice, setChoice] = useState<"full" | "short" | { optional: string }>(
        opensWith === null ? "full" : { optional: opensWith },
    )
    const chosen = typeof choice === "object" ? program.optional.find(o => o.sessionKey === choice.optional) : undefined
    const short = choice === "short"
    const rx = chosen ?? (short ? program.short : program.full)

    const { enrolmentId, restart } = program
    const page = `/train/programs/${enrolmentId}`
    const Title = grouped ? "h3" : "h2"
    const offerRestart = !blockedBy && restart && !hidden.includes(restartKey(enrolmentId))
    const drops = blockedBy ? [] : program.drops.filter(d => !hidden.includes(dropKey(enrolmentId, d)))

    return (
        <Card className="bg-[#0a0a0a] p-4 space-y-4">
            <Title>
                <Link
                    href={page}
                    className="flex items-center justify-between min-h-11 text-lg font-space-grotesk font-bold"
                >
                    {program.name}
                    <ChevronRight aria-hidden className="w-5 h-5 text-neutral-400" />
                </Link>
            </Title>
            <p className="text-xs font-inter text-neutral-400">Cycle {program.full.cycle}</p>
            {next && <p className="text-sm font-inter text-neutral-100">Next: {next}</p>}
            {next === null && (
                <p className="flex flex-wrap items-center gap-x-3 text-sm font-inter text-neutral-300">
                    No days picked
                    <Link
                        href={page + DAYS_HASH}
                        aria-label={`Pick days for ${program.name}`}
                        className="inline-flex items-center min-h-11 text-cyan-400 underline underline-offset-4"
                    >
                        Pick days
                    </Link>
                </p>
            )}

            {offerRestart && (
                <ConfirmPanel
                    question={restartSentence(restart.days)}
                    yes="Start over"
                    no="Carry on"
                    onYes={onRestart}
                    onNo={() => onHide(restartKey(enrolmentId))}
                    busy={busy}
                />
            )}
            {drops.map(d => (
                <ConfirmPanel
                    key={d.lift}
                    question={dropSentence(d)}
                    yes="Drop the weight"
                    no="Not now"
                    onYes={() => onDrop(d.lift)}
                    onNo={() => onHide(dropKey(enrolmentId, d))}
                    busy={busy}
                />
            ))}

            {program.timeOffNote && <p className="text-sm font-inter text-amber-300">{program.timeOffNote}</p>}
            <PrescriptionView rx={rx} brief heading={grouped ? "h4" : "h3"} />
            <p className="text-sm font-inter text-neutral-300">
                {lastDoneSentence(program.lastSessionOn, today)} {program.spacing}
            </p>

            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            <Button
                onClick={() => onStart(rx)}
                disabled={busy || blockedBy !== null}
                aria-label={`Start ${program.name}: ${rx.name}${short ? ", short version" : ""}`}
                aria-describedby={blockedBy ?? undefined}
                className="w-full h-14"
            >
                Start
            </Button>
            {choice === "full" ? (
                <Button variant="outline" onClick={() => setChoice("short")} className={WIDE}>Rough day</Button>
            ) : (
                <Button variant="outline" onClick={() => setChoice("full")} className={WIDE}>
                    {short ? "I feel fine, give me the full one" : queuedSessionLabel(opensWith)}
                </Button>
            )}

            {program.optional.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-inter text-neutral-400">or</span>
                    {program.optional.map(o => (
                        <Button
                            key={o.sessionKey}
                            variant={chosen === o ? "secondary" : "ghost"}
                            aria-pressed={chosen === o}
                            onClick={() => setChoice({ optional: o.sessionKey })}
                            className="px-3 normal-case"
                        >
                            {o.name}
                        </Button>
                    ))}
                </div>
            )}
        </Card>
    )
}
