import { describe, it, expect } from 'vitest'
import { activityDomain, matchActivities, type MatchActivity, type MatchSession } from '../match'

const session = (workoutId: string, startedAt: string, finishedAt: string, domain: MatchSession['domain'] = 'strength'): MatchSession => ({
  workoutId, startedAt, finishedAt, domain,
})
const act = (id: string, startGmt: string, typeKey = 'strength_training'): MatchActivity => ({ id, startGmt, typeKey })

const S = session('w1', '2026-12-17T19:21:50Z', '2026-12-17T20:27:03Z')

describe('activityDomain', () => {
  it('maps the known kinds and nothing else', () => {
    expect(activityDomain('strength_training')).toBe('strength')
    expect(activityDomain('indoor_rowing')).toBe('rower')
    expect(activityDomain('rowing')).toBe('rower')
    for (const k of ['running', 'treadmill_running', 'trail_running', 'track_running']) expect(activityDomain(k)).toBe('run')
    expect(activityDomain('cycling')).toBeNull()
  })
})

describe('matchActivities', () => {
  it('does not match an activity 2 days in when the session was left open for 3', () => {
    const left = session('w9', '2026-12-17T19:21:50Z', '2026-12-20T19:21:50Z')
    expect(matchActivities([act('a', '2026-12-19T19:38:00Z')], [left])).toEqual([])
  })
  it('still matches within 4 hours of the start of a long-open session', () => {
    const left = session('w9', '2026-12-17T19:21:50Z', '2026-12-20T19:21:50Z')
    expect(matchActivities([act('a', '2026-12-17T23:20:00Z')], [left])).toHaveLength(1)
  })
  it('matches the 17 Dec case', () => {
    expect(matchActivities([act('a', '2026-12-17T19:38:00Z')], [S])).toEqual([{ activityId: 'a', workoutId: 'w1' }])
  })
  it('does not match 31 minutes before the start', () => {
    expect(matchActivities([act('a', '2026-12-17T18:50:50Z')], [S])).toEqual([])
  })
  it('matches exactly 30 minutes before the start', () => {
    expect(matchActivities([act('a', '2026-12-17T18:51:50Z')], [S])).toHaveLength(1)
  })
  it('does not match after the finish', () => {
    expect(matchActivities([act('a', '2026-12-17T20:27:04Z')], [S])).toEqual([])
  })
  it('does not match a rowing activity to a strength session', () => {
    expect(matchActivities([act('a', '2026-12-17T19:38:00Z', 'indoor_rowing')], [S])).toEqual([])
  })
  it('the closer start wins and the other stays free for a later session', () => {
    const later = session('w2', '2026-12-17T20:00:00Z', '2026-12-17T21:00:00Z')
    const acts = [act('far', '2026-12-17T19:50:00Z'), act('near', '2026-12-17T19:22:00Z')]
    expect(matchActivities(acts, [S, later])).toEqual([
      { activityId: 'near', workoutId: 'w1' },
      { activityId: 'far', workoutId: 'w2' },
    ])
  })
  it('one activity in two windows goes to the closer session', () => {
    const a = session('early', '2026-12-17T19:00:00Z', '2026-12-17T20:00:00Z')
    const b = session('late', '2026-12-17T19:35:00Z', '2026-12-17T20:30:00Z')
    expect(matchActivities([act('x', '2026-12-17T19:38:00Z')], [a, b])).toEqual([{ activityId: 'x', workoutId: 'late' }])
  })
})
