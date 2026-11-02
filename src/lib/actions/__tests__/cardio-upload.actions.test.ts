import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'
import { buildFitFixture } from '@/lib/ingestion/__tests__/fit-fixture-builder'
import { strToU8, zipSync } from 'fflate'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { setCardioEffort, uploadCardioFile } from '../cardio-upload.actions'
import { MAX_FIT_BYTES, buildCardioLogRow, buildCardioWorkoutRow } from '../cardio-upload.helpers'
import type { ParsedActivity } from '@/lib/ingestion/fit-import'

function form(bytes: Uint8Array | string, name = 'run.fit') {
    const fd = new FormData()
    fd.set('file', new File([bytes as BlobPart], name))
    return fd
}

beforeEach(() => {
    current.fake = createFakeSupabase({
        tables: { workouts: [], cardio_logs: [] },
        unique: { cardio_logs: [['user_id', 'source_file_id']] },
    })
})

describe('uploadCardioFile', () => {
    it('creates a blank completed workout dated from the file, plus one cardio log', async () => {
        const res = await uploadCardioFile(form(buildFitFixture({
            startUtc: new Date('2026-06-15T07:00:00.000Z'),
            utcOffsetHours: 1,
            sessions: [{ sport: 'running', seconds: 1800, metres: 5000, avgHr: 150, maxHr: 170 }],
            hrEverySeconds: 5,
        })))
        expect(res.success).toBe(true)
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            source: 'blank', microcycle_id: null, session_inventory_id: null, modality: 'CARDIO',
            name: 'Run', scheduled_date: '2026-06-15', completed_date: '2026-06-15',
            is_completed: true, actual_duration_minutes: 30,
        })
        const log = current.fake.rows('cardio_logs')[0]
        expect(log).toMatchObject({
            device_source: 'garmin_fit', cardio_type: 'UNCLASSIFIED', duration_minutes: 30,
            distance_km: 5, avg_pace_sec_per_km: 360, avg_heart_rate_bpm: 150, max_heart_rate_bpm: 170,
        })
        expect(log.source_file_id).toBe('garmin:1234567890:2026-06-15T07:00:00.000Z')
        expect(Object.keys(log.raw_data_json)).toEqual(expect.arrayContaining(['laps', 'hr_zones', 'hr_series']))
    })

    it('accepts a file with no heart rate and leaves HR null', async () => {
        const res = await uploadCardioFile(form(buildFitFixture({
            sessions: [{ sport: 'cycling', seconds: 600, metres: 4000 }],
        })))
        expect(res.success).toBe(true)
        expect(current.fake.rows('cardio_logs')[0]).toMatchObject({
            avg_heart_rate_bpm: null, max_heart_rate_bpm: null,
        })
    })

    it('leaves pace null for an activity with no meaningful distance', async () => {
        await uploadCardioFile(form(buildFitFixture({ sessions: [{ sport: 'running', seconds: 600 }] })))
        expect(current.fake.rows('cardio_logs')[0].avg_pace_sec_per_km).toBeNull()
    })

    it('rejects the same file twice and links to the first session', async () => {
        const file = buildFitFixture()
        const first = await uploadCardioFile(form(file))
        const second = await uploadCardioFile(form(file))
        expect(first.success).toBe(true)
        expect(second).toEqual({
            success: false,
            error: 'That file is already uploaded.',
            existingWorkoutId: first.success ? first.data.workoutId : '',
        })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })

    it('takes a Garmin .zip export and creates the same session as the bare file', async () => {
        const res = await uploadCardioFile(form(zipSync({ '123_ACTIVITY.fit': new Uint8Array(buildFitFixture()) }), '123.zip'))
        expect(res.success).toBe(true)
        expect(current.fake.rows('cardio_logs')).toHaveLength(1)
    })

    it.each([
        ['zip then bare', true],
        ['bare then zip', false],
    ])('dedupes on the inner .fit, not the wrapper: %s', async (_label, zipFirst) => {
        const fit = new Uint8Array(buildFitFixture())
        const zipped = zipSync({ 'run.fit': fit })
        const first = await uploadCardioFile(form(zipFirst ? zipped : fit))
        const second = await uploadCardioFile(form(zipFirst ? fit : zipped))
        expect(first.success).toBe(true)
        expect(second).toMatchObject({ success: false, error: 'That file is already uploaded.' })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })

    it('dedupes a file with no serial on its content, whatever the zip around it', async () => {
        const fit = new Uint8Array(buildFitFixture({ anonymous: true }))
        await uploadCardioFile(form(zipSync({ 'a.fit': fit })))
        const second = await uploadCardioFile(form(zipSync({ 'renamed.fit': fit, 'x.txt': strToU8('y') })))
        expect(second).toMatchObject({ success: false, error: 'That file is already uploaded.' })
    })

    it.each([
        ['no .fit inside', () => zipSync({ 'a.txt': strToU8('x') }), /no \.fit/i],
        ['several', () => zipSync({ 'a.fit': new Uint8Array(1), 'b.fit': new Uint8Array(1) }), /one/i],
    ])('returns a clear error for a zip with %s', async (_label, build, message) => {
        const res = await uploadCardioFile(form(build(), 'x.zip'))
        expect(res.success).toBe(false)
        expect(!res.success && res.error).toMatch(message)
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it('treats a unique-index hit as a duplicate and removes the hollow workout', async () => {
        current.fake.failNext('cardio_logs', 'insert', { message: 'duplicate', code: '23505' })
        const res = await uploadCardioFile(form(buildFitFixture()))
        expect(res).toMatchObject({ success: false, error: 'That file is already uploaded.' })
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it('removes the workout when the cardio log fails, so nothing hollow is left', async () => {
        current.fake.failNext('cardio_logs', 'insert', { message: 'log failed' })
        expect(await uploadCardioFile(form(buildFitFixture()))).toEqual({ success: false, error: 'log failed' })
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it.each([
        ['garbage', 'not a fit file', 'That is not a valid .fit file, or it was cut off during export.'],
    ])('gives a specific error for %s', async (_label, bytes, message) => {
        expect(await uploadCardioFile(form(bytes))).toEqual({ success: false, error: message })
    })

    it('gives a specific error for a strength file', async () => {
        const file = buildFitFixture({ sessions: [{ sport: 'training', strength: true, seconds: 600 }] })
        expect(await uploadCardioFile(form(file))).toEqual({
            success: false, error: 'That is a strength activity. Log lifting as a blank session instead.',
        })
    })

    it('gives a specific error for a file with no activity', async () => {
        expect(await uploadCardioFile(form(buildFitFixture({ fileType: 'course' })))).toEqual({
            success: false, error: 'That .fit file has no recorded activity in it.',
        })
    })

    it('rejects an oversized file before parsing', async () => {
        const res = await uploadCardioFile(form(new Uint8Array(MAX_FIT_BYTES + 1)))
        expect(res.success).toBe(false)
        expect(!res.success && res.error).toContain('3.9 MB')
    })

    it('asks for a file when none was sent', async () => {
        expect(await uploadCardioFile(new FormData())).toEqual({ success: false, error: 'Choose a .fit or .zip file to upload.' })
    })

    it('surfaces a failed workout insert', async () => {
        current.fake.failNext('workouts', 'insert', { message: 'down' })
        expect(await uploadCardioFile(form(buildFitFixture()))).toEqual({ success: false, error: 'down' })
    })
})

describe('setCardioEffort', () => {
    beforeEach(() => {
        current.fake.rows('cardio_logs').push({ id: 'c1', workout_id: 'b1', user_id: 'u1' })
    })

    it('stores RPE on the cardio log', async () => {
        expect((await setCardioEffort('b1', 7)).success).toBe(true)
        expect(current.fake.rows('cardio_logs')[0].perceived_effort_rpe).toBe(7)
    })

    it.each([[0], [11], [6.5]])('rejects %s', async rpe => {
        expect((await setCardioEffort('b1', rpe)).success).toBe(false)
    })

    it('surfaces a failed write', async () => {
        current.fake.failNext('cardio_logs', 'update', { message: 'nope' })
        expect(await setCardioEffort('b1', 7)).toEqual({ success: false, error: 'nope' })
    })
})

describe('row builders with a fractional duration', () => {
    const activity = {
        fileId: 'garmin:1:2026-06-15T07:00:00.000Z', sport: 'running', subSport: null,
        startTimeIso: '2026-06-15T07:00:00.000Z', endTimeIso: '2026-06-15T07:30:00.000Z',
        localDate: '2026-06-15', durationSeconds: 1799.6, distanceKm: 5,
        avgHeartRateBpm: null, maxHeartRateBpm: null, calories: null,
        laps: [], hrSeries: [], hrZones: null,
    } satisfies ParsedActivity

    it('rounds to a whole minute for the INT workout column and to 2 dp for the NUMERIC(6,2) log column', () => {
        expect(buildCardioWorkoutRow(activity, 'u1').actual_duration_minutes).toBe(30)
        expect(buildCardioLogRow(activity, 'u1', 'w1').duration_minutes).toBe(29.99)
    })

    it('never writes a zero-minute workout', () => {
        expect(buildCardioWorkoutRow({ ...activity, durationSeconds: 5.4 }, 'u1').actual_duration_minutes).toBe(1)
    })
})
