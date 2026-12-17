import { describe, expect, it } from 'vitest'
import { recentSessionHref } from '../recent-session'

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
