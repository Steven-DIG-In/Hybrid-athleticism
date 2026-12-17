"use client"

import { useState } from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import type { TrainHomeProgram } from "@/lib/actions/train-sessions.helpers"
import type { Prescription } from "@/lib/train/format"
import { needsHim } from "./dashboard.state"
import { OptionalSessions } from "./OptionalSessions"
import { PrescriptionView } from "./PrescriptionView"
import { StillWaiting } from "./StillWaiting"
import { startLabels } from "./train-home.state"

/** One session planned for today, to start from here. What else the program asks of him is on the Train page. */
export function TodayCard({ program, extra, blockedBy, busy, starting, waiting, error, onStart }: {
    program: TrainHomeProgram
    /** Key of the optional session today is for, on a day the program's queue does not need. */
    extra: string | null
    /** Id of the text that says why nothing can be started, when a session is open. */
    blockedBy: string | null
    busy: boolean
    /** He tapped Start on this one. */
    starting: boolean
    /** And the answer is still to come. */
    waiting: boolean
    error: string | null
    onStart: (rx: Prescription) => void
}) {
    const [optional, setOptional] = useState(extra)
    const rx = program.optional.find(o => o.sessionKey === optional) ?? program.full
    const label = startLabels(`${program.name}: ${rx.name}`, starting)
    const says = needsHim(program, blockedBy !== null)

    return (
        <Card className="bg-[#0a0a0a] p-4 space-y-4">
            <h3>
                <Link
                    href={`/train/programs/${program.enrolmentId}`}
                    className="flex items-center justify-between min-h-11 text-lg font-space-grotesk font-bold"
                >
                    {program.name}
                    <ChevronRight aria-hidden className="w-5 h-5 shrink-0 text-neutral-400" />
                </Link>
            </h3>
            {says && (
                <p className="flex flex-wrap items-center gap-x-3 text-sm font-inter text-amber-300">
                    {says}
                    <Link
                        href="/train"
                        aria-label={`See ${program.name} in Train`}
                        className="inline-flex items-center min-h-11 text-cyan-400 underline underline-offset-4"
                    >
                        See it in Train
                    </Link>
                </p>
            )}
            <PrescriptionView rx={rx} brief heading="h4" />
            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            <Button
                onClick={() => onStart(rx)}
                disabled={busy || blockedBy !== null}
                aria-label={label.spoken}
                aria-describedby={blockedBy ?? undefined}
                className="w-full h-14"
            >
                {label.text}
            </Button>
            {waiting && <StillWaiting />}
            {extra !== null && (
                <OptionalSessions options={program.optional} chosen={rx.sessionKey} onChoose={setOptional} />
            )}
        </Card>
    )
}
