import { describe, expect, it } from 'vitest'
import { readRest, secondsLeft, startRest, toggleRest } from '../rest-timer.state'

const T0 = Date.parse('2026-12-14T18:00:00Z')
const at = (seconds: number) => T0 + seconds * 1000
const started = () => startRest(90, T0)

describe('rest timer', () => {
    it('starts running with the whole rest left, and counts whole seconds down', () => {
        expect(started().running).toBe(true)
        expect([0, 0.999, 1, 1.004, 30.5, 89, 89.9].map(s => secondsLeft(readRest(started(), at(s)))))
            .toEqual([90, 90, 89, 89, 60, 1, 1])
    })

    it('is right after a minute with the phone locked, when nothing ticked', () => {
        const seen = readRest(started(), at(5))
        expect(secondsLeft(readRest(seen, at(65)))).toBe(25)
    })

    it('finishes at zero and stays there, also when it ran out behind the lock screen', () => {
        for (const s of [90, 400]) {
            const over = readRest(started(), at(s))
            expect(over.running).toBe(false)
            expect(secondsLeft(over)).toBe(0)
            expect(readRest(over, at(s + 60))).toBe(over)
        }
    })

    it('pause holds what is left, however long it lasts, and resume goes on from there', () => {
        const paused = toggleRest(started(), at(30))
        expect(paused.running).toBe(false)
        expect(secondsLeft(readRest(paused, at(600)))).toBe(60)
        const resumed = toggleRest(paused, at(600))
        expect(resumed.running).toBe(true)
        expect(secondsLeft(readRest(resumed, at(610)))).toBe(50)
    })

    it('a pause counts from the moment of the tap, not from the last tick', () => {
        expect(secondsLeft(toggleRest(readRest(started(), at(10)), at(40)))).toBe(50)
    })

    it('a finished rest cannot be brought back with pause or resume; restarting it can', () => {
        const over = readRest(started(), at(90))
        expect(secondsLeft(readRest(toggleRest(over, at(100)), at(130)))).toBe(0)
        expect(secondsLeft(readRest(startRest(90, at(100)), at(130)))).toBe(60)
    })
})
