/**
 * Pure .fit decoding: bytes in, ParsedActivity out. No database, no auth.
 *
 * Distances and speeds stay in the parser defaults (metres, m/s) until the
 * returned shape, which is km and seconds.
 */

import { createHash } from 'node:crypto'
import FitParser from 'fit-file-parser'

export type FitImportErrorCode =
    | 'not_fit'
    | 'no_activity'
    | 'strength_activity'
    | 'zip_no_fit'
    | 'zip_several_fit'
    | 'zip_too_large'
    | 'zip_unreadable'

const MESSAGES: Record<FitImportErrorCode, string> = {
    not_fit: 'That is not a valid .fit file, or it was cut off during export.',
    no_activity: 'That .fit file has no recorded activity in it.',
    strength_activity: 'That is a strength activity. Log lifting as a blank session instead.',
    zip_no_fit: 'That zip has no .fit file in it.',
    zip_several_fit: 'That zip has more than one .fit file. Upload them one at a time.',
    zip_too_large: 'The .fit file in that zip is over 20 MB, which is too large to read.',
    zip_unreadable: 'That zip could not be read. Try exporting the activity again.',
}

export class FitImportError extends Error {
    constructor(public readonly code: FitImportErrorCode) {
        super(MESSAGES[code])
        this.name = 'FitImportError'
    }
}

export interface ParsedLap {
    startTime: string | null
    durationSeconds: number
    distanceKm: number | null
    avgHeartRateBpm: number | null
    maxHeartRateBpm: number | null
}

export interface HrPoint {
    /** Seconds since the activity started. */
    t: number
    bpm: number
}

export interface HrZones {
    secondsInZone: number[]
    zoneHighBoundariesBpm: number[]
}

export interface ParsedActivity {
    fileId: string
    sport: string
    subSport: string | null
    startTimeIso: string
    endTimeIso: string
    /** Calendar day the activity started, where the athlete was. */
    localDate: string
    durationSeconds: number
    distanceKm: number | null
    avgHeartRateBpm: number | null
    maxHeartRateBpm: number | null
    calories: number | null
    laps: ParsedLap[]
    hrSeries: HrPoint[]
    hrZones: HrZones | null
}

const HR_SERIES_STEP_SECONDS = 10

