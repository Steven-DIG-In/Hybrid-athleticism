import { describe, it, expect } from 'vitest'
import { stampText, durationText, readinessTiles, updatedLine, kindLabel, weekList, sessionLines, type WeekActivity } from '../text'
import type { GarminDailyRow } from '../types'

const row = (date: string, o: Partial<GarminDailyRow> = {}): GarminDailyRow => ({
  user_id: 'u', date,
  sleep_total_min: null, sleep_deep_min: null, sleep_rem_min: null, sleep_light_min: null, sleep_awake_min: null,
  sleep_score: null, sleep_need_min: null, hrv_overnight_avg: null, hrv_morning_status: null, hrv_weekly_avg: null,
  hrv_baseline_low: null, hrv_baseline_high: null, resting_hr: null, body_battery_start: null, body_battery_end: null,
  body_battery_min: null, body_battery_max: null, body_battery_latest: null, stress_avg: null, steps: null,
  active_kcal: null, pulled_at: '2026-12-20T07:00:00Z', ...o,
})

describe('durationText', () => {
  it('formats', () => {
    expect(durationText(440)).toBe('7 h 20 min')
    expect(durationText(420)).toBe('7 h')
    expect(durationText(45)).toBe('45 min')
  })
})

describe('readinessTiles', () => {
  const today = '2026-12-20'
  it('full day', () => {
    const rows = [
      row(today, {
        sleep_total_min: 440, sleep_score: 82, sleep_need_min: 480,
        hrv_overnight_avg: 55.6, hrv_morning_status: 'BALANCED', hrv_baseline_low: 48, hrv_baseline_high: 62,
        body_battery_max: 88, body_battery_latest: 64, resting_hr: 55,
      }),
      row('2026-12-19', { resting_hr: 52 }),
      row('2026-12-18', { resting_hr: 51 }),
      row('2026-12-10', { resting_hr: 99 }), // outside the 7 days
    ]
    expect(readinessTiles(today, rows)).toEqual([
      { title: 'Sleep', value: '7 h 20 min', detail: ['Score 82', '40 min short of your need of 8 h'] },
      { title: 'HRV', value: '56 ms', detail: ['Balanced', 'Your balanced range 48 to 62 ms'] },
      { title: 'Body battery', value: '88', detail: ['Highest today', 'Latest 64'] },
      { title: 'Resting heart rate', value: '55 bpm', detail: ['3 above your 7-day average of 52'] },
    ])
  })
  it('met need, below average, same, unknown status', () => {
    const t = readinessTiles(today, [
      row(today, { sleep_total_min: 500, sleep_need_min: 480, hrv_overnight_avg: 40, hrv_morning_status: 'WEIRD', resting_hr: 50 }),
      row('2026-12-19', { resting_hr: 54 }),
    ])
    expect(t[0].detail).toEqual(['Met your need of 8 h'])
    expect(t[1].detail).toEqual([])
    expect(t[3].detail).toEqual(['4 below your 7-day average of 54'])
    const same = readinessTiles(today, [row(today, { resting_hr: 54 }), row('2026-12-19', { resting_hr: 54 })])
    expect(same[3].detail).toEqual(['Same as your 7-day average'])
  })
  it('resting heart rate with no earlier value has no detail', () => {
    expect(readinessTiles(today, [row(today, { resting_hr: 55 })])[3].detail).toEqual([])
  })
  it('a night without the watch', () => {
    const t = readinessTiles(today, [row(today, { body_battery_max: 70, resting_hr: 55 })])
    expect(t.map((x) => x.value)).toEqual(['No reading', 'No reading', '70', '55 bpm'])
    expect(t[0].detail).toEqual([])
  })
  it('no row today', () => {
    expect(readinessTiles(today, []).map((x) => x.value)).toEqual(Array(4).fill('No reading'))
  })
})

