---
lifecycle: closed
closed_as: shipped
evidence: 735511f
updated: '2026-12-21'
---
# Garmin: readiness, the week's activities, and Garmin next to sessions (design, 2026-12-20)

**Status: shipped 2026-12-20** (plan `docs/superpowers/plans/2026-12-20-garmin-readiness-and-activities.md`). VO2 max is not pulled yet.

Step 2 of the build order. Steven: "Lets do Garmin - Should be activities and general dashboard"; dashboard focus
"Both, readiness first"; the pull runs on his Mac. Research: `docs/superpowers/research/2026-12-20-garmin-personal-api.md`.

## Why

He trains daily across lifting, rowing, running and soon swimming, and records on a Garmin watch. Today the app
knows only what he logs by hand. He wants to open the dashboard and see how ready he is today and what he actually
did this week, including sessions that never go through Train (swims), and to see Garmin's view of a Train session
(heart rate, load) next to what he logged.

## Goals

- **Readiness today**, at the top of the dashboard: sleep, HRV, body battery, resting heart rate, each against his
  own normal, in plain words.
- **This week from Garmin**, below it: every Garmin activity this week, with Train sessions they match labelled.
- **Garmin next to a finished Train session**: time, average heart rate, calories, training load, training effect.
- **Data → Health → Garmin** works for the first time, fed by the same data.

## Non-goals

- Readiness never changes a program, a session, a weight or a pace. Programs run as designed (Steven, 2026-12-19).
  Like "How it felt", it is for looking at, nothing in `src/lib/train` may read it.
- No made-up readiness score. Garmin's own readiness and training status are not available to this key (404); the
  app shows the four numbers and how each compares with his normal, not a combined verdict.
- No pushing workouts to the watch (its own project, later). No ErgZone. No phone layout (iPad sizes only).
- Not public: Garmin's terms allow personal, non-commercial use only. Added to the pre-release checklist with the
  program licences.

## Anti-goals

- A gap shown as a zero, or a guess filling a night the watch was off ("no reading" instead).
- Stale numbers shown as today's: every view says when Garmin was last pulled.
- A pull failure that blocks the dashboard or Train. Garmin is extra; the app works the same without it.
- Garmin's set count replacing what he logged. Logged sets stay the truth.

## Approaches considered (where the pull runs)

| | Trade-off | Decision |
|---|---|---|
| **A. A job on his Mac** (launchd) | Tested working today. New readings arrive only while the Mac is on. | **Chosen by Steven** |
| B. A Cloudflare Worker on a schedule | Always on; reported working; needs a Cloudflare account and the key stored there; untested by us. | Not now |
| C. The app's own daily job on Vercel | Simplest, but Garmin refuses the key from Dublin cloud servers since 4 Dec (their bug, no fix date). | Kept as a second runner (below), so it takes over by itself once Garmin fixes it |

## Design

### The pull (one module, two runners)

- One puller, `src/lib/garmin/` (pure mapping from Garmin JSON to rows, unit-tested on fixtures) plus a small I/O
  layer: get a token, read the endpoints below for a date window, upsert rows, record the run.
- **Runner 1, the Mac:** `scripts/garmin-pull.ts` run by a launchd agent from the main checkout, every 3 hours and at
  login/wake (`StartInterval` + `RunAtLoad`). Key read at run time from /access
  (`access get garmin-personal-api-key-2d812f5d`), never stored in the repo or a plist. Supabase service role from
  `.env.local`, loaded as KEY=value lines only. Log to `~/Library/Logs/hybrid-garmin-pull.log`, which never contains
  the key, the token or his data values. Install and uninstall script in `scripts/launchd/`.
- **Runner 2, Vercel:** the existing `/api/cron/garmin-sync` (daily 07:00) calls the same puller. Today it will fail at
  the token step; it records that and exits cleanly. When Garmin fixes the bug, it starts working with no change.
  This needs the key in Vercel env (`GARMIN_PERSONAL_API_KEY`); /access gets an `also_in` entry.
- **Window:** each run re-reads the last 7 days (late watch syncs fill in) and upserts by key. The first run reads
  the last 30 days.
- **Endpoints** (all tested 200 from the Mac): daily summaries, sleep by date range, HRV range, body battery
  reports, steps, daily heart rate (resting + 7-day average), VO2 max range, activity search by date range. One
  token per run. On 429, stop and record "rate limited"; the next run retries.
- **Run record:** one row per run (when, which runner, ok / failed at which step, rows written). The dashboard reads
  the latest successful run for "last updated".

### Storage

- `garmin_daily` (exists, empty): fill its columns. Add the ones readiness needs and the table lacks: HRV weekly
  average and baseline range, resting HR 7-day average, body battery latest, sleep need, and when the row was pulled.
- `garmin_vo2_trend` (exists, empty): fill from VO2 max when present.
- New `garmin_activities`: one row per Garmin activity (Garmin id unique per user), with type, start (GMT), duration,
  distance, average/max HR, calories, training load, aerobic and anaerobic effect, HR time in zones, active sets, and
  the raw JSON. Plus `workout_id`, the Train session it matches, or null.
