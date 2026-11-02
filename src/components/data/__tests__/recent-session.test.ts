import { describe, expect, it } from 'vitest'
import { recentSessionHref } from '../recent-session'

describe('recentSessionHref', () => {
    it('points at /workout, which serves programmed sessions and redirects blank ones', () => {
        expect(recentSessionHref('abc')).toBe('/workout/abc')
    })
})
