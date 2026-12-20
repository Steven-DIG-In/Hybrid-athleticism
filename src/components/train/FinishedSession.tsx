"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { localDateString } from "@/components/workout/blank-session.state"
import { SESSION_PART } from "@/lib/actions/train-feelings.helpers"
import { isLifting, type TrainSessionView } from "@/lib/actions/train-sessions.helpers"
import { LiftingCorrection } from "./LiftingCorrection"
import { CountsMark, LiftSections } from "./LiftSections"
import { RowCorrection } from "./RowCorrection"
import { isRun, rowLogLines } from "./row-log.state"
import { SessionResult } from "./SessionResult"
import { SESSION_QUESTION, type Feel } from "./FeelingPicker"
import { SECTION_HEADING } from "./styles"
import { dayLabel } from "./train-home.state"
import { setLabel, setsFromSession } from "./train-session.state"

/** A finished session: its log, what it changed, and a way to correct it while the program still allows that. */
export function FinishedSession({ view, onCorrected, feel }: {
    view: TrainSessionView
    onCorrected: (reasons: string[]) => void
    feel: Feel
}) {
    const { rx, workout, cardio, reasons, correctable } = view
    const [correcting, setCorrecting] = useState(false)
    const [today] = useState(() => localDateString())
    const lifting = isLifting(rx)

    if (correcting) {
        const Correction = lifting ? LiftingCorrection : RowCorrection
        return <Correction view={view} onCorrected={onCorrected} onCancel={() => setCorrecting(false)} />
    }
    return (
        <div className="space-y-6">
            <p className="text-sm font-inter text-neutral-300">
                Done on {dayLabel(workout.completed_date ?? workout.scheduled_date, today)}.
            </p>
            <SessionResult reasons={reasons} />
            {lifting ? (
                <LiftSections
                    rx={rx}
                    sets={setsFromSession(rx, workout.exercise_sets, { correcting: true })}
                    after={({ lift, exerciseName }) => feel(lift, `How did ${exerciseName} feel?`)}
                >
                    {set => (
                        <div>
                            <CountsMark set={set} />
                            <p className="flex gap-3 text-sm font-inter text-neutral-200">
                                <span className="w-4 text-xs font-mono leading-5 text-neutral-400">{set.setNumber}</span>
                                {setLabel(set)}
                                {set.isPr && <span className="font-semibold text-amber-300">Personal best</span>}
                            </p>
                        </div>
                    )}
                </LiftSections>
            ) : (
                <ul className="space-y-1 border border-[#222222] bg-[#0a0a0a] p-4">
                    {(cardio ? rowLogLines(rx, cardio) : [`What you ${isRun(rx) ? "ran" : "rowed"} was not saved with this session.`]).map(line => (
                        <li key={line} className="text-sm font-inter text-neutral-200">{line}</li>
                    ))}
                </ul>
            )}
            {view.garmin && view.garmin.length > 0 && (
                <div className="space-y-2">
                    <h2 className={SECTION_HEADING}>From Garmin</h2>
                    <ul className="space-y-1 border border-[#222222] bg-[#0a0a0a] p-4">
                        {view.garmin.map(line => (
                            <li key={line} className="text-sm font-inter text-neutral-200">{line}</li>
                        ))}
                    </ul>
                </div>
            )}
            {feel(SESSION_PART, SESSION_QUESTION)}
            {correctable && (
                <Button variant="outline" onClick={() => setCorrecting(true)} className="w-full h-14">Correct</Button>
            )}
        </div>
    )
}