- New `garmin_pull_runs`: the run record above.
- RLS: owner-only, like the other Garmin tables. Only the service role writes.
- The old login-based connection is removed from the app (the `garmin-connect` library sync, the connect page, the
  email-code form, its Vault use). Its tables and migrations stay; nothing is dropped.

### Matching an activity to a Train session

- Train workouts only (`source = 'train'`). By time in GMT: the activity starts between 30 minutes before the
  session was started and the moment it was finished, and its kind fits (Garmin strength → lifting, rowing/indoor
  rowing → rower, running/treadmill → run). If several fit, the closest start wins; one activity per session.
- Worked out by the puller after each run for the window, and stored. A later correction to a session does not
  move its match.
- Evidence (13-19 Dec): Garmin's 17 Dec strength activity started 19:38 local (his watch, UTC+0); the Train session
  was started 20:21 and its first set logged 20:36, Madrid time, so 19:21 and 19:36 UTC. Matching must use GMT
  throughout.

### Readiness today (dashboard, top)

Four tiles, iPad-sized, information only:

- **Sleep:** last night's hours and Garmin's sleep score, against Garmin's sleep need.
- **HRV:** last night's average against his baseline range, with Garmin's status word (balanced, low, unbalanced).
- **Body battery:** this morning's high and the latest value.
- **Resting heart rate:** today's against his 7-day average.

A tile with no reading for last night says "No reading". A line under the tiles: "From Garmin, updated <time>". If
the last successful pull is over 24 hours old, the line says so plainly and names the Mac as the source. If Garmin
has never been pulled, the section is not shown.

### This week from Garmin (dashboard, under readiness)

- Monday to today, newest first: each activity's day, kind, start time, duration, average HR and training load.
  An activity matched to a Train session shows that session's name and links to it.
- A total line: time and training load for the week.

### Garmin next to a finished Train session

- On the finished session view: duration, average and max HR, calories, training load, aerobic/anaerobic effect,
  and Garmin's set count labelled as Garmin's ("Garmin counted 22 sets").
- Open sessions show nothing from Garmin.

### Data → Health → Garmin

- The existing page shows the new data (last 30 days, VO2 trend) and the run record instead of the old login status.
  The health snapshot tile, the doctor report and the AI's off-programme session ranking already read
  `garmin_daily`; they start receiving data. Train workouts and Garmin activities stay out of AI prompts.

## Constraints

- Stack and rules as in `CLAUDE.md`: Next.js 16, Supabase migrations through MCP (next is 034), Vitest with mocked
  clients, no destructive tests against his rows.
- Never print the key, a token or the service-role key; never `source` `.env.local`.
- Pull at most every 3 hours from the Mac, once a day from Vercel.

## Settled after the builder check (Claude's calls, 2026-12-20)

- **The key under launchd:** /access decrypts with an age identity from the login Keychain (`security`), which a
  user LaunchAgent can read while he is logged in. The plan ends with a live check: start the agent by hand and see
  a successful run in the log and in `garmin_pull_runs`. If the Keychain read fails under launchd, the fallback is a
  Keychain item of its own for the Garmin key.
- **Which checkout:** the agent runs the main checkout (`/Users/steven/Vibe Projects/hybrid-athleticism`, on `main`).
  It is installed only after the merge, as the last step. Tests before that run the script by hand from the worktree.
- **Session times:** a Train session's start is `workouts.created_at` (written when Start is pressed) and its end
  is `workouts.completed_at` (written by Finish). Only finished sessions are matched.
- **Which day:** days follow Garmin's own local dates: `calendarDate` for sleep, HRV and daily rows, and the
  activity's `startTimeLocal` date for the week list. His watch keeps his local time. "Today" on the dashboard is
  the browser's local date, as in Train. Matching alone uses GMT.
- **Matches:** worked out only against finished sessions. An activity with no match is tried again on later runs
  for as long as it is in the 7-day window. Once set, a match is never changed, and there is no manual re-match.

- **Planning details (2026-12-20, with Steven's 09:30 note):** the Mac job also runs every day at 09:30, his safe
  bet for the Mac being on; launchd runs a missed time as soon as the Mac wakes. Session times for matching come
  from `program_sessions.created_at` (Start) and `finished_at` (Finish), the Train table, rather than `workouts`. The
  resting-HR 7-day average is worked out from the stored days, not a column. VO2 max is not pulled yet: the key
  returned none this week, so its shape is unknown; the page keeps its (empty) VO2 list. `garmin-trends.ts` stops
  turning a missing night into 0, since the AI's off-programme ranking reads it.

## Left to the builder

- Exact column names and types, the tile and list layouts within the existing dashboard style, the launchd label,
  and the test fixtures (built from the 2026-12-20 probe, with his values replaced).
