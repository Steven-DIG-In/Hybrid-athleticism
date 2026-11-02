import { describe, expect, it, vi } from 'vitest'
import {
    NO_CONNECTION,
    callAction,
    canDeleteSet,
    canEndSession,
    filterSuggestions,
    fromServerSets,
    groupByMovement,
    guardUnload,
    hasUnsavedSets,
    loggedRows,
    localDateString,
    setsReducer,
    toggleRir,
    type LocalSet,
    type SetAction,
} from '../blank-session.state'

const draft = { clientSetId: 'a', exerciseName: 'Squat', reps: 5, weightKg: 100, rir: 2 }
const saved: LocalSet = { ...draft, status: 'saved' }

describe('setsReducer', () => {
    it('shows a set as saving before any network call resolves', () => {
        expect(setsReducer([], { type: 'add', set: draft })).toEqual([{ ...draft, status: 'saving' }])
    })

    it('adopts the stored spelling on save', () => {
        const out = setsReducer([{ ...saved, status: 'saving', exerciseName: 'squat' }], {
            type: 'saved', clientSetId: 'a', exerciseName: 'Squat',
        })
        expect(out[0]).toMatchObject({ exerciseName: 'Squat', status: 'saved' })
    })

    it('keeps a failed set on screen with its values and reason', () => {
        const out = setsReducer([{ ...saved, status: 'saving' }], { type: 'failed', clientSetId: 'a', error: 'network' })
        expect(out).toEqual([{ ...draft, status: 'failed', error: 'network' }])
    })

    it('retries under the same id, so the server can recognise a repeat', () => {
        const out = setsReducer([{ ...saved, status: 'failed', error: 'x' }], { type: 'retry', clientSetId: 'a' })
        expect(out[0]).toMatchObject({ clientSetId: 'a', status: 'saving' })
        expect(out[0].error).toBeUndefined()
    })

    it('removes a set only when told', () => {
        expect(setsReducer([saved], { type: 'removed', clientSetId: 'a' })).toEqual([])
    })

    describe('with several sets', () => {
        const other: LocalSet = { ...saved, clientSetId: 'b', exerciseName: 'Row', weightKg: 60 }

        it('appends an added set after the existing ones', () => {
            const out = setsReducer([saved, other], { type: 'add', set: { ...draft, clientSetId: 'c' } })
            expect(out.map(s => [s.clientSetId, s.status])).toEqual([['a', 'saved'], ['b', 'saved'], ['c', 'saving']])
            expect(out[0]).toBe(saved)
            expect(out[1]).toBe(other)
        })

        it('saved changes only the target set', () => {
            const saving: LocalSet = { ...saved, status: 'saving', exerciseName: 'squat' }
            const out = setsReducer([saving, other], { type: 'saved', clientSetId: 'a', exerciseName: 'Squat' })
            expect(out[0]).toMatchObject({ clientSetId: 'a', exerciseName: 'Squat', status: 'saved' })
            expect(out[1]).toBe(other)
        })

        it('failed changes only the target set', () => {
            const saving: LocalSet = { ...other, status: 'saving' }
            const out = setsReducer([saved, saving], { type: 'failed', clientSetId: 'b', error: 'network' })
            expect(out[0]).toBe(saved)
            expect(out[1]).toEqual({ ...other, status: 'failed', error: 'network' })
        })

        it('retry changes only the target set, leaving another failed set failed', () => {
            const failedA: LocalSet = { ...saved, status: 'failed', error: 'x' }
            const failedB: LocalSet = { ...other, status: 'failed', error: 'y' }
            const out = setsReducer([failedA, failedB], { type: 'retry', clientSetId: 'a' })
            expect(out[0]).toMatchObject({ clientSetId: 'a', status: 'saving' })
            expect(out[0].error).toBeUndefined()
            expect(out[1]).toBe(failedB)
        })

        it('removed drops only the target set and keeps the order of the rest', () => {
            const third: LocalSet = { ...saved, clientSetId: 'c' }
            expect(setsReducer([saved, other, third], { type: 'removed', clientSetId: 'b' })).toEqual([saved, third])
        })

        it.each<[SetAction]>([
            [{ type: 'saved', clientSetId: 'zzz', exerciseName: 'Squat' }],
            [{ type: 'failed', clientSetId: 'zzz', error: 'network' }],
            [{ type: 'retry', clientSetId: 'zzz' }],
            [{ type: 'removed', clientSetId: 'zzz' }],
        ])('leaves state unchanged for an unknown id (%j)', action => {
            const state = [saved, other]
            expect(setsReducer(state, action)).toEqual([saved, other])
        })
    })
})

