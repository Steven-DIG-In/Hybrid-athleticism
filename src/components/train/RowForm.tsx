"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { guardUnload } from "@/components/workout/blank-session.state"
import type { RowInput } from "@/lib/actions/train-sessions.helpers"
import type { Prescription } from "@/lib/train/format"
import { focusSoon } from "./focus"
import {
    buildRowInput,
    chooseFinished,
    FINISHED_NO,
    finishedWords,
    firstWrongRowField,
    initialRowFields,
    isRun,
    metresAsked,
    paceSentence,
    rowKind,
    shownMinutes,
    type RowErrors,
    type RowFields,
} from "./row-log.state"

const LABEL = "block text-sm font-inter text-neutral-200"
const HINT = "text-xs font-inter text-neutral-400"

/** What was rowed or run. Used to finish a row and to correct one; everything typed stays through a failed save. */
export function RowForm({
    rx,
    saved,
    submit,
    busyLabel,
    busy,
    error,
    finishedLocked = false,
    onSubmit,
    children,
}: {
    rx: Prescription
    /** The saved row to correct, or null. */
    saved: RowInput | null
    submit: string
    busyLabel: string
    busy: boolean
    error: string | null
    /** The last session of a program, when it is a test or a race, is always finished: the question is hidden. */
    finishedLocked?: boolean
    onSubmit: (input: RowInput) => void
    children?: React.ReactNode
}) {
    const [initial] = useState<RowFields>(() => initialRowFields(rx, saved))
    const [typedFields, setFields] = useState(initial)
    const fields = finishedLocked ? { ...typedFields, finished: true } : typedFields
    const [tried, setTried] = useState(false)
    const [more, setMore] = useState(initial.hr !== "" || initial.effort !== "")
    const kind = rowKind(rx)
    const finished = finishedWords(rx)
    const built = buildRowInput(rx, fields)
    const errors: RowErrors = tried && "errors" in built ? built.errors : {}
    const minutes = shownMinutes(rx, fields)
    const run = isRun(rx)
    const paceLine = paceSentence(rx, fields)

    // A row is saved only at the end, so until then what he typed lives only in this tab.
    const typed = typedFields !== initial
    useEffect(() => {
        if (!typed) return
        return guardUnload(window)
    }, [typed])

    const field = (
        name: keyof RowErrors,
        label: string,
        opts: { value?: string; inputMode?: "text" | "decimal" | "numeric"; hint?: string | null } = {},
    ) => {
        const id = `row-${name}`
        const described = [errors[name] && `${id}-error`, opts.hint && `${id}-hint`].filter(Boolean).join(" ")
        return (
            <div className="space-y-1.5">
                <label htmlFor={id} className={LABEL}>{label}</label>
                <Input
                    id={id}
                    inputMode={opts.inputMode ?? "text"}
                    autoComplete="off"
                    value={opts.value ?? fields[name] ?? ""}
                    onChange={e => setFields(f => ({ ...f, [name]: e.target.value }))}
                    aria-invalid={errors[name] ? true : undefined}
                    aria-describedby={described || undefined}
                    className="text-base"
                />
                {opts.hint && <p id={`${id}-hint`} className={HINT}>{opts.hint}</p>}
                {errors[name] && <p id={`${id}-error`} className="text-sm font-inter text-red-400">{errors[name]}</p>}
            </div>
        )
    }

    return (
        <form
            noValidate
            onSubmit={e => {
                e.preventDefault()
                setTried(true)
                if (busy) return
                if ("input" in built) return onSubmit(built.input)
                if (built.errors.hr || built.errors.effort) setMore(true)
                focusSoon(`row-${firstWrongRowField(built.errors, kind)}`)
            }}
            className="space-y-5"
        >
            {(kind === "intervals" || kind === "timed" || kind === "piece") && !finishedLocked && (
                <fieldset className="space-y-2">
                    <legend className="text-sm font-inter text-neutral-100">{finished.question}</legend>
                    <div className="grid grid-cols-2 gap-2">
                        {([[true, finished.yes], [false, FINISHED_NO]] as const).map(([answer, text]) => (
                            <Button
                                key={String(answer)}
                                type="button"
                                aria-pressed={fields.finished === answer}
                                variant={fields.finished === answer ? "default" : "outline"}
                                onClick={() => setFields(f => chooseFinished(f, answer))}
                                className="min-h-14 h-auto px-2 py-2 normal-case whitespace-normal"
                            >
                                {text}
                            </Button>
                        ))}
                    </div>
                </fieldset>
            )}
            {kind === "timed" && run && field("meters", "Distance in metres (optional)", { inputMode: "numeric" })}
            {(kind === "intervals" || kind === "timed") && !run && (
                <>
                    {field("pace", `Average pace per 500 m${fields.finished ? "" : " (optional)"}`, {
                        hint: "Minutes and seconds, like 1:57.3.",
                    })}
                    {!fields.finished && field("meters", "Distance rowed in metres (optional)", { inputMode: "numeric" })}
                </>
            )}
            {kind === "distance" && (
                <>
                    {field("meters", "Distance in metres", { inputMode: "numeric" })}
                    {field("time", "Time", { hint: "Like 41:17, 1:02:30, or 41 for plain minutes." })}
                    <p role="status" className="text-sm font-inter text-neutral-200">
                        {paceLine}
                    </p>
                </>
            )}
            {kind === "piece" && (
                <>
                    {field("time", "Time", { hint: "Minutes, seconds and tenths, like 7:30.0." })}
                    {metresAsked(rx, fields.finished) &&
                        field("meters", `Distance ${run ? "run" : "rowed"} in metres${run || !fields.finished ? " (optional)" : ""}`, { inputMode: "numeric" })}
                    <p role="status" className="text-sm font-inter text-neutral-200">
                        {paceLine}
                    </p>
                </>
            )}
            {kind !== "distance" && kind !== "piece" && field("minutes", kind === "easy" ? "Minutes" : run ? "Total minutes" : "Total minutes, with rests", {
                value: minutes,
                inputMode: "decimal",
                hint: kind === "intervals" && fields.minutes === null && minutes !== ""
                    ? "Worked out from your pace and the planned rests. Change it if it is wrong."
                    : kind === "timed" && fields.minutes === null && minutes !== ""
                      ? run
                          ? "The planned total. Change it if it took longer."
                          : "The planned total, rests included. Change it if it took longer."
                      : null,
            })}
            {kind === "timed" && run && (
                <p role="status" className="text-sm font-inter text-neutral-200">{paceLine}</p>
            )}

            {more ? (
                <>
                    {field("hr", "Average heart rate (optional)", { inputMode: "numeric" })}
                    {field("effort", "Effort from 1 to 10 (optional)", { inputMode: "decimal" })}
                </>
            ) : (
                <Button type="button" variant="ghost" onClick={() => setMore(true)} className="w-full normal-case">
                    Add heart rate or effort
                </Button>
            )}

            {error && <p role="alert" className="text-sm font-inter text-red-400">{error}</p>}
            <div className="space-y-3">
                <Button type="submit" disabled={busy} className="w-full h-14">{busy ? busyLabel : submit}</Button>
                {children}
            </div>
        </form>
    )
}
