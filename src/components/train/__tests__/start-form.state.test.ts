import { describe, it, expect } from 'vitest'
import { getProgram } from '@/lib/train/catalogue'
import { validateInputs } from '@/lib/actions/train-programs.helpers'
import {
    buildInputs,
    firstWrongFieldId,
    readStartForm,
    previewFirstSession,
    initialFields,
    bestHint,
    oldBlockSentence,
    replaceSentence,
    liftLabel,
    parseDecimal,
    parseTime,
    parseMeters,
    liftField,
    rowField,
    startOutcome,
    blockNotClosedSentence,
    closeRetryOutcome,
    MAY_HAVE_STARTED,
    targetField,
    TARGET_LABEL,
    TARGET_HINT,
    type StartFields,
} from '../start-form.state'

const madcow = () => getProgram('madcow-5x5')!
const pete = () => getProgram('pete-plan', 1)!
const LOADING = { step: 2.5, min: 20 }

const liftFields = (over: Record<string, string> = {}): StartFields => ({
    lifts: { squat: '85', bench: '60', row: '60', press: '40', deadlift: '100', ...over },
    rows: [],
})

describe('parsing', () => {
    it('reads a comma as a decimal point', () => {
        expect(parseDecimal('62,5')).toBe(62.5)
        expect(parseDecimal(' 80 ')).toBe(80)
    })
    it('refuses blanks, words and negatives', () => {
        for (const bad of ['', '  ', 'abc', '-5', '1.2.3', '8 0']) expect(parseDecimal(bad)).toBeNull()
    })
    it('reads m:ss.t and h:mm:ss times as seconds', () => {
        expect(parseTime('41:16.9')).toBe(2476.9)
        expect(parseTime('41:16,9')).toBe(2476.9)
        expect(parseTime('1:05:30')).toBe(3930)
        expect(parseTime('9:59')).toBe(599)
    })
    it('refuses times that are not times', () => {
        for (const bad of ['', '41', '41:77', '1:75:00', 'x:10', '41:16.']) expect(parseTime(bad)).toBeNull()
    })
    it('reads metres, with or without a thousands comma', () => {
        expect(parseMeters('10000')).toBe(10000)
        expect(parseMeters('10,000')).toBe(10000)
        expect(parseMeters('10.5')).toBeNull()
        expect(parseMeters('')).toBeNull()
    })
})

describe('buildInputs', () => {
    it('turns 62,5 into 62.5', () => {
        const out = buildInputs(liftFields({ bench: '62,5' }))
        expect('inputs' in out && out.inputs.bests.bench).toBe(62.5)
    })

    it('gives a blank lift an error on that field and nowhere else', () => {
        const out = buildInputs(liftFields({ squat: '' }))
        expect('errors' in out).toBe(true)
        if ('errors' in out) expect(Object.keys(out.errors)).toEqual([liftField('squat')])
    })

    it('gives one error per bad field', () => {
        const out = buildInputs(liftFields({ squat: 'x', press: '' }))
        if (!('errors' in out)) throw new Error('expected errors')
        expect(Object.keys(out.errors).sort()).toEqual([liftField('press'), liftField('squat')])
    })

    it('reads a row of 10000 m and 41:16.9', () => {
        const out = buildInputs({ lifts: {}, rows: [{ meters: '10000', time: '41:16.9' }] })
        expect(out).toEqual({ inputs: { bests: {}, rowed: [{ meters: 10000, seconds: 2476.9 }] } })
    })

    it('errors on the field of a bad row, and ignores extra rows left blank', () => {
        const out = buildInputs({
            lifts: {},
            rows: [
                { meters: '5000', time: 'fast' },
                { meters: '', time: '' },
            ],
        })
        if (!('errors' in out)) throw new Error('expected errors')
        expect(Object.keys(out.errors)).toEqual([rowField(0, 'time')])
        const ok = buildInputs({
            lifts: {},
            rows: [
                { meters: '5000', time: '20:00' },
                { meters: '', time: '' },
            ],
        })
        expect(ok).toEqual({ inputs: { bests: {}, rowed: [{ meters: 5000, seconds: 1200 }] } })
    })

    it('errors on a blank first row', () => {
        const out = buildInputs({ lifts: {}, rows: [{ meters: '', time: '' }] })
        if (!('errors' in out)) throw new Error('expected errors')
        expect(Object.keys(out.errors).sort()).toEqual([rowField(0, 'meters'), rowField(0, 'time')])
    })
})

