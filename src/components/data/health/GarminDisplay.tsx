'use client'

import { durationText } from '@/lib/garmin/text'
import type { GarminDailyRow } from '@/lib/garmin/types'

export type LastRun = {
  finished_at: string | null
  status: string | null
  runner: string
  failed_step: string | null
}
type Vo2 = { measured_on: string; modality: string; vo2_max: number }

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')
const NONE = '–'

/** Local time of the browser, e.g. "Sun 20 Dec, 09:31". */
export function pullTime(iso: string): string {
  const d = new Date(iso)
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function lastPullLine(run: LastRun): string {
  const when = run.finished_at ? pullTime(run.finished_at) : 'not finished'
  const how =
    run.status === 'ok' ? 'ok'
    : run.status === 'rate_limited' ? 'rate limited'
    : run.status === 'failed' ? `failed at ${run.failed_step ?? 'unknown'}`
    : 'no result'
  const from = run.runner === 'mac' ? 'your Mac' : 'Vercel'
  return `Last pull: ${when}, ${how}, from ${from}`
}

const num = (v: number | null) => (v == null ? NONE : String(v))

export function GarminDisplay({ lastRun, dailies, vo2 }: { lastRun: LastRun | null; dailies: GarminDailyRow[]; vo2: Vo2[] }) {
  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-space-grotesk">Garmin</h1>
      <p className="text-sm text-neutral-400">Your Mac pulls Garmin every 3 hours, at 09:30 and when it wakes.</p>
      {lastRun && <p className="text-xs text-neutral-500">{lastPullLine(lastRun)}</p>}
      {dailies.length === 0 ? (
        <p className="text-sm text-neutral-500">No Garmin days yet.</p>
      ) : (
        <table className="w-full text-xs">
          <thead><tr className="text-neutral-500">
            <th className="text-left py-1">Date</th><th>Sleep</th><th>Sleep score</th><th>HRV</th>
            <th>Resting HR</th><th>Body battery high</th><th>Stress</th><th>Steps</th>
          </tr></thead>
          <tbody>
            {dailies.map(d => (
              <tr key={d.date} className="border-t border-neutral-900">
                <td className="py-1">{d.date}</td>
                <td className="text-center">{d.sleep_total_min == null ? NONE : durationText(d.sleep_total_min)}</td>
                <td className="text-center">{num(d.sleep_score)}</td>
                <td className="text-center">{num(d.hrv_overnight_avg)}</td>
                <td className="text-center">{num(d.resting_hr)}</td>
                <td className="text-center">{num(d.body_battery_max)}</td>
                <td className="text-center">{num(d.stress_avg)}</td>
                <td className="text-center">{num(d.steps)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {vo2.length > 0 && (
        <section>
          <h2 className="text-sm text-neutral-400 mb-2">VO2 Max trend</h2>
          {vo2.map(v => (
            <div key={v.measured_on} className="text-xs text-neutral-500">
              {v.measured_on} · {v.modality} · {v.vo2_max}
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
