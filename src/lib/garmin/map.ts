import { z } from 'zod'
import type { Json } from '../types/database.types'
import type { Endpoints, GarminActivityRow, GarminDailyRow } from './types'

export class GarminShapeError extends Error {
  constructor(public readonly endpoint: string) {
    super(`Unexpected Garmin response shape: ${endpoint}`)
    this.name = 'GarminShapeError'
  }
}

// Leaves are loose: Garmin sends null, or -1/-2 sentinels, for "no reading".
const leaf = z.number().nullish()
const obj = <T extends z.ZodRawShape>(shape: T) => z.object(shape).passthrough().nullish()

const summaryEntry = z
  .object({
    calendarDate: z.string().nullish(),
    heartRate: obj({ restingValue: leaf }),
    bodyBattery: obj({ minValue: leaf, maxValue: leaf, latestValue: leaf }),
    movement: obj({ steps: obj({ value: leaf }) }),
    calories: obj({ burnedActive: leaf }),
  })
  .passthrough()
const summariesSchema = z.object({ data: z.array(summaryEntry) }).passthrough()

const sleepEntry = z
  .object({
    calendarDate: z.string().nullish(),
    sleepTimeSeconds: leaf,
    deepSleepSeconds: leaf,
    lightSleepSeconds: leaf,
    remSleepSeconds: leaf,
    awakeSleepSeconds: leaf,
    sleepScores: obj({ overall: obj({ value: leaf }) }),
    sleepNeed: obj({ actual: leaf }),
  })
  .passthrough()
const sleepSchema = z.array(sleepEntry)

const hrvEntry = z
  .object({
    calendarDate: z.string().nullish(),
    weeklyAvg: leaf,
    lastNightAvg: leaf,
    status: z.string().nullish(),
    baseline: obj({ balancedLow: leaf, balancedUpper: leaf }),
  })
  .passthrough()
const hrvSchema = z.object({ hrvSummaries: z.array(hrvEntry) }).passthrough()

const stressEntry = z
  .object({ calendarDate: z.string().nullish(), values: obj({ overallStressLevel: leaf }) })
  .passthrough()
const stressSchema = z.array(stressEntry)

const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
const activitySchema = z
  .object({
    activityId: z.number(),
    activityName: z.string().nullish(),
    activityType: z.object({ typeKey: z.string() }).passthrough(),
    startTimeLocal: z.string().regex(STAMP),
    startTimeGMT: z.string().regex(STAMP),
    duration: z.number(),
    distance: leaf,
    averageHR: leaf,
    maxHR: leaf,
    calories: leaf,
    activityTrainingLoad: leaf,
    aerobicTrainingEffect: leaf,
    anaerobicTrainingEffect: leaf,
    activeSets: leaf,
    hrTimeInZone_1: leaf,
    hrTimeInZone_2: leaf,
    hrTimeInZone_3: leaf,
    hrTimeInZone_4: leaf,
    hrTimeInZone_5: leaf,
  })
  .passthrough()

function parse<T>(schema: z.ZodType<T>, value: unknown, endpoint: string): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new GarminShapeError(endpoint)
  return result.data
}

/** A reading, or null when missing or one of Garmin's negative sentinels. */
function num(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null
}
function int(v: number | null | undefined): number | null {
  const n = num(v)
  return n === null ? null : Math.round(n)
}
function minutes(seconds: number | null | undefined): number | null {
  const n = num(seconds)
  return n === null ? null : Math.round(n / 60)
}

export function mapDailyRows(userId: string, src: Endpoints, pulledAt: string): GarminDailyRow[] {
  const summaries = parse(summariesSchema, src.summaries, 'summaries').data
  const sleep = parse(sleepSchema, src.sleep, 'sleep')
  const hrv = parse(hrvSchema, src.hrv, 'hrv').hrvSummaries
  const stress = parse(stressSchema, src.stress, 'stress')

  const byDate = <E extends { calendarDate?: string | null }>(entries: E[]) => {
    const map = new Map<string, E>()
    for (const e of entries) if (e.calendarDate) map.set(e.calendarDate, e)
    return map
  }
  const s = byDate(summaries)
  const sl = byDate(sleep)
  const h = byDate(hrv)
  const st = byDate(stress)

  const dates = [...new Set([...s.keys(), ...sl.keys(), ...h.keys(), ...st.keys()])].sort()
  return dates.map((date) => {
    const sum = s.get(date)
    const sle = sl.get(date)
    const hr = h.get(date)
    return {
      user_id: userId,
      date,
      sleep_total_min: minutes(sle?.sleepTimeSeconds),
      sleep_deep_min: minutes(sle?.deepSleepSeconds),
      sleep_rem_min: minutes(sle?.remSleepSeconds),
      sleep_light_min: minutes(sle?.lightSleepSeconds),
      sleep_awake_min: minutes(sle?.awakeSleepSeconds),
      sleep_score: int(sle?.sleepScores?.overall?.value),
      sleep_need_min: int(sle?.sleepNeed?.actual),
      hrv_overnight_avg: num(hr?.lastNightAvg),
      hrv_morning_status: hr?.status ?? null,
      hrv_weekly_avg: int(hr?.weeklyAvg),
      hrv_baseline_low: int(hr?.baseline?.balancedLow),
      hrv_baseline_high: int(hr?.baseline?.balancedUpper),
      resting_hr: int(sum?.heartRate?.restingValue),
      body_battery_start: null,
      body_battery_end: null,
      body_battery_min: int(sum?.bodyBattery?.minValue),
      body_battery_max: int(sum?.bodyBattery?.maxValue),
      body_battery_latest: int(sum?.bodyBattery?.latestValue),
      stress_avg: int(st.get(date)?.values?.overallStressLevel),
      steps: int(sum?.movement?.steps?.value),
      active_kcal: int(sum?.calories?.burnedActive),
      pulled_at: pulledAt,
    }
  })
}

export function mapActivity(userId: string, a: unknown, pulledAt: string): GarminActivityRow {
  const x = parse(activitySchema, a, 'activities')
  const zones = [x.hrTimeInZone_1, x.hrTimeInZone_2, x.hrTimeInZone_3, x.hrTimeInZone_4, x.hrTimeInZone_5].map(num)
  const distance = num(x.distance)
  return {
    user_id: userId,
    garmin_id: x.activityId,
    type_key: x.activityType.typeKey,
    name: x.activityName ?? null,
    // Garmin's GMT stamps carry no zone marker; they are UTC.
    start_gmt: `${x.startTimeGMT.replace(' ', 'T')}Z`,
    start_local: x.startTimeLocal.replace(' ', 'T'),
    duration_s: x.duration,
    // A distance of 0 means "not a distance activity", not "went nowhere".
    distance_m: distance === 0 ? null : distance,
    avg_hr: int(x.averageHR),
    max_hr: int(x.maxHR),
    calories: int(x.calories),
    training_load: num(x.activityTrainingLoad),
    aerobic_effect: num(x.aerobicTrainingEffect),
    anaerobic_effect: num(x.anaerobicTrainingEffect),
    hr_zones_s: zones.every((z) => z === null) ? null : zones,
    active_sets: int(x.activeSets),
    raw: a as Json,
    pulled_at: pulledAt,
  }
}