describe('readStartForm', () => {
    it('takes its limits from validateInputs, as a form-level sentence', () => {
        const read = readStartForm(madcow(), liftFields({ squat: '5' }))
        expect(read.inputs).not.toBeNull()
        expect(read.formError).toBe(validateInputs(madcow(), read.inputs!))
        expect(read.formError).toMatch(/Back Squat/)
    })

    it('is clean when everything is in range', () => {
        const read = readStartForm(madcow(), liftFields())
        expect(read).toMatchObject({ errors: {}, formError: null })
        expect(read.inputs?.bests.squat).toBe(85)
    })

    it('holds no inputs while a field cannot be read', () => {
        const read = readStartForm(madcow(), liftFields({ squat: '' }))
        expect(read.inputs).toBeNull()
        expect(read.formError).toBeNull()
        expect(Object.keys(read.errors)).toEqual([liftField('squat')])
    })

    it('checks the rower rule of one row of 5 km or more', () => {
        const read = readStartForm(pete(), { lifts: {}, rows: [{ meters: '2000', time: '8:00' }] })
        expect(read.formError).toBe('Add at least one row of 5 km or longer.')
    })
})

describe('firstWrongFieldId', () => {
    const first = (def: ReturnType<typeof madcow>, fields: StartFields) => firstWrongFieldId(def, fields, readStartForm(def, fields))
    const rows = (...r: [string, string][]): StartFields => ({ lifts: {}, rows: r.map(([meters, time]) => ({ meters, time })) })

    it('is the first field that cannot be read', () => {
        expect(first(madcow(), liftFields({ row: 'x', bench: '' }))).toBe('lift-bench')
        expect(first(pete(), rows(['10000', '40:00'], ['2000', 'x']))).toBe('row-1-time')
        expect(first(pete(), rows(['', '']))).toBe('row-0-meters')
    })
    it('is the first field out of range', () => {
        expect(first(madcow(), liftFields({ press: '5', deadlift: '900' }))).toBe('lift-press')
        expect(first(pete(), rows(['10000', '40:00'], ['200', '0:50']))).toBe('row-1-meters')
        expect(first(pete(), rows(['10000', '40:00'], ['2000', '1:00']))).toBe('row-1-time')
    })
    it('counts a blank extra row without stopping at it', () => {
        expect(first(pete(), rows(['10000', '40:00'], ['', ''], ['2000', '1:00']))).toBe('row-2-time')
    })
    it('goes to the first distance when no row is long enough', () => {
        expect(first(pete(), rows(['2000', '8:00'], ['1000', '4:00']))).toBe('row-0-meters')
    })
    it('is null when nothing is wrong', () => {
        expect(first(madcow(), liftFields())).toBeNull()
    })
})

describe('previewFirstSession', () => {
    it('shows a top set of 77.5 for a best squat of 85', () => {
        const read = readStartForm(madcow(), liftFields())
        const rx = previewFirstSession(madcow(), read.inputs!, LOADING)
        const squat = rx.items.find((i) => i.kind === 'lift' && i.lift === 'squat')
        if (!squat || squat.kind !== 'lift') throw new Error('no squat')
        expect(squat.sets.find((s) => s.progresses)?.weight).toBe(77.5)
    })

    it('previews the first rower session with the target from the rows', () => {
        const read = readStartForm(pete(), { lifts: {}, rows: [{ meters: '10000', time: '41:16.9' }] })
        const rx = previewFirstSession(pete(), read.inputs!, LOADING)
        const item = rx.items[0]
        expect(item.kind === 'intervals' && item.targetPace).toBe(123.8)
    })
})