describe('updatedLine', () => {
  const now = new Date(2026, 11, 20, 10, 0)
  it('never', () => expect(updatedLine(null, now)).toBeNull())
  it('same day', () => expect(updatedLine(new Date(2026, 11, 20, 9, 31), now)).toBe('From Garmin, updated 09:31'))
  it('yesterday', () => expect(updatedLine(new Date(2026, 11, 19, 21, 10), now)).toBe('From Garmin, updated yesterday 21:10'))
  it('older', () =>
    expect(updatedLine(new Date(2026, 11, 19, 9, 10), now)).toBe(
      'Garmin has not updated since Sat 19 Dec, 09:10. It updates when your Mac is on.',
    ))
})

describe('kindLabel', () => {
  it('maps', () => {
    expect(kindLabel('strength_training')).toBe('Strength')
    expect(kindLabel('rowing')).toBe('Rowing')
    expect(kindLabel('trail_running')).toBe('Running')
    expect(kindLabel('open_water_swimming')).toBe('Swimming')
    expect(kindLabel('indoor_cycling')).toBe('Cycling')
    expect(kindLabel('walking')).toBe('Walking')
    expect(kindLabel('hot_yoga')).toBe('Hot yoga')
  })
})

describe('weekList', () => {
  const a = (id: string, start_local: string, o: Partial<WeekActivity> = {}): WeekActivity => ({
    id, type_key: 'strength_training', start_local, duration_s: 2700, avg_hr: 103.4, training_load: 11.2, session: null, ...o,
  })
  it('keeps Monday, drops last Sunday, newest first', () => {
    const r = weekList('2026-12-17', [
      a('sun', '2026-12-13T10:00:00'),
      a('mon', '2026-12-14T16:50:00', { duration_s: 5400, training_load: 30 }),
      a('wed', '2026-12-16T07:05:00', { session: { workoutId: 'w', name: 'Day A' } }),
    ])
    expect(r.items.map((i) => i.id)).toEqual(['wed', 'mon'])
    expect(r.items[1]).toEqual({
      id: 'mon', day: 'Mon 14', kind: 'Strength', time: '16:50', duration: '1 h 30 min', hr: '103 bpm', load: 'load 30', session: null,
    })
    expect(r.items[0].session).toEqual({ workoutId: 'w', name: 'Day A' })
    expect(r.total).toBe('This week: 2 h 15 min, load 41')
  })
  it('empty week and null values', () => {
    expect(weekList('2026-12-17', []).total).toBe('Nothing from Garmin this week yet.')
    const r = weekList('2026-12-17', [a('x', '2026-12-15T08:00:00', { avg_hr: null, training_load: null })])
    expect(r.items[0].hr).toBeNull()
    expect(r.items[0].load).toBeNull()
    expect(r.total).toBe('This week: 45 min')
  })
})

describe('sessionLines', () => {
  it('all values', () => {
    expect(
      sessionLines({ duration_s: 2880, avg_hr: 116, max_hr: 149, calories: 340, training_load: 25, aerobic_effect: 2, anaerobic_effect: 0.2, active_sets: 15 }),
    ).toEqual([
      '48 min · average 116 bpm, highest 149 bpm',
      '340 calories',
      'Training load 25',
      'Training effect: aerobic 2.0, anaerobic 0.2',
      'Garmin counted 15 sets',
    ])
  })
  it('drops what is missing', () => {
    expect(
      sessionLines({ duration_s: 2880, avg_hr: null, max_hr: 149, calories: null, training_load: null, aerobic_effect: null, anaerobic_effect: null, active_sets: 0 }),
    ).toEqual(['48 min · highest 149 bpm'])
    expect(
      sessionLines({ duration_s: 2880, avg_hr: null, max_hr: null, calories: null, training_load: null, aerobic_effect: null, anaerobic_effect: null, active_sets: null }),
    ).toEqual(['48 min'])
  })
})

describe('stampText', () => {
  it('weekday, day, month, local time', () => expect(stampText(new Date(2026, 11, 20, 9, 31))).toBe('Sun 20 Dec, 09:31'))
})
