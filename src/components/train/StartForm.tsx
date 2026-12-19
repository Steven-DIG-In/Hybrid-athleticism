"use client"

import { useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { callAction, localDateString } from "@/components/workout/blank-session.state"
import { enrol, type ProgramStart } from "@/lib/actions/train-programs.actions"
import { closeMesocycle } from "@/lib/actions/block-retrospective.actions"
import { DaysPicker } from "./DaysPicker"
import { focusSoon } from "./focus"
import { needsRows } from "@/lib/train/runner"
import { PrescriptionView } from "./PrescriptionView"
import {
    bestHint,
    firstWrongFieldId,
    initialFields,
    liftField,
    liftLabel,
    MAX_ROWS,
    oldBlockSentence,
    previewFirstSession,
    readStartForm,
    replaceSentence,
    ROWER_EXPLANATION,
    rowField,
    targetField,
    TARGET_HINT,
    TARGET_LABEL,
    startOutcome,
    blockNotClosedSentence,
    closeRetryOutcome,
    MAY_HAVE_STARTED,
    type StartFields,
} from "./start-form.state"
import { changedDays } from "./train-days.state"
import { useMounted } from "./use-action"

const LABEL = "block text-sm font-inter text-neutral-200"
const HINT = "text-xs font-inter text-neutral-400"
const ERROR = "text-sm font-inter text-red-400"

export function StartForm({ start }: { start: ProgramStart }) {
    const { def, bests, replaces, oldBlock, firstProgram, loading } = start
    const router = useRouter()
    const [fields, setFields] = useState<StartFields>(() => initialFields(def, bests))
    // Closing a block cannot be undone here, so after his first program he has to choose it.
    const [closeBlock, setCloseBlock] = useState(firstProgram)
    const [days, setDays] = useState(start.days ?? [])
    const [tried, setTried] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [blockOpen, setBlockOpen] = useState(false)
    const [closing, setClosing] = useState(false)
    const [maybeStarted, setMaybeStarted] = useState(false)
    const inFlight = useRef(false)
    const mounted = useMounted()

    const read = useMemo(() => readStartForm(def, fields), [def, fields])
    const preview = useMemo(
        () => (read.valid && read.inputs ? previewFirstSession(def, read.inputs, loading) : null),
        [def, read, loading]
    )
    const shown = tried ? read.errors : {}
    const describedBy = (field: string, hint?: string) =>
        [shown[field] ? `${field}-error` : null, hint].filter(Boolean).join(" ") || undefined

    const setLift = (key: string, value: string) =>
        setFields(f => ({ ...f, lifts: { ...f.lifts, [key]: value } }))
    const setRow = (i: number, part: "meters" | "time", value: string) =>
        setFields(f => ({ ...f, rows: f.rows.map((r, j) => (j === i ? { ...r, [part]: value } : r)) }))

    const submit = async () => {
        if (inFlight.current) return
        setTried(true)
        if (!read.valid || !read.inputs) {
            const wrong = firstWrongFieldId(def, fields, read)
            if (wrong) focusSoon(wrong)
            return
        }
        inFlight.current = true
        setSaving(true)
        setError(null)
        const result = await callAction(() =>
            enrol({
                programKey: def.key,
                inputs: read.inputs!,
                startedOn: localDateString(),
                replaceEnrolmentId: replaces?.enrolmentId ?? null,
                closeBlockId: oldBlock && closeBlock ? oldBlock.id : null,
                days: changedDays(days, start.days),
            })
        )
        const outcome = startOutcome(result, mounted.current)
        if (outcome.kind === "ignore") return
        if (outcome.kind === "error") {
            // Everything typed stays; he can fix it or try again.
            inFlight.current = false
            setSaving(false)
            setError(outcome.message)
            setMaybeStarted(outcome.maybeStarted)
            return
        }
        if (outcome.kind === "block") {
            // The program is saved. Keep the button locked and let him go on.
            setSaving(false)
            setBlockOpen(true)
            return
        }
        router.push("/dashboard")
    }

    const retryClose = async () => {
        if (!oldBlock || closing) return
        setClosing(true)
        // Only the close: the program is already saved, so enrol is never called again.
        const result = await callAction(() => closeMesocycle(oldBlock.id))
        const outcome = closeRetryOutcome(result, mounted.current)
        if (outcome.kind === "ignore") return
        if (outcome.kind === "done") {
            router.push("/dashboard")
            return
        }
        setClosing(false)
    }

    if (blockOpen && oldBlock) {
        return (
            <div role="alert" className="space-y-4">
                <p className="text-sm font-inter text-red-400">{blockNotClosedSentence(def.name, oldBlock.name)}</p>
                <Button onClick={() => void retryClose()} disabled={closing} variant="outline" className="w-full h-14">
                    {closing ? "Trying..." : "Try again"}
                </Button>
                <Button onClick={() => router.push("/dashboard")} className="w-full h-14">Go to dashboard</Button>
            </div>
        )
    }

    return (
        <form onSubmit={e => { e.preventDefault(); void submit() }} noValidate className="space-y-6">
            {replaces && <p className="text-sm font-inter text-amber-300">{replaceSentence(replaces)}</p>}

            {Object.entries(def.lifts).map(([key, lift]) => {
                const id = `lift-${key}`
                const field = liftField(key)
                return (
                    <div key={key} className="space-y-1.5">
                        <label htmlFor={id} className={LABEL}>{liftLabel(lift.name)}</label>
                        <Input
                            id={id}
                            inputMode="decimal"
                            value={fields.lifts[key] ?? ""}
                            onChange={e => setLift(key, e.target.value)}
                            aria-invalid={shown[field] ? true : undefined}
                            aria-describedby={describedBy(field, `${id}-hint`)}
                            className="text-base"
                        />
                        <p id={`${id}-hint`} className={HINT}>{bestHint(bests[key])}</p>
                        {shown[field] && <p id={`${field}-error`} className={ERROR}>{shown[field]}</p>}
                    </div>
                )
            })}

            {needsRows(def) && (
                <div className="space-y-4">
                    <p className="text-sm font-inter text-neutral-300">{ROWER_EXPLANATION}</p>
                    {fields.rows.map((row, i) => (
                        <fieldset key={i} className="space-y-3">
                            <legend className="text-xs font-mono uppercase tracking-wider text-neutral-400">Row {i + 1}</legend>
                            {(["meters", "time"] as const).map(part => {
                                const field = rowField(i, part)
                                const id = `row-${i}-${part}`
                                return (
                                    <div key={part} className="space-y-1.5">
                                        <label htmlFor={id} className={LABEL}>
                                            {part === "meters" ? `Row ${i + 1} distance (m)` : `Row ${i + 1} time (m:ss.t or h:mm:ss)`}
                                        </label>
                                        <Input
                                            id={id}
                                            inputMode={part === "meters" ? "numeric" : "text"}
                                            value={row[part]}
                                            onChange={e => setRow(i, part, e.target.value)}
                                            aria-invalid={shown[field] ? true : undefined}
                                            aria-describedby={describedBy(field)}
                                            className="text-base"
                                        />
                                        {shown[field] && <p id={`${field}-error`} className={ERROR}>{shown[field]}</p>}
                                    </div>
                                )
                            })}
                        </fieldset>
                    ))}
                    {fields.rows.length < MAX_ROWS && (
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setFields(f => ({ ...f, rows: [...f.rows, { meters: "", time: "" }] }))}
                            className="w-full"
                        >
                            Add another row
                        </Button>
                    )}
                </div>
            )}

            {fields.targetFiveK !== undefined && (
                <div className="space-y-1.5">
                    <label htmlFor={targetField} className={LABEL}>{TARGET_LABEL}</label>
                    <Input
                        id={targetField}
                        inputMode="text"
                        value={fields.targetFiveK}
                        onChange={e => setFields(f => ({ ...f, targetFiveK: e.target.value }))}
                        aria-invalid={shown[targetField] ? true : undefined}
                        aria-describedby={describedBy(targetField, `${targetField}-hint`)}
                        className="text-base"
                    />
                    <p id={`${targetField}-hint`} className={HINT}>{TARGET_HINT}</p>
                    {shown[targetField] && <p id={`${targetField}-error`} className={ERROR}>{shown[targetField]}</p>}
                </div>
            )}

            {oldBlock && (
                <label className="flex items-start gap-3 min-h-11 text-sm font-inter text-neutral-200">
                    <input
                        type="checkbox"
                        checked={closeBlock}
                        onChange={e => setCloseBlock(e.target.checked)}
                        className="mt-0.5 h-6 w-6 shrink-0 accent-cyan-400"
                    />
                    <span>{oldBlockSentence(oldBlock)}</span>
                </label>
            )}

            {preview && (
                <section aria-label="First session" className="space-y-3 border border-[#222222] bg-[#0a0a0a] p-4">
                    <h2 className="text-xs font-mono uppercase tracking-wider text-neutral-400">Your first session</h2>
                    <PrescriptionView rx={preview} />
                </section>
            )}

            {start.days && <DaysPicker def={def} days={days} onChange={setDays} />}

            {tried && read.formError && <p role="alert" className={ERROR}>{read.formError}</p>}
            {error && (
                <div role="alert" className="space-y-2">
                    <p className={ERROR}>{error}</p>
                    {maybeStarted && (
                        <>
                            <p className="text-sm font-inter text-neutral-200">{MAY_HAVE_STARTED}</p>
                            <Link
                                href="/dashboard"
                                className="inline-flex items-center min-h-11 text-sm font-inter text-cyan-400 underline underline-offset-4"
                            >
                                Go to dashboard
                            </Link>
                        </>
                    )}
                </div>
            )}
            <Button type="submit" disabled={saving} className="w-full h-14">
                {saving ? "Starting..." : `Start ${def.name}`}
            </Button>
        </form>
    )
}
