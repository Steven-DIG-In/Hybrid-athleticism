import { describe, it, expect } from 'vitest'
import { mapDailyRows, mapActivity, GarminShapeError } from '../map'
import type { Endpoints } from '../types'
import summaries from './fixtures/dailysummaries.json'
import sleep from './fixtures/sleep.json'
import hrv from './fixtures/hrv.json'
import stress from './fixtures/stress.json'
import activities from './fixtures/activities.json'

const USER = 'user-1'
const PULLED = '2026-12-20T10:00:00Z'
const src: Endpoints = { summaries, sleep, hrv, stress }

function rowFor(date: string, s: Endpoints = src) {
  const row = mapDailyRows(USER, s, PULLED).find((r) => r.date === date)
  if (!row) throw new Error(`no row for ${date}`)
  return row
}

describe('mapDailyRows', () => {
  it('gives one sorted row per date found in any source', () => {
    const rows = mapDailyRows(USER, src, PULLED)
    expect(rows.map((r) => r.date)).toEqual(['2026-12-13', '2026-12-17', '2026-12-18', '2026-12-19'])
    expect(rows.every((r) => r.user_id === USER && r.pulled_at === PULLED)).toBe(true)
  })

  it('puts fixture values in the right columns', () => {
    expect(rowFor('2026-12-17')).toMatchObject({ sleep_total_min: 420, sleep_deep_min: 80, sleep_light_min: 220, sleep_rem_min: 90, sleep_awake_min: 30, stress_avg: 30 })
    expect(rowFor('2026-12-18')).toMatchObject({
      sleep_total_min: 430,
      sleep_score: 71,
      sleep_need_min: 490,
      hrv_overnight_avg: 56,
      hrv_weekly_avg: 52,
      hrv_morning_status: 'LOW',
      hrv_baseline_low: 52,
      hrv_baseline_high: 80,
      stress_avg: 31,
      resting_hr: 52,
      body_battery_min: 20,
      body_battery_max: 70,
      body_battery_latest: 45,
      steps: 5000,
      active_kcal: 400,
      body_battery_start: null,
      body_battery_end: null,
    })
  })

  it('leaves columns null where a source has no entry for the date', () => {
    expect(rowFor('2026-12-13')).toMatchObject({ resting_hr: null, sleep_total_min: null, stress_avg: null, hrv_overnight_avg: 48 })
  })

  it('adds no row for the sleep entry without a calendarDate', () => {
    expect(mapDailyRows(USER, src, PULLED)).toHaveLength(4)
  })

  it('turns -1 and -2 sentinels into null', () => {
    const s: Endpoints = {
      summaries: { data: [{ calendarDate: '2026-12-18', heartRate: { restingValue: -1 }, bodyBattery: { minValue: -2, maxValue: 70 } }] },
      sleep: [],
      hrv: { hrvSummaries: [] },
      stress: [{ calendarDate: '2026-12-18', values: { overallStressLevel: -1 } }],
    }
    expect(rowFor('2026-12-18', s)).toMatchObject({ resting_hr: null, body_battery_min: null, body_battery_max: 70, stress_avg: null })
  })

  it('gives resting_hr null when an entry has no heartRate', () => {
    const s: Endpoints = { ...src, summaries: { data: [{ calendarDate: '2026-12-18' }] } }
    expect(rowFor('2026-12-18', s).resting_hr).toBeNull()
  })

  it('throws GarminShapeError when summaries is not { data: [...] }', () => {
    const bad: Endpoints = { ...src, summaries: [] }
    expect(() => mapDailyRows(USER, bad, PULLED)).toThrow(GarminShapeError)
    try {
      mapDailyRows(USER, bad, PULLED)
    } catch (e) {
      expect((e as GarminShapeError).endpoint).toBe('summaries')
    }
  })

  it('names the endpoint for the other shapes too', () => {
    expect(() => mapDailyRows(USER, { ...src, hrv: [] }, PULLED)).toThrow(/hrv/)
    expect(() => mapDailyRows(USER, { ...src, sleep: {} }, PULLED)).toThrow(/sleep/)
    expect(() => mapDailyRows(USER, { ...src, stress: {} }, PULLED)).toThrow(/stress/)
  })
})

describe('mapActivity', () => {
  it('maps the first fixture activity', () => {
    const a = mapActivity(USER, activities[0], PULLED)
    expect(a).toMatchObject({
      user_id: USER,
      garmin_id: 1000,
      type_key: 'strength_training',
      name: 'Strength',
      start_gmt: '2026-12-19T09:28:52Z',
      start_local: '2026-12-19T09:28:52',
      duration_s: 2700,
      distance_m: null,
      avg_hr: 110,
      max_hr: 150,
      calories: 300,
      training_load: 20.5,
      aerobic_effect: 2.1,
      anaerobic_effect: 0.4,
      active_sets: 15,
      hr_zones_s: [500, 500, 500, 500, 500],
      pulled_at: PULLED,
    })
    expect(a.raw).toBe(activities[0])
  })

  it('rounds heart rate and calories, keeps real distance', () => {
    const a = mapActivity(USER, { ...activities[0], averageHR: 110.6, maxHR: 150.4, calories: 299.5, distance: 5200.5 }, PULLED)
    expect(a).toMatchObject({ avg_hr: 111, max_hr: 150, calories: 300, distance_m: 5200.5 })
  })

  it('gives hr_zones_s null when every zone is missing', () => {
    const { hrTimeInZone_1, hrTimeInZone_2, hrTimeInZone_3, hrTimeInZone_4, hrTimeInZone_5, ...rest } = activities[0]
    void [hrTimeInZone_1, hrTimeInZone_2, hrTimeInZone_3, hrTimeInZone_4, hrTimeInZone_5]
    expect(mapActivity(USER, rest, PULLED).hr_zones_s).toBeNull()
  })

  it('keeps a missing zone as null inside the array', () => {
    const { hrTimeInZone_4, hrTimeInZone_5, ...rest } = activities[0]
    void [hrTimeInZone_4, hrTimeInZone_5]
    expect(mapActivity(USER, rest, PULLED).hr_zones_s).toEqual([500, 500, 500, null, null])
  })

  it('throws GarminShapeError for a timestamp in another format', () => {
    expect(() => mapActivity(USER, { ...activities[0], startTimeGMT: '2026-12-19T09:28:52Z' }, PULLED)).toThrow(GarminShapeError)
    expect(() => mapActivity(USER, { ...activities[0], startTimeLocal: '19/12/2026 09:28' }, PULLED)).toThrow(GarminShapeError)
  })

  it('throws GarminShapeError for an unexpected shape', () => {
    expect(() => mapActivity(USER, { activityId: 'x' }, PULLED)).toThrow(GarminShapeError)
  })
})
