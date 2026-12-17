import { describe, expect, it, vi } from 'vitest'
import type { TrainSessionView } from '@/lib/actions/train-sessions.helpers'
import { finishSafely, ignoredNote, isSessionOver, sessionNow } from '../session-check'

const view = (finished: boolean) => ({ finished, reasons: ['Stored.'] }) as TrainSessionView
const ok = <T,>(data: T) => ({ success: true as const, data })
const no = (error: string) => ({ success: false as const, error })
const FINISHED = 'This session is already finished.'
const MISSING = 'That session was not found.'

describe('sessionNow', () => {
    it('reads an answer as open, finished, gone or unknown', () => {
        expect(sessionNow(ok(view(false)))).toEqual({ kind: 'open' })
        expect(sessionNow(ok(view(true)))).toEqual({ kind: 'finished', view: view(true) })
        expect(sessionNow(no(MISSING))).toEqual({ kind: 'gone' })
        expect(sessionNow(no('No connection'))).toEqual({ kind: 'unknown', error: 'No connection' })
    })
    it('knows the two refusals that mean the session is over', () => {
        expect([FINISHED, MISSING, 'No connection', 'Could not save. Try again.'].map(isSessionOver)).toEqual([true, true, false, false])
    })
})

describe('finishSafely', () => {
    const go = (lost: boolean, readAnswer: unknown, finishAnswer: unknown) => {
        const read = vi.fn(async () => readAnswer as never)
        const finish = vi.fn(async () => finishAnswer as never)
        return { read, finish, answer: finishSafely({ lost, read, finish }) }
    }

    it('a first Finish reads nothing first', async () => {
        const t = go(false, null, ok({ reasons: ['New.'] }))
        expect(await t.answer).toEqual({ kind: 'saved', reasons: ['New.'] })
        expect(t.read).not.toHaveBeenCalled()
    })
    it('numbers that were not used: shows the finished session, which is where Correct is', async () => {
        const ignored = ok({ reasons: ['Stored.'], numbersIgnored: true })
        expect(await go(false, ok(view(true)), ignored).answer).toEqual({ kind: 'finished', view: view(true), numbersIgnored: true })
        expect(await go(false, no('No connection'), ignored).answer).toEqual({ kind: 'saved', reasons: ['Stored.'], numbersIgnored: true })
    })
    it('says so, and names Correct only when it is there', () => {
        const unused = 'This session was already saved, so the numbers you just typed were not used.'
        expect(ignoredNote(true)).toBe(`${unused} Use Correct to change them.`)
        expect(ignoredNote(false)).toBe(unused)
    })
    it('no reply: remembers that it may have been saved', async () => {
        expect(await go(false, null, no('No connection')).answer).toEqual({ kind: 'failed', error: 'No connection', lost: true })
        expect(await go(false, null, no('Enter your average pace.')).answer).toMatchObject({ kind: 'failed', lost: false })
    })
    it('the next tap shows the saved session and does not send the changed numbers', async () => {
        const t = go(true, ok(view(true)), null)
        expect(await t.answer).toEqual({ kind: 'finished', view: view(true) })
        expect(t.finish).not.toHaveBeenCalled()
    })
    it('the next tap finishes as normal when it was not saved', async () => {
        const t = go(true, ok(view(false)), ok({ reasons: ['New.'] }))
        expect(await t.answer).toEqual({ kind: 'saved', reasons: ['New.'] })
    })
    it('still no connection: finishes nothing and keeps asking first', async () => {
        const t = go(true, no('No connection'), null)
        expect(await t.answer).toEqual({ kind: 'failed', error: 'No connection', lost: true })
        expect(t.finish).not.toHaveBeenCalled()
    })
    it('a refusal because the session is over shows how it ended', async () => {
        expect(await go(false, ok(view(true)), no(FINISHED)).answer).toEqual({ kind: 'finished', view: view(true) })
        expect(await go(false, no(MISSING), no(MISSING)).answer).toEqual({ kind: 'gone' })
        expect(await go(false, no('No connection'), no(MISSING)).answer).toMatchObject({ kind: 'failed', error: MISSING })
    })
})
