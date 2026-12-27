# Garmin match for sessions logged afterwards — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Train session logged after the workout, the same day, gets its Garmin activity.

**Architecture:** The pure matcher gains a second fitting rule (same kind, same local day, started no later than the capped Finish). The puller hands it the activity's local start and the workout's day. Nothing else changes.

**Tech Stack:** TypeScript, Vitest, supabase-js (fake client in tests).

**Spec:** `docs/superpowers/specs/2026-12-24-garmin-match-logged-after-design.md`

## Global Constraints

- Nothing in `src/lib/train` reads Garmin (guard test `src/lib/garmin/__tests__/isolation.test.ts` stays green).
- An activity attaches once and is never re-matched.
- Every supabase-js result has its `error` checked (`check(...)` in `pull.ts`).
- No commit unless Steven asks. No destructive tests against the live user.
- Gate: `npm test` and `npm run build`.

## Review Focus

- A session with no workout row or no dates: `day` is undefined and only the 30-minute rule applies.
- Two sessions of the same kind on one day, one live and one logged after: each keeps its own activity.
- A leftover duplicate activity from an earlier day (Garmin sometimes holds two for one row): never taken by a later day's session.
- A session left open for days: the 4-hour cap still bounds the same-day rule.
- A `start_local` that is missing or malformed: the same-day rule does not fit, the old rule still can.

---

### Task 1: Same-day rule in the matcher and the puller

**Files:**
- Modify: `src/lib/garmin/match.ts`
- Modify: `src/lib/garmin/pull.ts` (`matchWindow`)
- Test: `src/lib/garmin/__tests__/match.test.ts`, `src/lib/garmin/__tests__/pull.test.ts`
- Docs: `CLAUDE.md` (Garmin paragraph, the matching sentence), `docs/superpowers/future-releases.md` (new "Volume and load" entry)

**Interfaces:**
- `MatchActivity = { id: string; startGmt: string; typeKey: string; startLocal?: string | null }`
- `MatchSession = { workoutId: string; startedAt: string; finishedAt: string; domain: Domain; day?: string | null }` (`day` is `YYYY-MM-DD`)
- `matchActivities` signature unchanged.

- [ ] **Step 1: Failing matcher tests** in `match.test.ts`, describe `matchActivities — logged afterwards`. Fixture: `ROW = { workoutId: 'row', startedAt: '2026-12-23T16:58:42Z', finishedAt: '2026-12-23T16:59:12Z', domain: 'rower', day: '2026-12-23' }`; activity helper takes `startLocal`.
  - matches the 23 Dec row: activity `indoor_rowing`, start `2026-12-23T16:04:00Z`, local `2026-12-23T16:04:00` → `[{ activityId: 'a', workoutId: 'row' }]`
  - same activity, session without `day` → `[]`
  - activity on the day before (local `2026-12-22T16:04:00`, GMT to match) → `[]`
  - same day but `strength_training` → `[]`
  - same day, started after Finish (`17:30`) → `[]`
  - no `startLocal` on the activity → `[]`
  - live + logged-after on one day: live session `10:00–11:00` with activity at `10:02`, `ROW` with activity at `16:04` → each session gets its own
  - leftover from an earlier day: unmatched rowing activity local `2026-12-21T17:00:30` is not taken by `ROW`
  - long-open session with `day`: started `2026-12-17T19:21:50Z`, finished three days later, activity same local day at `23:30Z` (past the 4-hour cap) → `[]`
- [ ] **Step 2:** `npx vitest run src/lib/garmin/__tests__/match.test.ts` → the new matching tests fail.
- [ ] **Step 3:** Implement the rule in `matchActivities`: a pair fits when kinds agree and (old rule, or `s.day` set and `a.startLocal?.slice(0, 10) === s.day` and `a.start <= s.to`). Ordering and once-only use unchanged. Update the header comments.
- [ ] **Step 4: Failing puller test** in `pull.test.ts`: a rowing session logged afterwards (`program_enrolments` row for `pete-plan`, `program_sessions` created `2026-12-19T18:00:00Z`, finished 30 s later, `workouts` row with `completed_date: '2026-12-19'`) and a pre-seeded unmatched `indoor_rowing` activity starting `2026-12-19T17:00:00Z` (`start_local` same) → after `run()`, that activity's `workout_id` is the session's. Second case: the workout row is missing → not matched, run still `ok`.
- [ ] **Step 5:** In `matchWindow`: add `start_local` to the activities select and pass it as `startLocal`; read `id, completed_date, scheduled_date` from `workouts` for the open sessions' workout ids (`check` the error) and pass `day: completed_date ?? scheduled_date`. Fix the `takenFrom` comment so it stays true.
- [ ] **Step 6:** `npm test` → all pass; `npm run build` → succeeds.
- [ ] **Step 7:** Docs: CLAUDE.md matching sentence; roadmap entry "Volume and load (Steven, 2026-12-23)".
- [ ] **Step 8:** After Steven says merge and push: confirm in the database that the 2026-12-23 row has its activity.
