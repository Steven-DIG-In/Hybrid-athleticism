import { describe, expect, it } from 'vitest'
import { recentSessionDate, recentSessionHref } from '../recent-session'

describe('recentSessionHref', () => {
    it('links a blank session, which reaches its summary and score retry', () => {
        expect(recentSessionHref({ id: 'abc', source: 'blank' })).toBe('/workout/abc')
    })

    it('never links a programmed session: the live logger would re-run completeWorkout', () => {
        expect(recentSessionHref({ id: 'abc', source: 'programmed' })).toBeNull()
    })

    it('links a Train session to its own screen', () => {
        expect(recentSessionHref({ id: 'abc', source: 'train' })).toBe('/train/session/abc')
    })

    it('fails closed on anything else', () => {
        expect(recentSessionHref({ id: 'abc', source: '' })).toBeNull()
    })
})

describe('recentSessionDate', () => {
    const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()]

    it.each(['train', 'blank'])('%s: the day it was done, not the moment it was finished', source => {
        const s = { source, completedDate: '2026-12-14', completedAt: '2026-12-16T12:00:00Z' }
        expect(day(recentSessionDate(s))).toEqual([2026, 12, 14])
    })

    it('programmed: the moment it was finished, because the saved day is the server\'s', () => {
        // 00:30 in Madrid on the 15th: the server was still on the 14th.
        const completedAt = '2026-12-14T23:30:00Z'
        const s = { source: 'programmed', completedDate: '2026-12-14', completedAt }
        expect(recentSessionDate(s)).toEqual(new Date(completedAt))
        expect(recentSessionDate({ ...s, completedDate: null })).toEqual(new Date(completedAt))
    })
})
