/**
 * Builds small valid .fit files for the cases no public sample covers.
 * Not a test file: Vitest only collects *.test.ts.
 *
 * Global message numbers and field numbers are from the FIT profile:
 * file_id 0, session 18, lap 19, record 20, activity 34.
 * Lap and session share the time and distance field numbers but not heart
 * rate: lap avg/max HR are fields 15/16, session avg/max HR are 16/17.
 */

import { FitBaseType, FitEncoder } from 'fit-file-parser/encoder'

const enumField = (number: number, value: number) => ({ number, size: 1, baseType: FitBaseType.Enum, value })
const u32 = (number: number, value: number) => ({ number, size: 4, baseType: FitBaseType.Uint32, value })
const u32z = (number: number, value: number) => ({ number, size: 4, baseType: FitBaseType.Uint32z, value })
const u16 = (number: number, value: number) => ({ number, size: 2, baseType: FitBaseType.Uint16, value })
const u8 = (number: number, value: number) => ({ number, size: 1, baseType: FitBaseType.Uint8, value })

const FILE_TYPE_ACTIVITY = 4
const FILE_TYPE_COURSE = 6
const SPORT_RUNNING = 1
const SPORT_CYCLING = 2
const SPORT_TRAINING = 10
const SUB_SPORT_GENERIC = 0
const SUB_SPORT_STRENGTH = 20

export interface FixtureSession {
    sport?: 'running' | 'cycling' | 'training'
    strength?: boolean
    seconds: number
    metres?: number
    avgHr?: number
    maxHr?: number
}

export interface FixtureOptions {
    fileType?: 'activity' | 'course'
    /** Omit serial_number/time_created to exercise the content-hash fallback. */
    anonymous?: boolean
    startUtc?: Date
    /** Hours local time is ahead of UTC, written to activity.local_timestamp. */
    utcOffsetHours?: number
    sessions?: FixtureSession[]
    hrEverySeconds?: number
}

const SPORT = { running: SPORT_RUNNING, cycling: SPORT_CYCLING, training: SPORT_TRAINING }

export function buildFitFixture(options: FixtureOptions = {}): Buffer {
    const start = options.startUtc ?? new Date('2026-07-01T07:00:00.000Z')
    const sessions = options.sessions ?? [{ sport: 'running', seconds: 600, metres: 2000, avgHr: 150, maxHr: 170 }]
    const stamp = FitEncoder.toFitTimestamp(start)
    const encoder = new FitEncoder()

    encoder.writeMessage(0, [
        enumField(0, options.fileType === 'course' ? FILE_TYPE_COURSE : FILE_TYPE_ACTIVITY),
        ...(options.anonymous ? [] : [u16(1, 1), u32z(3, 1234567890), u32(4, stamp)]),
    ], 0)

    if (options.hrEverySeconds) {
        const total = sessions.reduce((a, s) => a + s.seconds, 0)
        for (let t = 0; t < total; t += options.hrEverySeconds) {
            encoder.writeMessage(20, [u32(253, stamp + t), u8(3, 140)], 1)
        }
    }

    let offset = 0
    for (const s of sessions) {
        const hasHr = s.avgHr != null
        const avgHr = s.avgHr ?? 0
        const maxHr = s.maxHr ?? avgHr
        const shared = [
            u32(253, stamp + offset + s.seconds),
            u32(2, stamp + offset),
            u32(7, s.seconds * 1000),
            u32(8, s.seconds * 1000),
            u32(9, (s.metres ?? 0) * 100),
        ]
        const lapFields = [...shared, ...(hasHr ? [u8(15, avgHr), u8(16, maxHr)] : [])]
        const sessionFields = [
            ...shared,
            enumField(5, SPORT[s.sport ?? 'running']),
            enumField(6, s.strength ? SUB_SPORT_STRENGTH : SUB_SPORT_GENERIC),
            ...(hasHr ? [u8(16, avgHr), u8(17, maxHr)] : []),
        ]
        encoder.writeMessage(19, lapFields, hasHr ? 2 : 3)
        encoder.writeMessage(18, sessionFields, hasHr ? 4 : 5)
        offset += s.seconds
    }

    const endStamp = stamp + offset
    const localEnd = endStamp + (options.utcOffsetHours ?? 0) * 3600
    encoder.writeMessage(34, [
        u32(253, endStamp),
        u32(5, localEnd),
        u32(0, offset * 1000),
        u16(1, sessions.length),
    ], 6)

    return Buffer.from(encoder.close())
}