describe('prefill and hints', () => {
    const bests = {
        squat: { weight: 80, older: null },
        bench: { weight: null, older: { weight: 82.5, date: '2026-10-12' } },
        row: { weight: null, older: null },
        press: { weight: null, older: null },
        deadlift: { weight: 100, older: null },
    }

    it('fills in only recent bests, never an older one', () => {
        const f = initialFields(madcow(), bests)
        expect(f.lifts).toEqual({ squat: '80', bench: '', row: '', press: '', deadlift: '100' })
        expect(f.rows).toEqual([])
    })

    it('starts a rower with one empty row', () => {
        expect(initialFields(pete(), {}).rows).toEqual([{ meters: '', time: '' }])
    })

    it('starts a program that needs no rows with none', () => {
        expect(initialFields(getProgram('concept2-2k-12-week')!, {}).rows).toEqual([])
    })

    it('hints with the older best and its date', () => {
        expect(bestHint(bests.bench)).toBe(
            'Estimated best for 5 reps: 82.5 kg, from 12 Oct. That is over 28 days ago, so check it still holds.'
        )
    })

    it('says when nothing is logged', () => {
        expect(bestHint(bests.row)).toBe('No sets of 1 to 10 reps logged in the last year. Enter your best guess.')
    })

    it('tells where a filled-in number came from', () => {
        expect(bestHint(bests.squat)).toMatch(/last 28 days/)
        expect(bestHint(undefined)).toBe('No sets of 1 to 10 reps logged in the last year. Enter your best guess.')
    })

    it('labels a lift as the brief words it', () => {
        expect(liftLabel('Back Squat')).toBe('Back Squat: most you can lift for 5 reps (kg)')
    })
})

describe('sentences', () => {
    it('words the old block, in the singular and the plural, and without the last sentence for none', () => {
        expect(oldBlockSentence({ id: 'x', name: 'HYPERTROPHY Block 7', unlogged: 36 })).toBe(
            'Close "HYPERTROPHY Block 7". Your history stays. Its 36 unlogged sessions will be marked as missed.'
        )
        expect(oldBlockSentence({ id: 'x', name: 'B', unlogged: 1 })).toBe(
            'Close "B". Your history stays. Its 1 unlogged session will be marked as missed.'
        )
        expect(oldBlockSentence({ id: 'x', name: 'B', unlogged: 0 })).toBe('Close "B". Your history stays.')
    })

    it('says which program is replaced', () => {
        expect(replaceSentence({ enrolmentId: 'e', name: 'Madcow 5x5' })).toBe(
            'This stops Madcow 5x5. Its history stays.'
        )
    })
})

describe('startOutcome', () => {
    const saved = { success: true as const, data: { enrolmentId: 'e', blockError: null } }

    it('does nothing at all once he has left the screen', () => {
        expect(startOutcome(saved, false)).toEqual({ kind: 'ignore' })
        expect(startOutcome({ success: false, error: 'No connection' }, false)).toEqual({ kind: 'ignore' })
        expect(startOutcome({ success: true, data: { enrolmentId: 'e', blockError: 'x' } }, false)).toEqual({ kind: 'ignore' })
    })

    it('goes to Train on success', () => {
        expect(startOutcome(saved, true)).toEqual({ kind: 'done' })
    })

    it('reports a block that did not close, whatever the action said', () => {
        const out = startOutcome({ success: true, data: { enrolmentId: 'e', blockError: 'Block not found' } }, true)
        expect(out).toEqual({ kind: 'block' })
    })

    it('names the program and the block that could not be closed', () => {
        expect(blockNotClosedSentence('Madcow 5x5', 'HYPERTROPHY Block 7')).toBe(
            'Madcow 5x5 is started, but "HYPERTROPHY Block 7" could not be closed.'
        )
    })

    it('warns that a dropped connection may still have started it', () => {
        const out = startOutcome({ success: false, error: 'No connection' }, true)
        expect(out).toEqual({
            kind: 'error',
            message: 'Could not reach the server. Check your connection and try again.',
            maybeStarted: true,
        })
        expect(MAY_HAVE_STARTED).toBe('It may have started all the same. Check the dashboard before trying again.')
    })

    it('shows a server error as it is, without the warning', () => {
        expect(startOutcome({ success: false, error: 'That program is not active.' }, true)).toEqual({
            kind: 'error',
            message: 'That program is not active.',
            maybeStarted: false,
        })
    })
})

