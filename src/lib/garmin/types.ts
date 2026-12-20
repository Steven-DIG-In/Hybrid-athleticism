import type { Json } from '../types/database.types'

export type GarminDailyRow = {
  user_id: string
  date: string
  sleep_total_min: number | null
  sleep_deep_min: number | null
  sleep_rem_min: number | null
  sleep_light_min: number | null
  sleep_awake_min: number | null
  sleep_score: number | null
  sleep_need_min: number | null
  hrv_overnight_avg: number | null
  hrv_morning_status: string | null
  hrv_weekly_avg: number | null
  hrv_baseline_low: number | null
  hrv_baseline_high: number | null
  resting_hr: number | null
  body_battery_start: number | null
  body_battery_end: number | null
  body_battery_min: number | null
  body_battery_max: number | null
  body_battery_latest: number | null
  stress_avg: number | null
  steps: number | null
  active_kcal: number | null
  pulled_at: string
}

// workout_id is set by the matcher, never by the mapper.
export type GarminActivityRow = {
  user_id: string
  garmin_id: number
  type_key: string
  name: string | null
  start_gmt: string
  start_local: string
  duration_s: number
  distance_m: number | null
  avg_hr: number | null
  max_hr: number | null
  calories: number | null
  training_load: number | null
  aerobic_effect: number | null
  anaerobic_effect: number | null
  hr_zones_s: (number | null)[] | null
  active_sets: number | null
  raw: Json
  pulled_at: string
}

// Raw JSON bodies as fetched, before any shape check.
export type Endpoints = { summaries: unknown; sleep: unknown; hrv: unknown; stress: unknown }
