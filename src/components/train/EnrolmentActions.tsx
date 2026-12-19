"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { localDateString } from "@/components/workout/blank-session.state"
import { repeatTrainWeek, restartEnrolment, setEnrolmentStatus } from "@/lib/actions/train-programs.actions"
import type { ProgramDefinition } from "@/lib/train/format"
import { ConfirmPanel } from "./ConfirmPanel"
import { focusSoon } from "./focus"
import { isLive, repeatQuestion, restartQuestion, stopQuestion } from "./train-home.state"
import { useAction } from "./use-action"

/** Pause or resume, start over, stop. A program that has ended leads back to the catalogue instead. */
export function EnrolmentActions({
    enrolmentId,
    def,
    status,
    repeat = null,
    onChanged,
}: {
    enrolmentId: string
    def: ProgramDefinition
    status: string
    /** The week he can go back to, if the program allows it. */
    repeat?: { week: number } | null
    /** Reads the page again. */
    onChanged: () => Promise<void>
}) {
    const router = useRouter()
    const [asking, setAsking] = useState<"restart" | "stop" | "repeat" | null>(null)
    const { run, busy, error, setError } = useAction()

    const ask = (what: "restart" | "stop" | "repeat" | null) => {
        setError(null)
        setAsking(what)
    }
    const changeStatus = (next: "active" | "paused" | "stopped") =>
        void run(() => setEnrolmentStatus(enrolmentId, next), {
            done: async () => {
                await onChanged()
                setAsking(null)
            },
            failed: onChanged,
        })
    const restart = () =>
        void run(() => restartEnrolment(enrolmentId, localDateString()), {
            done: () => router.push("/train"),
            failed: onChanged,
            leaves: true,
        })

    if (!isLive(status)) {
        return (
            <Link href="/train/catalogue" className={cn(buttonVariants({ variant: "outline" }), "w-full h-14")}>
                Open the catalogue
            </Link>
        )
    }
    if (asking === "repeat" && repeat) {
        return (
            <ConfirmPanel
                key="repeat"
                question={repeatQuestion(repeat.week)}
                yes={`Repeat week ${repeat.week}`}
                no="Keep going"
                onYes={() =>
                    void run(() => repeatTrainWeek(enrolmentId), {
                        done: async () => {
                            await onChanged()
                            setAsking(null)
                        },
                        failed: onChanged,
                    })
                }
                onNo={() => {
                    ask(null)
                    focusSoon("train-repeat")
                }}
                busy={busy}
                error={error}
                takeFocus
            />
        )
    }
    if (asking === "restart" || asking === "stop") {
        const restarting = asking === "restart"
        return (
            <ConfirmPanel
                key={asking}
                question={restarting ? restartQuestion(def) : stopQuestion(def.name)}
                yes={restarting ? "Start over" : "Stop"}
                no="Keep going"
                onYes={restarting ? restart : () => changeStatus("stopped")}
                onNo={() => {
                    ask(null)
                    focusSoon(`train-${asking}`)
                }}
                busy={busy}
                error={error}
                takeFocus
            />
        )
    }
    return (
        <div className="space-y-3">
            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            <Button
                variant="outline"
                onClick={() => changeStatus(status === "active" ? "paused" : "active")}
                disabled={busy}
                className="w-full"
            >
                {status === "active" ? "Pause" : "Resume"}
            </Button>
            {repeat && (
                <Button id="train-repeat" variant="outline" onClick={() => ask("repeat")} disabled={busy} className="w-full">
                    {`Repeat week ${repeat.week}`}
                </Button>
            )}
            <Button id="train-restart" variant="outline" onClick={() => ask("restart")} disabled={busy} className="w-full">Start over</Button>
            <Button id="train-stop" variant="destructive" onClick={() => ask("stop")} disabled={busy} className="w-full">Stop</Button>
        </div>
    )
}
