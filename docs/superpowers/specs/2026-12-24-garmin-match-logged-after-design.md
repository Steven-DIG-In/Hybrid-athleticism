# Garmin match for sessions logged afterwards — short design

**Date:** 2026-12-24 · **Status:** approved by Steven 2026-12-24 · **Size:** small change

## Why

On 2026-12-23 Steven rowed the Pete Plan steady session (12 km, 54:00) and logged it afterwards:
Start and Finish were 30 seconds apart (16:58:42 to 16:59:12 GMT). The Garmin activity began
about 55 minutes before Start. Matching only accepts an activity that starts between 30 minutes
before Start and Finish, so the row gets no Garmin data.

He wants each session's Garmin load, heart rate and effect captured now, because volume and load
will later be looked at together ("like the Garmin load dashboard"). He has not decided what that
screen shows. Capture is the job today; the screen is a roadmap entry.

## Goals

- A session logged after the workout, the same day, gets its Garmin activity.
- The 2026-12-23 row attaches on the first pull after this ships.

## Non-goals

- No volume or load screen. Roadmap entry only (`docs/superpowers/future-releases.md`).
- No change to how programs run. Nothing in `src/lib/train` reads Garmin (guard test stays).
- No change to the steady-row result: distance and time are already saved in `cardio_logs`.

## Anti-goals

- An activity attached to the wrong session. One activity attaches once and is never re-matched.

## Approaches

1. **Same-day rule (picked).** Keep today's rule. Add: a same-kind activity whose local date is
   the session's day, and which started no later than the session's Finish, also matches.
   Closest start wins, as now. Covers logging straight after or that evening.
2. Widen the 30 minutes to a few hours. Simpler, but still misses a row logged that evening, and
   any number of hours is arbitrary.
3. Let him pick the activity by hand. More screen for a problem a rule solves.

Steven approved approach 1.

## Design

- **Session day** is the workout's `completed_date` (falling back to `scheduled_date`): the day he
  says he did it. **Activity day** is the first 10 characters of `start_local`.
- `matchActivities` (pure, `src/lib/garmin/match.ts`): `MatchActivity` gains `startLocal`,
  `MatchSession` gains optional `day`. A pair fits when the kinds agree and either
  - today's rule holds (start between Start − 30 min and Finish, Finish capped at Start + 4 h), or
  - `day` is set, the activity's local date equals it, and the activity started no later than the
    capped Finish.
- Order of preference is unchanged: smallest gap between activity start and Start, then earlier
  session, then earlier activity. Each activity and each session is used once.
- `matchWindow` (`src/lib/garmin/pull.ts`) also selects `start_local`, and reads
  `completed_date, scheduled_date` from `workouts` for the open sessions.

**My calls, not Steven's:** "ended before you pressed Start" became "started no later than
Finish", which also covers pressing Start halfway through a workout and needs no duration maths.
A workout that crosses midnight and is logged the next day still relies on the 30-minute rule.

## Found while building (2026-12-24, my call)

The real 2026-12-23 data holds two Garmin activities for the one row: `12000m row` from the Concept2
monitor (15:14:28, 12,000 m, power, load 155.0) and `Indoor Rowing` from the watch (15:16:04, no
distance, load 153.8). The same pair exists for 2026-12-21. "Closest start wins" would have picked
the watch's copy, the one without the distance.

- Same-kind activities starting within 5 minutes of the first are one workout. The one with a
  distance stands for it, else the earliest.
- Once one of a pair is on a session, the other is never matched. The puller therefore hands the
  matcher matched activities too, marked `taken`.
- The unmatched twin stays in `garmin_activities`. A future load total must count one per workout.

## Checks

- Unit tests for the new rule, including: 55 minutes before Start on the same day matches; the
  day before does not; a different kind does not; a live session keeps its own activity when a
  logged-after session shares the day.
- After deploy: the 2026-12-23 row (`b18b9cd4…`) has a `garmin_activities` row pointing at it.
