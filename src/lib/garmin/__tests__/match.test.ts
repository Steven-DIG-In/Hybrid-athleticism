import { describe, it, expect } from 'vitest'
import { activityDomain, matchActivities, type MatchActivity, type MatchSession } from '../match'

const session = (
  workoutId: string, startedAt: string, finishedAt: string, domain: MatchSession['domain'] = 'strength', day: string | null = null,
): MatchSession => ({ workoutId, startedAt, finishedAt, domain, day })
const act = (id: string, startGmt: string, typeKey = 'strength_training'): MatchActivity => ({ id, startGmt, typeKey })

const S = session('w1', '2026-12-17T19:21:50Z', '2026-12-17T20:27:03Z')
// Logged after the workout: Start and Finish 30 seconds apart, the row itself earlier that day.
const ROW = session('row', '2026-12-23T16:58:42Z', '2026-12-23T16:59:12Z', 'rower', '2026-12-23')
const SECOND = session('second', '2026-12-23T18:00:00Z', '2026-12-23T18:00:20Z', 'rower', '2026-12-23')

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

describe('matchActivities — logged afterwards', () => {
  const rowed = (id: string, gmt: string, startLocal: string | null = gmt.slice(0, 19), typeKey = 'indoor_rowing'): MatchActivity => ({
    id, startGmt: gmt, typeKey, startLocal,
  })

  it('matches the 23 Dec row, started 55 minutes before Start', () => {
    expect(matchActivities([rowed('a', '2026-12-23T16:04:00Z')], [ROW])).toEqual([{ activityId: 'a', workoutId: 'row' }])
  })
  it('needs the session day', () => {
    expect(matchActivities([rowed('a', '2026-12-23T16:04:00Z')], [{ ...ROW, day: null }])).toEqual([])
  })
  it('does not match the day before', () => {
    expect(matchActivities([rowed('a', '2026-12-22T16:04:00Z')], [ROW])).toEqual([])
  })
  it('does not match another kind on the same day', () => {
    expect(matchActivities([rowed('a', '2026-12-23T16:04:00Z', '2026-12-23T16:04:00', 'strength_training')], [ROW])).toEqual([])
  })
  it('does not match an activity started after the finish', () => {
    expect(matchActivities([rowed('a', '2026-12-23T17:30:00Z')], [ROW])).toEqual([])
  })
  it('does not match without a local start', () => {
    expect(matchActivities([rowed('a', '2026-12-23T16:04:00Z', null)], [ROW])).toEqual([])
  })
  it('a live session and a logged-after one on the same day each keep their own', () => {
    const live = session('live', '2026-12-23T10:00:00Z', '2026-12-23T11:00:00Z', 'rower', '2026-12-23')
    const acts = [rowed('pm', '2026-12-23T16:04:00Z'), rowed('am', '2026-12-23T10:02:00Z')]
    expect(matchActivities(acts, [ROW, live])).toEqual([
      { activityId: 'am', workoutId: 'live' },
      { activityId: 'pm', workoutId: 'row' },
    ])
  })
  it('leaves a leftover from an earlier day alone', () => {
    expect(matchActivities([rowed('dup', '2026-12-21T17:00:30Z')], [ROW])).toEqual([])
  })
  it('a session left open for days still stops at the 4 hour cap', () => {
    const left = session('w9', '2026-12-17T19:21:50Z', '2026-12-20T19:21:50Z', 'strength', '2026-12-17')
    const late: MatchActivity = { id: 'a', startGmt: '2026-12-17T23:30:00Z', typeKey: 'strength_training', startLocal: '2026-12-17T23:30:00' }
    expect(matchActivities([late], [left])).toEqual([])
  })
})

describe('matchActivities — two activities for one workout', () => {
  // A row lands on Garmin twice: once from the Concept2 monitor (distance, power) and once from the watch.
  const c2: MatchActivity = { id: 'c2', startGmt: '2026-12-23T15:14:28Z', startLocal: '2026-12-23T15:14:28', typeKey: 'indoor_rowing', distanceM: 12000 }
  const watch: MatchActivity = { id: 'watch', startGmt: '2026-12-23T15:16:04Z', startLocal: '2026-12-23T15:16:04', typeKey: 'indoor_rowing', distanceM: null }

  it('takes the one with a distance, though the other started closer to Start', () => {
    expect(matchActivities([watch, c2], [ROW])).toEqual([{ activityId: 'c2', workoutId: 'row' }])
  })
  it('takes the one with a distance in a live session too', () => {
    const live = session('live', '2026-12-23T15:15:50Z', '2026-12-23T16:12:00Z', 'rower')
    expect(matchActivities([watch, c2], [live])).toEqual([{ activityId: 'c2', workoutId: 'live' }])
  })
  it('the other of the pair is not handed to a second session', () => {
    expect(matchActivities([watch, c2], [ROW, SECOND])).toEqual([{ activityId: 'c2', workoutId: 'row' }])
  })
  it('once one of the pair is on a session, the other is never matched', () => {
    expect(matchActivities([watch, { ...c2, taken: true }], [SECOND])).toEqual([])
  })
  it('with no distance on either, the earlier one stands for both', () => {
    expect(matchActivities([watch, { ...c2, distanceM: null }], [ROW])).toEqual([{ activityId: 'c2', workoutId: 'row' }])
  })
  it('activities more than 5 minutes apart are two workouts', () => {
    const later: MatchActivity = { ...watch, id: 'later', startGmt: '2026-12-23T15:19:29Z', startLocal: '2026-12-23T15:19:29' }
    expect(matchActivities([later, c2], [ROW, SECOND])).toHaveLength(2)
  })
  it('a rowing and a strength activity a minute apart are two workouts', () => {
    const lift: MatchActivity = { id: 'lift', startGmt: '2026-12-23T15:15:00Z', startLocal: '2026-12-23T15:15:00', typeKey: 'strength_training' }
    const lifted = session('lifted', '2026-12-23T15:10:00Z', '2026-12-23T16:00:00Z', 'strength', '2026-12-23')
    expect(matchActivities([lift, c2], [ROW, lifted])).toHaveLength(2)
  })
})
