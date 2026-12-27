import type { Domain } from '@/lib/train/format'

const MIN = 60_000
// Garmin can start recording a little before the athlete taps Start in the app.
const LEAD_MS = 30 * MIN
// A session left open for days must not claim an activity from days later.
const MAX_SESSION_MS = 4 * 60 * MIN

// One workout can reach Garmin twice, from the rowing machine and from the watch, starting about a minute apart.
const TWIN_MS = 5 * MIN

const DOMAINS: Record<string, Domain> = {
  strength_training: 'strength',
  indoor_rowing: 'rower',
  rowing: 'rower',
  running: 'run',
  treadmill_running: 'run',
  trail_running: 'run',
  track_running: 'run',
}

export const activityDomain = (typeKey: string): Domain | null => DOMAINS[typeKey] ?? null

/**
 * `startLocal` is Garmin's local start, `YYYY-MM-DDTHH:MM:SS`. `taken` marks an activity already on a session:
 * it is never matched again, and it keeps its twin from being matched.
 */
export type MatchActivity = {
  id: string
  startGmt: string
  typeKey: string
  startLocal?: string | null
  distanceM?: number | null
  taken?: boolean
}
/** `day` is the date he says he did the session, `YYYY-MM-DD`. */
export type MatchSession = { workoutId: string; startedAt: string; finishedAt: string; domain: Domain; day?: string | null }

type Act = { id: string; start: number; day: string | undefined; domain: Domain | null; hasDistance: boolean; taken: boolean }

/**
 * Same-kind activities starting within 5 minutes of the first are one workout. The one with a distance
 * stands for it (the machine's record), else the earliest. A workout already on a session offers nothing.
 */
function onePerWorkout(acts: Act[]): Act[] {
  const groups: Act[][] = []
  for (const a of [...acts].sort((x, y) => x.start - y.start)) {
    const group = groups.find((g) => g[0].domain === a.domain && a.start - g[0].start <= TWIN_MS)
    if (group) group.push(a)
    else groups.push([a])
  }
  return groups.flatMap((g) => (g.some((a) => a.taken) ? [] : [g.find((a) => a.hasDistance) ?? g[0]]))
}

/**
 * An activity fits a session of its kind when it started between 30 minutes before Start and Finish,
 * or, for a session logged after the workout, when it started earlier on the session's own day.
 */
export function matchActivities(
  activities: MatchActivity[],
  sessions: MatchSession[],
): { activityId: string; workoutId: string }[] {
  const acts = onePerWorkout(
    activities
      .map((a) => ({
        id: a.id,
        start: Date.parse(a.startGmt),
        day: a.startLocal?.slice(0, 10),
        domain: activityDomain(a.typeKey),
        hasDistance: a.distanceM != null,
        taken: a.taken === true,
      }))
      .filter((a) => a.domain !== null && !Number.isNaN(a.start)),
  )
  const sess = sessions
    .map((s) => ({ ...s, from: Date.parse(s.startedAt), finish: Date.parse(s.finishedAt) }))
    .filter((s) => !Number.isNaN(s.from) && !Number.isNaN(s.finish))
    .map((s) => ({ ...s, to: Math.min(s.finish, s.from + MAX_SESSION_MS) }))

  // Every fitting pair, closest start first, so an activity in two windows goes to the
  // closer session and a session takes its closest activity. Ties: earlier session, then earlier activity.
  const pairs: { activityId: string; workoutId: string; gap: number; from: number; start: number }[] = []
  for (const s of sess) {
    for (const a of acts) {
      if (a.domain !== s.domain || a.start > s.to) continue
      const sameDay = Boolean(s.day) && a.day === s.day
      if (a.start < s.from - LEAD_MS && !sameDay) continue
      pairs.push({ activityId: a.id, workoutId: s.workoutId, gap: Math.abs(a.start - s.from), from: s.from, start: a.start })
    }
  }
  pairs.sort((x, y) => x.gap - y.gap || x.from - y.from || x.start - y.start)

  const usedActivities = new Set<string>()
  const usedSessions = new Set<string>()
  const out: { activityId: string; workoutId: string }[] = []
  for (const p of pairs) {
    if (usedActivities.has(p.activityId) || usedSessions.has(p.workoutId)) continue
    usedActivities.add(p.activityId)
    usedSessions.add(p.workoutId)
    out.push({ activityId: p.activityId, workoutId: p.workoutId })
  }
  return out
}