describe('fromServerSets', () => {
    it('restores an open session in logged order, using the row id', () => {
        const out = fromServerSets([
            { id: '2', exercise_name: 'Squat', actual_reps: 5, actual_weight_kg: 100, rir_actual: 1, logged_at: '2026-11-02T18:10:00Z' },
            { id: '1', exercise_name: 'Squat', actual_reps: 5, actual_weight_kg: 90, rir_actual: null, logged_at: '2026-11-02T18:05:00Z' },
        ])
        expect(out.map(s => s.clientSetId)).toEqual(['1', '2'])
        expect(out[0].status).toBe('saved')
    })
})

describe('groupByMovement', () => {
    it('groups by movement in first-seen order', () => {
        const out = groupByMovement([saved, { ...saved, clientSetId: 'b', exerciseName: 'Row' }, { ...saved, clientSetId: 'c' }])
        expect(out.map(g => [g.name, g.sets.length])).toEqual([['Squat', 2], ['Row', 1]])
    })
})

describe('canEndSession', () => {
    it('allows ending when every set is saved', () => {
        expect(canEndSession([saved])).toEqual({ ok: true })
    })

    it.each<[LocalSet['status']]>([['saving'], ['failed']])('blocks ending with a %s set', status => {
        expect(canEndSession([{ ...saved, status }]).ok).toBe(false)
    })

    it('blocks ending an empty session', () => {
        expect(canEndSession([]).ok).toBe(false)
    })

    it.each<[string, LocalSet[]]>([
        ['saved then failed', [saved, { ...saved, clientSetId: 'b', status: 'failed' }]],
        ['saved then saving', [saved, { ...saved, clientSetId: 'b', status: 'saving' }]],
        ['saving then saved', [{ ...saved, status: 'saving' }, { ...saved, clientSetId: 'b' }]],
    ])('blocks ending when one set is unsaved and another is saved (%s)', (_label, sets) => {
        const result = canEndSession(sets)
        expect(result.ok).toBe(false)
        expect(result).toHaveProperty('reason')
    })
})

describe('filterSuggestions', () => {
    const list = [{ name: 'Bench Press' }, { name: 'Back Squat' }, { name: 'Incline Bench' }]

    it('matches any part of the name, ignoring case, in recency order', () => {
        expect(filterSuggestions(list, 'BENCH').map(s => s.name)).toEqual(['Bench Press', 'Incline Bench'])
    })

    it('shows the most recent for an empty query, up to the limit', () => {
        expect(filterSuggestions(list, '', 2).map(s => s.name)).toEqual(['Bench Press', 'Back Squat'])
    })

    it('returns nothing for a new movement, which free text still allows', () => {
        expect(filterSuggestions(list, 'sled')).toEqual([])
    })
})

describe('localDateString', () => {
    it('uses local calendar fields, not UTC', () => {
        expect(localDateString(new Date(2026, 10, 2, 0, 30))).toBe('2026-11-02')
    })

    // On a UTC or Lisbon host local and UTC dates agree, so the test above cannot
    // tell a toISOString() implementation apart. Tokyo (UTC+9) puts local 00:30 on
    // the previous UTC day, so a UTC implementation returns 2026-11-01 here.
    it('still returns the local day when the host timezone is east of UTC', () => {
        const original = process.env.TZ
        process.env.TZ = 'Asia/Tokyo'
        try {
            const midnightLocal = new Date(2026, 10, 2, 0, 30)
            // Precondition: the timezone change took effect in this worker.
            expect(midnightLocal.toISOString()).toBe('2026-11-01T15:30:00.000Z')
            expect(localDateString(midnightLocal)).toBe('2026-11-02')
        } finally {
            if (original === undefined) delete process.env.TZ
            else process.env.TZ = original
        }
    })
})

describe('canDeleteSet', () => {
    it.each<[LocalSet['status'], boolean]>([
        ['saved', true],
        // A failed insert may have landed with only the response lost, so it is
        // deletable too, through the server (the logger never removes it locally).
        ['failed', true],
        // A delete racing the insert still in flight could orphan the row.
        ['saving', false],
    ])('%s -> %s', (status, expected) => {
        expect(canDeleteSet({ ...saved, status })).toBe(expected)
    })
})

