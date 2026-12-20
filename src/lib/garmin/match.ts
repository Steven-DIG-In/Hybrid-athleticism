import type { Domain } from '@/lib/train/format'

const MIN = 60_000
// Garmin can start recording a little before the athlete taps Start in the app.
const LEAD_MS = 30 * MIN
// A session left open for days must not claim an activity from days later.
const MAX_SESSION_MS = 4 * 60 * MIN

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

export type MatchActivity = { id: string; startGmt: string; typeKey: string }
export type MatchSession = { workoutId: string; startedAt: string; finishedAt: string; domain: Domain }

export function matchActivities(
  activities: MatchActivity[],
  sessions: MatchSession[],
): { activityId: string; workoutId: string }[] {
  const acts = activities
    .map((a) => ({ id: a.id, start: Date.parse(a.startGmt), domain: activityDomain(a.typeKey) }))
    .filter((a) => a.domain !== null && !Number.isNaN(a.start))
  const sess = sessions
    .map((s) => ({ ...s, from: Date.parse(s.startedAt), finish: Date.parse(s.finishedAt) }))
    .filter((s) => !Number.isNaN(s.from) && !Number.isNaN(s.finish))
    .map((s) => ({ ...s, to: Math.min(s.finish, s.from + MAX_SESSION_MS) }))

  // Every fitting pair, closest start first, so an activity in two windows goes to the
  // closer session and a session takes its closest activity. Ties: earlier session, then earlier activity.
  const pairs: { activityId: string; workoutId: string; gap: number; from: number; start: number }[] = []
  for (const s of sess) {
    for (const a of acts) {
      if (a.domain !== s.domain || a.start < s.from - LEAD_MS || a.start > s.to) continue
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
