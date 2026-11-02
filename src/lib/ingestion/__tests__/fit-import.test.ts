import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FitImportError, parseFitFile } from '../fit-import'
import { buildFitFixture } from './fit-fixture-builder'

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name))

async function codeOf(input: Buffer) {
    try {
        await parseFitFile(input)
    } catch (err) {
        return err instanceof FitImportError ? err.code : `other: ${String(err)}`
    }
    return 'no error'
}

describe('parseFitFile on real device files', () => {
    it('reads a Garmin run with laps, heart rate and zones', async () => {
        const a = await parseFitFile(fixture('running-with-developer-data.fit'))
        expect(a.sport).toBe('running')
        expect(a.fileId).toBe('garmin:3948522231:2018-06-14T14:55:22.000Z')
        expect(a.startTimeIso).toBe('2018-06-14T14:55:22.000Z')
        expect(a.localDate).toBe('2018-06-14')
        expect(a.durationSeconds).toBeCloseTo(1680.559, 2)
        expect(a.distanceKm).toBeCloseTo(5.383, 3)
        expect(a.avgHeartRateBpm).toBe(158)
        expect(a.maxHeartRateBpm).toBe(177)
        expect(a.laps).toHaveLength(14)
        expect(a.laps[1]).toMatchObject({ distanceKm: 1, avgHeartRateBpm: 149, maxHeartRateBpm: 162 })
        expect(a.hrZones?.secondsInZone).toHaveLength(7)
    })

    it('keeps the HR series to at most one point per 10 seconds', async () => {
        const { hrSeries } = await parseFitFile(fixture('running-with-developer-data.fit'))
        expect(hrSeries.length).toBeGreaterThan(100)
        expect(hrSeries.length).toBeLessThanOrEqual(1680 / 10 + 1)
        for (let i = 1; i < hrSeries.length; i++) {
            expect(hrSeries[i].t - hrSeries[i - 1].t).toBeGreaterThanOrEqual(10)
        }
    })

    it('accepts a real ride with no heart rate and leaves HR null', async () => {
        const a = await parseFitFile(fixture('test.fit'))
        expect(a.sport).toBe('cycling')
        expect(a.avgHeartRateBpm).toBeNull()
        expect(a.maxHeartRateBpm).toBeNull()
        expect(a.hrSeries).toEqual([])
        expect(a.hrZones).toBeNull()
    })

    it('rejects a real strength activity', async () => {
        expect(await codeOf(fixture('user_metrics.fit'))).toBe('strength_activity')
    })
})

describe('parseFitFile rejections', () => {
    it('rejects bytes that are not FIT', async () => {
        expect(await codeOf(Buffer.from('this is a gpx file, honest'))).toBe('not_fit')
    })

    it('rejects an empty file', async () => {
        expect(await codeOf(Buffer.alloc(0))).toBe('not_fit')
    })

    it('rejects a truncated file instead of importing a shorter workout', async () => {
        const whole = fixture('running-with-developer-data.fit')
        expect(await codeOf(whole.subarray(0, whole.length - 500))).toBe('not_fit')
    })

    it('rejects a file with one byte changed mid-file, caught by the CRC', async () => {
        const corrupted = Buffer.from(fixture('running-with-developer-data.fit'))
        corrupted[Math.floor(corrupted.length / 2)] ^= 0xff
        expect(await codeOf(corrupted)).toBe('not_fit')
    })

    it('rejects a file whose trailing CRC bytes are missing', async () => {
        const whole = fixture('running-with-developer-data.fit')
        expect(await codeOf(whole.subarray(0, whole.length - 2))).toBe('not_fit')
    })

    it('rejects a FIT file that is not an activity', async () => {
        expect(await codeOf(buildFitFixture({ fileType: 'course' }))).toBe('no_activity')
    })

    it('rejects a generated strength session', async () => {
        const file = buildFitFixture({ sessions: [{ sport: 'training', strength: true, seconds: 600 }] })
        expect(await codeOf(file)).toBe('strength_activity')
    })
})

describe('parseFitFile activity date', () => {
    it('files a run just after local midnight under the local day, not the UTC day', async () => {
        const a = await parseFitFile(buildFitFixture({
            startUtc: new Date('2026-07-01T23:30:00.000Z'),
            utcOffsetHours: 1,
        }))
        expect(a.startTimeIso).toBe('2026-07-01T23:30:00.000Z')
        expect(a.localDate).toBe('2026-07-02')
    })

    it('files a late run behind UTC under the earlier local day', async () => {
        const a = await parseFitFile(buildFitFixture({
            startUtc: new Date('2026-07-02T01:00:00.000Z'),
            utcOffsetHours: -5,
        }))
        expect(a.localDate).toBe('2026-07-01')
    })

    it('falls back to the UTC day when the file has no activity.local_timestamp', async () => {
        const a = await parseFitFile(fixture('test.fit'))
        expect(a.startTimeIso).toBe('2015-10-12T15:47:45.000Z')
        expect(a.localDate).toBe('2015-10-12')
    })
})

describe('parseFitFile multisport and identity', () => {
    it('sums a multisport file and time-weights average HR', async () => {
        const a = await parseFitFile(buildFitFixture({
            sessions: [
                { sport: 'cycling', seconds: 3000, metres: 20000, avgHr: 140, maxHr: 160 },
                { sport: 'running', seconds: 1000, metres: 3000, avgHr: 160, maxHr: 180 },
            ],
        }))
        expect(a.sport).toBe('multisport')
        expect(a.durationSeconds).toBe(4000)
        expect(a.distanceKm).toBe(23)
        expect(a.avgHeartRateBpm).toBe(145)
        expect(a.maxHeartRateBpm).toBe(180)
    })

    it('reads each lap\'s own heart rate from the lap message', async () => {
        const a = await parseFitFile(buildFitFixture({
            sessions: [
                { sport: 'cycling', seconds: 3000, metres: 20000, avgHr: 140, maxHr: 160 },
                { sport: 'running', seconds: 1000, metres: 3000, avgHr: 160, maxHr: 180 },
            ],
        }))
        expect(a.laps).toHaveLength(2)
        expect(a.laps[0]).toMatchObject({ durationSeconds: 3000, distanceKm: 20, avgHeartRateBpm: 140, maxHeartRateBpm: 160 })
        expect(a.laps[1]).toMatchObject({ durationSeconds: 1000, distanceKm: 3, avgHeartRateBpm: 160, maxHeartRateBpm: 180 })
    })

    it('identifies a file by device serial and creation time, so re-exports match', async () => {
        const a = await parseFitFile(buildFitFixture())
        expect(a.fileId).toBe('garmin:1234567890:2026-07-01T07:00:00.000Z')
    })

    it('falls back to a content hash when the file has no device serial', async () => {
        const a = await parseFitFile(buildFitFixture({ anonymous: true }))
        expect(a.fileId).toMatch(/^sha256:[0-9a-f]{64}$/)
    })
})
