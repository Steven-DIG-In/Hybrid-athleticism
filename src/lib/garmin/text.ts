import { addDays, mondayOf, utcDay } from '@/lib/train/dates'
import type { GarminActivityRow, GarminDailyRow } from './types'

const NO_READING = 'No reading'
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

export function durationText(min: number): string {
  const total = Math.round(min)
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

export type Tile = { title: string; value: string; detail: string[] }

const missing = (title: string): Tile => ({ title, value: NO_READING, detail: [] })

const HRV_WORDS: Record<string, string> = {
  BALANCED: 'Balanced',
  LOW: 'Low',
  UNBALANCED: 'Unbalanced',
  POOR: 'Poor',
}

export function readinessTiles(today: string, rows: GarminDailyRow[]): Tile[] {
  const row = rows.find((r) => r.date === today)

  const sleep = ((): Tile => {
    const total = row?.sleep_total_min
    if (total == null) return missing('Sleep')
    const detail: string[] = []
    if (row!.sleep_score != null) detail.push(`Score ${row!.sleep_score}`)
    const need = row!.sleep_need_min
    if (need != null) {
      detail.push(
        total >= need
          ? `Met your need of ${durationText(need)}`
          : `${durationText(need - total)} short of your need of ${durationText(need)}`,
      )
    }
    return { title: 'Sleep', value: durationText(total), detail }
  })()

  const hrv = ((): Tile => {
    const avg = row?.hrv_overnight_avg
    if (avg == null) return missing('HRV')
    const detail: string[] = []
    const word = HRV_WORDS[row!.hrv_morning_status ?? '']
    if (word) detail.push(word)
    const { hrv_baseline_low: low, hrv_baseline_high: high } = row!
    if (low != null && high != null) detail.push(`Your balanced range ${low} to ${high} ms`)
    return { title: 'HRV', value: `${Math.round(avg)} ms`, detail }
  })()

  const battery = ((): Tile => {
    const max = row?.body_battery_max
    if (max == null) return missing('Body battery')
    const detail = ['Highest today']
    if (row!.body_battery_latest != null) detail.push(`Latest ${row!.body_battery_latest}`)
    return { title: 'Body battery', value: `${max}`, detail }
  })()

  const resting = ((): Tile => {
    const hr = row?.resting_hr
    if (hr == null) return missing('Resting heart rate')
    const earlier: number[] = []
    for (let i = 1; i <= 7; i++) {
      const v = rows.find((r) => r.date === addDays(today, -i))?.resting_hr
      if (v != null) earlier.push(v)
    }
    const detail: string[] = []
    if (earlier.length > 0) {
      const avg = Math.round(earlier.reduce((a, b) => a + b, 0) / earlier.length)
      const d = hr - avg
      detail.push(
        d === 0
          ? 'Same as your 7-day average'
          : `${Math.abs(d)} ${d > 0 ? 'above' : 'below'} your 7-day average of ${avg}`,
      )
    }
    return { title: 'Resting heart rate', value: `${hr} bpm`, detail }
  })()

  return [sleep, hrv, battery, resting]
}

const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** Local time of the machine it runs on, e.g. "Sun 20 Dec, 09:31". */
export const stampText = (d: Date): string => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${clock(d)}`
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

export function updatedLine(lastOkAt: Date | null, now: Date): string | null {
  if (!lastOkAt) return null
  if (now.getTime() - lastOkAt.getTime() < 24 * 3_600_000) {
    if (sameDay(lastOkAt, now)) return `From Garmin, updated ${clock(lastOkAt)}`
    return `From Garmin, updated yesterday ${clock(lastOkAt)}`
  }
  return `Garmin has not updated since ${stampText(lastOkAt)}. It updates when your Mac is on.`
}

const RUNNING = new Set(['running', 'treadmill_running', 'trail_running', 'track_running'])
const KINDS: Record<string, string> = {
  strength_training: 'Strength',
  indoor_rowing: 'Rowing',
  rowing: 'Rowing',
  lap_swimming: 'Swimming',
  open_water_swimming: 'Swimming',
  cycling: 'Cycling',
  indoor_cycling: 'Cycling',
  walking: 'Walking',
}

export function kindLabel(typeKey: string): string {
  if (RUNNING.has(typeKey)) return 'Running'
  if (KINDS[typeKey]) return KINDS[typeKey]
  const spaced = typeKey.replace(/_/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export type WeekActivity = Pick<
  GarminActivityRow,
  'type_key' | 'start_local' | 'duration_s' | 'avg_hr' | 'training_load'
> & { id: string; session: { workoutId: string; name: string } | null }

type WeekItem = {
  id: string
  day: string
  kind: string
  time: string
  duration: string
  hr: string | null
  load: string | null
  session: { workoutId: string; name: string } | null
}

export function weekList(today: string, acts: WeekActivity[]): { items: WeekItem[]; total: string } {
  const monday = mondayOf(today)
  const inWeek = acts
    .filter((a) => {
      const date = a.start_local.slice(0, 10)
      return date >= monday && date <= today
    })
    .sort((a, b) => (a.start_local < b.start_local ? 1 : a.start_local > b.start_local ? -1 : 0))

  const items = inWeek.map((a): WeekItem => {
    const date = a.start_local.slice(0, 10)
    const weekday = DAYS[new Date(utcDay(date)).getUTCDay()]
    return {
      id: a.id,
      day: `${weekday} ${Number(date.slice(8, 10))}`,
      kind: kindLabel(a.type_key),
      time: a.start_local.slice(11, 16),
      duration: durationText(a.duration_s / 60),
      hr: a.avg_hr != null ? `${Math.round(a.avg_hr)} bpm` : null,
      load: a.training_load != null ? `load ${Math.round(a.training_load)}` : null,
      session: a.session,
    }
  })

  if (inWeek.length === 0) return { items, total: 'Nothing from Garmin this week yet.' }
  const seconds = inWeek.reduce((sum, a) => sum + a.duration_s, 0)
  const loads = inWeek.filter((a) => a.training_load != null)
  const load = loads.reduce((sum, a) => sum + (a.training_load as number), 0)
  const loadPart = loads.length > 0 ? `, load ${Math.round(load)}` : ''
  return { items, total: `This week: ${durationText(seconds / 60)}${loadPart}` }
}

export function sessionLines(
  a: Pick<
    GarminActivityRow,
    'duration_s' | 'avg_hr' | 'max_hr' | 'calories' | 'training_load' | 'aerobic_effect' | 'anaerobic_effect' | 'active_sets'
  >,
): string[] {
  const lines: string[] = []
  const hr: string[] = []
  if (a.avg_hr != null) hr.push(`average ${Math.round(a.avg_hr)} bpm`)
  if (a.max_hr != null) hr.push(`highest ${Math.round(a.max_hr)} bpm`)
  const time = durationText(a.duration_s / 60)
  lines.push(hr.length > 0 ? `${time} · ${hr.join(', ')}` : time)
  if (a.calories != null) lines.push(`${Math.round(a.calories)} calories`)
  if (a.training_load != null) lines.push(`Training load ${Math.round(a.training_load)}`)
  const fx: string[] = []
  if (a.aerobic_effect != null) fx.push(`aerobic ${a.aerobic_effect.toFixed(1)}`)
  if (a.anaerobic_effect != null) fx.push(`anaerobic ${a.anaerobic_effect.toFixed(1)}`)
  if (fx.length > 0) lines.push(`Training effect: ${fx.join(', ')}`)
  if (a.active_sets != null && a.active_sets > 0) lines.push(`Garmin counted ${a.active_sets} sets`)
  return lines
}
