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
import { dropKey, dropSentence, lastDoneSentence, restartKey, restartSentence } from "./train-home.state"

const WIDE = "w-full h-auto min-h-12 px-3 py-3 whitespace-normal normal-case"

/** One active program: its offers, its next session, and the short or optional ones in its place when chosen. */
export function HomeCard({
    program,
    today,
    blockedBy,
    hidden,
    busy,
    error,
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
    onStart: (rx: Prescription) => void
    onRestart: () => void
    onDrop: (lift: string) => void
    onHide: (key: string) => void
}) {
    const [choice, setChoice] = useState<"full" | "short" | { optional: string }>("full")
    const chosen = typeof choice === "object" ? program.optional.find(o => o.sessionKey === choice.optional) : undefined
    const short = choice === "short"
    const rx = chosen ?? (short ? program.short : program.full)

    const { enrolmentId, restart } = program
    const offerRestart = !blockedBy && restart && !hidden.includes(restartKey(enrolmentId))
    const drops = blockedBy ? [] : program.drops.filter(d => !hidden.includes(dropKey(enrolmentId, d)))

    return (
        <Card className="bg-[#0a0a0a] p-4 space-y-4">
            <h2>
                <Link
                    href={`/train/programs/${enrolmentId}`}
                    className="flex items-center justify-between min-h-11 text-lg font-space-grotesk font-bold"
                >
                    {program.name}
                    <ChevronRight aria-hidden className="w-5 h-5 text-neutral-400" />
                </Link>
            </h2>
            <p className="text-xs font-inter text-neutral-400">Cycle {program.full.cycle}</p>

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
            <PrescriptionView rx={rx} brief />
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
                    {short ? "I feel fine, give me the full one" : "Show the planned session"}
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