describe('closeRetryOutcome', () => {
    const closed = { success: true as const, data: { retrospectiveMesocycleId: 'm' } }

    it('goes to Train when the block closes', () => {
        expect(closeRetryOutcome(closed, true)).toEqual({ kind: 'done' })
    })

    it('counts "Block already closed" as success, a reply that was lost', () => {
        expect(closeRetryOutcome({ success: false, error: 'Block already closed' }, true)).toEqual({ kind: 'done' })
    })

    it('stays on the same sentence after any other failure', () => {
        expect(closeRetryOutcome({ success: false, error: 'No connection' }, true)).toEqual({ kind: 'failed' })
        expect(closeRetryOutcome({ success: false, error: 'Block not found' }, true)).toEqual({ kind: 'failed' })
    })

    it('does nothing once he has left the screen', () => {
        expect(closeRetryOutcome(closed, false)).toEqual({ kind: 'ignore' })
        expect(closeRetryOutcome({ success: false, error: 'x' }, false)).toEqual({ kind: 'ignore' })
    })
})

describe('the target 5K field', () => {
    const run = { ...getProgram('nhs-couch-to-5k')!, askTargetFiveK: true as const }
    it('is only in the fields of a program that asks', () => {
        expect(initialFields(run, {})).toEqual({ lifts: {}, rows: [], targetFiveK: '' })
        expect('targetFiveK' in initialFields(getProgram('nhs-couch-to-5k')!, {})).toBe(false)
        expect('targetFiveK' in initialFields(getProgram('madcow-5x5')!, {})).toBe(false)
    })
    it('names its field', () => {
        expect(targetField).toBe('target-5k')
        expect(TARGET_LABEL).toBe('Target 5K time (optional)')
        expect(TARGET_HINT).toBe('Like 28:00. It shows your 5K race pace on the 400 m repeats.')
    })
    it('parses 28:00 as 1680 seconds', () => {
        const out = buildInputs({ lifts: {}, rows: [], targetFiveK: '28:00' })
        expect(out).toEqual({ inputs: { bests: {}, rowed: [], targetFiveK: 1680 } })
    })
    it('blank is no target', () => {
        const out = buildInputs({ lifts: {}, rows: [], targetFiveK: '  ' })
        expect(out).toEqual({ inputs: { bests: {}, rowed: [] } })
    })
    it('words are an error on its field', () => {
        const out = buildInputs({ lifts: {}, rows: [], targetFiveK: 'fast' })
        expect(out).toEqual({ errors: { 'target-5k': 'Enter the time as m:ss, like 28:00.' } })
    })
    it('a time out of range is refused and points at the field', () => {
        const fields = { lifts: {}, rows: [], targetFiveK: '10:00' }
        const read = readStartForm(run, fields)
        expect(read.valid).toBe(false)
        expect(read.formError).toBe('Enter a 5K time between 12:00 and 60:00, like 28:00.')
        expect(firstWrongFieldId(run, fields, read)).toBe('target-5k')
    })
    it('a good time is valid', () => {
        expect(readStartForm(run, { lifts: {}, rows: [], targetFiveK: '28:00' }).valid).toBe(true)
    })
})