function iso(value: unknown): string | null {
    if (value == null) return null
    const d = value instanceof Date ? value : new Date(value as string | number)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function num(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function positive(value: unknown): number | null {
    const n = num(value)
    return n != null && n > 0 ? n : null
}

function km(metres: unknown): number | null {
    const m = positive(metres)
    return m == null ? null : Math.round(m) / 1000
}

function sumOrNull(values: Array<number | null>): number | null {
    const present = values.filter((v): v is number => v != null)
    return present.length === 0 ? null : present.reduce((a, b) => a + b, 0)
}

/** `activity.local_timestamp` is local wall-clock time encoded as if it were UTC. */
function localDateOf(startIso: string, activity: Record<string, unknown> | undefined): string {
    const utc = iso(activity?.timestamp)
    const local = iso(activity?.local_timestamp)
    const offsetMs = utc && local ? Date.parse(local) - Date.parse(utc) : 0
    return new Date(Date.parse(startIso) + offsetMs).toISOString().slice(0, 10)
}

function downsampleHr(records: Array<Record<string, unknown>>, startIso: string): HrPoint[] {
    const start = Date.parse(startIso)
    const points: HrPoint[] = []
    let nextT = 0
    for (const r of records) {
        const bpm = positive(r.heart_rate)
        const at = iso(r.timestamp)
        if (bpm == null || at == null) continue
        const t = Math.round((Date.parse(at) - start) / 1000)
        if (t < nextT) continue
        points.push({ t, bpm })
        nextT = t + HR_SERIES_STEP_SECONDS
    }
    return points
}

function hrZonesOf(entries: Array<Record<string, unknown>> | undefined): HrZones | null {
    const session = entries?.find(e => e.reference_mesg === 'session' && Array.isArray(e.time_in_hr_zone))
    if (!session) return null
    return {
        secondsInZone: (session.time_in_hr_zone as unknown[]).map(v => num(v) ?? 0),
        zoneHighBoundariesBpm: ((session.hr_zone_high_boundary as unknown[]) ?? []).map(v => num(v) ?? 0),
    }
}

function fileIdOf(bytes: Buffer, fileId: Record<string, unknown> | undefined): string {
    const serial = fileId?.serial_number
    const created = iso(fileId?.time_created)
    if (serial != null && created != null) {
        return `${String(fileId?.manufacturer ?? 'unknown')}:${String(serial)}:${created}`
    }
    return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

export async function parseFitFile(input: ArrayBuffer | Buffer): Promise<ParsedActivity> {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)

    let data: Awaited<ReturnType<FitParser['parseAsync']>>
    try {
        // force: false makes the parser verify the file CRC, so a file with a
        // corrupted byte or a missing CRC is rejected instead of imported with
        // wrong numbers. A file cut short is rejected by the header length
        // check whatever this flag says; the CRC tests are what guard it.
        data = await new FitParser({ force: false, mode: 'list' }).parseAsync(
            bytes as Buffer<ArrayBuffer>,
        )
    } catch {
        throw new FitImportError('not_fit')
    }

    const record = data as unknown as Record<string, unknown>
    const fileIds = record.file_ids as Array<Record<string, unknown>> | undefined
    const fileType = fileIds?.[0]?.type
    const sessions = (record.sessions ?? []) as Array<Record<string, unknown>>
    if (sessions.length === 0 || (fileType != null && fileType !== 'activity')) {
        throw new FitImportError('no_activity')
    }

    if (sessions.some(s => s.sub_sport === 'strength_training')) {
        throw new FitImportError('strength_activity')
    }

    const first = sessions[0]
    const startTimeIso = iso(first.start_time)
    const durationSeconds = sumOrNull(sessions.map(s => num(s.total_timer_time))) ?? 0
    if (startTimeIso == null || durationSeconds <= 0) {
        throw new FitImportError('no_activity')
    }

    const elapsedSeconds = sumOrNull(sessions.map(s => num(s.total_elapsed_time))) ?? durationSeconds
    const sports = new Set(sessions.map(s => String(s.sport ?? 'generic')))
    const activity = record.activity as Record<string, unknown> | undefined
    const records = (record.records ?? []) as Array<Record<string, unknown>>
    const laps = (record.laps ?? []) as Array<Record<string, unknown>>

    // Weighted so a multisport file does not report the average of its averages.
    const hrWeighted = sessions.reduce<{ sum: number; seconds: number }>((acc, s) => {
        const hr = positive(s.avg_heart_rate)
        const seconds = num(s.total_timer_time) ?? 0
        return hr == null ? acc : { sum: acc.sum + hr * seconds, seconds: acc.seconds + seconds }
    }, { sum: 0, seconds: 0 })
    const maxHrs = sessions.map(s => positive(s.max_heart_rate)).filter((v): v is number => v != null)

    return {
        fileId: fileIdOf(bytes, fileIds?.[0]),
        sport: sports.size === 1 ? [...sports][0] : 'multisport',
        subSport: sessions.length === 1 ? (first.sub_sport as string | undefined) ?? null : null,
        startTimeIso,
        endTimeIso: iso(activity?.timestamp) ?? new Date(Date.parse(startTimeIso) + elapsedSeconds * 1000).toISOString(),
        localDate: localDateOf(startTimeIso, activity),
        durationSeconds,
        distanceKm: km(sumOrNull(sessions.map(s => num(s.total_distance)))),
        avgHeartRateBpm: hrWeighted.seconds > 0 ? Math.round(hrWeighted.sum / hrWeighted.seconds) : null,
        maxHeartRateBpm: maxHrs.length > 0 ? Math.max(...maxHrs) : null,
        calories: sumOrNull(sessions.map(s => positive(s.total_calories))),
        laps: laps.map(l => ({
            startTime: iso(l.start_time),
            durationSeconds: num(l.total_timer_time) ?? 0,
            distanceKm: km(l.total_distance),
            avgHeartRateBpm: positive(l.avg_heart_rate),
            maxHeartRateBpm: positive(l.max_heart_rate),
        })),
        hrSeries: downsampleHr(records, startTimeIso),
        hrZones: hrZonesOf(record.time_in_zone as Array<Record<string, unknown>> | undefined),
    }
}
