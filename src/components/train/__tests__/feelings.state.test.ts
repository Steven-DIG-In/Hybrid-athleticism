import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Feeling } from '@/lib/actions/train-feelings.helpers'
import type { ActionResult } from '@/lib/types/training.types'
import { createFeelingSaver, keepFeelings, keptFeelings, NOTE_PAUSE_MS, sendFeeling, type FeelingEntry } from '../feelings.state'

const feel = (face: Feeling['face'], note = ''): Feeling => ({ face, note })
const good: ActionResult<null> = { success: true, data: null }
const bad: ActionResult<null> = { success: false, error: 'No connection' }

/** A saver whose answers are given by hand, in the order of the saves. */
function setup() {
    const sent: [string, Feeling][] = []
    const answers: ((r: ActionResult<null>) => void)[] = []
    const shown: Record<string, FeelingEntry> = {}
    const saver = createFeelingSaver(
        (part, feeling) => { sent.push([part, feeling]); return new Promise(resolve => answers.push(resolve)) },
        (part, entry) => { shown[part] = entry },
    )
    const answer = async (i: number, result: ActionResult<null>) => { answers[i](result); await vi.advanceTimersByTimeAsync(0) }
    return { sent, shown, answer, ...saver }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('createFeelingSaver', () => {
    it('shows a face at once and says when it is saved', async () => {
        const t = setup()
        t.change('squat', feel(4))
        expect(t.shown.squat).toEqual({ feeling: feel(4), status: 'saving', error: null })
        await t.answer(0, good)
        expect(t.shown.squat).toEqual({ feeling: feel(4), status: 'saved', error: null })
    })

    it('sends the newest face after the one on its way, and skips those between', async () => {
        const t = setup()
        t.change('squat', feel(1))
        t.change('squat', feel(2))
        t.change('squat', feel(3))
        expect(t.sent).toEqual([['squat', feel(1)]])
        await t.answer(0, bad)
        expect(t.shown.squat.status).toBe('saving')
        expect(t.sent).toEqual([['squat', feel(1)], ['squat', feel(3)]])
        await t.answer(1, good)
        expect(t.shown.squat).toEqual({ feeling: feel(3), status: 'saved', error: null })
    })

    it('waits for a pause in a note, and a face tapped meanwhile takes the note along', () => {
        const t = setup()
        t.change('squat', feel(null, 'he'), NOTE_PAUSE_MS)
        vi.advanceTimersByTime(NOTE_PAUSE_MS - 1)
        t.change('squat', feel(null, 'heavy'), NOTE_PAUSE_MS)
        vi.advanceTimersByTime(NOTE_PAUSE_MS - 1)
        expect(t.sent).toEqual([])
        t.change('squat', feel(2, 'heavy'))
        vi.advanceTimersByTime(NOTE_PAUSE_MS * 2)
        expect(t.sent).toEqual([['squat', feel(2, 'heavy')]])
    })

    it('a note left alone is sent by itself', () => {
        const t = setup()
        t.change('session', feel(null, 'slept badly'), NOTE_PAUSE_MS)
        vi.advanceTimersByTime(NOTE_PAUSE_MS)
        expect(t.sent).toEqual([['session', feel(null, 'slept badly')]])
    })

    it('keeps what failed on screen, and sends only that again', async () => {
        const t = setup()
        t.change('squat', feel(2, 'knee'))
        t.change('bench', feel(5))
        await t.answer(0, bad)
        await t.answer(1, good)
        expect(t.shown.squat).toEqual({ feeling: feel(2, 'knee'), status: 'failed', error: 'No connection' })
        t.retry()
        expect(t.sent.slice(2)).toEqual([['squat', feel(2, 'knee')]])
        await t.answer(2, good)
        expect(t.shown.squat.status).toBe('saved')
        t.retry()
        expect(t.sent).toHaveLength(3)
    })
})

describe('sendFeeling', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

    it('posts the face and note, with a time limit so that a dead connection ends', async () => {
        const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json(good))
        vi.stubGlobal('fetch', fetch)
        expect(await sendFeeling('w1', 'squat', feel(4, 'knee'))).toEqual(good)
        const [url, init] = fetch.mock.calls[0]
        expect(url).toBe('/api/train/feelings')
        expect(JSON.parse(String(init.body))).toEqual({ workoutId: 'w1', part: 'squat', face: 4, note: 'knee' })
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })

    it('never throws: a lost connection or an answer it cannot read is a failed save', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
        expect(await sendFeeling('w1', 'squat', feel(4))).toEqual(bad)
        vi.stubGlobal('fetch', async () => new Response('<html>Sign in</html>'))
        expect(await sendFeeling('w1', 'squat', feel(4))).toEqual(bad)
    })
})

describe('feelings kept on the phone', () => {
    const entry = (status: FeelingEntry['status'], feeling: Feeling): FeelingEntry => ({ feeling, status, error: null })
    const store = () => {
        const items = new Map<string, string>()
        return {
            items,
            getItem: (k: string) => items.get(k) ?? null,
            setItem: (k: string, v: string) => void items.set(k, v),
            removeItem: (k: string) => void items.delete(k),
        }
    }

    it('keeps what is not confirmed, for that session only, and forgets it once saved', () => {
        const s = store()
        keepFeelings(s, 'w1', { squat: entry('failed', feel(2, 'knee')), bench: entry('saved', feel(5)), row: entry('saving', feel(3)) })
        expect(keptFeelings(s, 'w1')).toEqual([['squat', feel(2, 'knee')], ['row', feel(3)]])
        expect(keptFeelings(s, 'w2')).toEqual([])
        keepFeelings(s, 'w1', { squat: entry('saved', feel(2, 'knee')) })
        expect(s.items.size).toBe(0)
    })

    it('passes over what it cannot read, and works without storage', () => {
        const s = store()
        s.items.set('train-feelings:w1', '{"squat":{"face":9,"note":""},"bench":null,"row":{"face":3,"note":"ok"}}')
        expect(keptFeelings(s, 'w1')).toEqual([['row', feel(3, 'ok')]])
        s.items.set('train-feelings:w1', 'nonsense')
        expect(keptFeelings(s, 'w1')).toEqual([])
        expect(keptFeelings(null, 'w1')).toEqual([])
        expect(() => keepFeelings(null, 'w1', { squat: entry('failed', feel(1)) })).not.toThrow()
    })
})