describe('hasUnsavedSets', () => {
    it('is false for no sets and for all saved', () => {
        expect(hasUnsavedSets([])).toBe(false)
        expect(hasUnsavedSets([saved, { ...saved, clientSetId: 'b' }])).toBe(false)
    })

    it.each<[LocalSet['status']]>([['saving'], ['failed']])('is true when any set is %s', status => {
        expect(hasUnsavedSets([saved, { ...saved, clientSetId: 'b', status }])).toBe(true)
    })
})

describe('guardUnload', () => {
    function fakeWindow() {
        const added: Array<[string, (e: BeforeUnloadEvent) => void]> = []
        const removed: Array<[string, (e: BeforeUnloadEvent) => void]> = []
        return {
            added,
            removed,
            addEventListener: (type: string, fn: (e: BeforeUnloadEvent) => void) => { added.push([type, fn]) },
            removeEventListener: (type: string, fn: (e: BeforeUnloadEvent) => void) => { removed.push([type, fn]) },
        }
    }

    it('registers a beforeunload handler that asks the browser to confirm leaving', () => {
        const win = fakeWindow()
        guardUnload(win)
        expect(win.added).toHaveLength(1)
        const [type, handler] = win.added[0]
        expect(type).toBe('beforeunload')

        const event = { preventDefault: vi.fn(), returnValue: undefined as unknown }
        handler(event as unknown as BeforeUnloadEvent)
        expect(event.preventDefault).toHaveBeenCalledTimes(1)
        // Setting returnValue is what triggers the prompt in browsers that ignore preventDefault.
        expect(event.returnValue).toBe('')
    })

    it('removes exactly the handler it added, and nothing more', () => {
        const win = fakeWindow()
        const release = guardUnload(win)
        expect(win.removed).toHaveLength(0)
        release()
        expect(win.removed).toEqual([win.added[0]])
    })
})

describe('callAction', () => {
    it('passes a returned result through untouched', async () => {
        const ok = { success: true as const, data: 1 }
        const bad = { success: false as const, error: 'nope' }
        await expect(callAction(async () => ok)).resolves.toBe(ok)
        await expect(callAction(async () => bad)).resolves.toBe(bad)
    })

    it('turns a rejected Server Action into a failure instead of throwing', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            const result = await callAction(async () => { throw new TypeError('Failed to fetch') })
            expect(result).toEqual({ success: false, error: NO_CONNECTION })
        } finally {
            spy.mockRestore()
        }
    })

    it('logs the original error, so a failure that is not a dropped connection is not invisible', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            const original = new Error('Server Action not found')
            await callAction(async () => { throw original })
            expect(spy).toHaveBeenCalledTimes(1)
            expect(spy.mock.calls[0]).toContain(original)
        } finally {
            spy.mockRestore()
        }
    })

    it('does not log when the action returns a result, success or failure', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            await callAction(async () => ({ success: true as const, data: null }))
            await callAction(async () => ({ success: false as const, error: 'nope' }))
            expect(spy).not.toHaveBeenCalled()
        } finally {
            spy.mockRestore()
        }
    })
})

describe('loggedRows', () => {
    const row = (actual_reps: number | null, logged_at: string | null) => ({ actual_reps, logged_at })

    it('keeps only rows with both reps and a logged time', () => {
        const kept = row(5, '2026-11-02T18:00:00Z')
        expect(loggedRows([row(null, null), row(5, null), row(null, '2026-11-02T18:00:00Z'), kept])).toEqual([kept])
    })

    it('keeps a zero-rep row, since 0 is a value and not a gap', () => {
        expect(loggedRows([row(0, '2026-11-02T18:00:00Z')])).toHaveLength(1)
    })
})

describe('toggleRir', () => {
    it('selects a value, switches to another, and clears on a second tap', () => {
        expect(toggleRir(null, 2)).toBe(2)
        expect(toggleRir(2, 3)).toBe(3)
        expect(toggleRir(2, 2)).toBeNull()
    })

    it('treats RIR 0 as a real selection, not as empty', () => {
        expect(toggleRir(null, 0)).toBe(0)
        expect(toggleRir(0, 0)).toBeNull()
    })
})
