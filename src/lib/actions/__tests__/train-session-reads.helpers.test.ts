import { describe, expect, it } from 'vitest'
import { completedFrom } from '../train-session-reads.helpers'

describe('completedFrom', () => {
    it('a stopped session is done, a stopped test is not', () => {
        const intervals = { items: [{ kind: 'intervals' }] }
        const test = { items: [{ kind: 'test' }] }
        expect(completedFrom({ kind: 'intervals', finished: false }, intervals)).toBe(true)
        expect(completedFrom({ kind: 'cardio', finished: false }, test)).toBe(false)
        expect(completedFrom({ kind: 'cardio', finished: true }, test)).toBe(true)
        expect(completedFrom(null, intervals)).toBe(true)
    })

    it('copes with a prescription it cannot read', () => {
        expect(completedFrom({ kind: 'cardio', finished: false }, null)).toBe(true)
        expect(completedFrom({ kind: 'cardio', finished: false }, {})).toBe(true)
    })
})
