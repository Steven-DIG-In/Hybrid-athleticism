import { describe, expect, it } from 'vitest'
import { afterLoad } from '../use-load'

describe('afterLoad', () => {
    const ready = { status: 'ready' as const, data: 1, refreshError: null }

    it('a first load shows its data or its error', () => {
        expect(afterLoad({ status: 'loading' }, { success: true, data: 1 })).toEqual(ready)
        expect(afterLoad({ status: 'loading' }, { success: false, error: 'No connection' })).toEqual({
            status: 'error', message: 'Could not reach the server. Check your connection and try again.',
        })
    })
    it('a refresh that fails keeps what is on screen and says so', () => {
        expect(afterLoad(ready, { success: false, error: 'Broken.' })).toEqual({ ...ready, refreshError: 'Broken.' })
        expect(afterLoad({ ...ready, refreshError: 'Broken.' }, { success: true, data: 2 })).toEqual({ ...ready, data: 2 })
    })
})
