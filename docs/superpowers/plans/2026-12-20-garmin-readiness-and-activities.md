---
lifecycle: closed
closed_as: shipped
evidence: 735511f
updated: '2026-12-21'
---
# Garmin readiness, the week's activities and Garmin next to sessions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull Steven's Garmin data with his Personal API key (from his Mac now, from Vercel once Garmin fixes its cloud bug), and show readiness today and this week's activities on the dashboard, Garmin's numbers on finished Train sessions, and the Data → Health → Garmin page.

**Architecture:** `src/lib/garmin/` holds pure mapping (Garmin JSON → rows), matching (activity → Train session) and view text, plus a small I/O puller that both runners call: `scripts/garmin-pull.ts` under launchd on the Mac, and the existing `/api/cron/garmin-sync`. The dashboard reads through a server action called with the browser's date, like Train. The old `garmin-connect` login sync is removed.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Supabase (migration 034 via MCP), Vitest 4, `tsx` for the script, macOS launchd.

**Spec:** `docs/superpowers/specs/2026-12-20-garmin-readiness-and-activities-design.md` (research: `docs/superpowers/research/2026-12-20-garmin-personal-api.md`)

## Global Constraints

- Readiness and Garmin data never change a program, session, weight or pace; nothing in `src/lib/train` imports from `src/lib/garmin` (guard test in Task 2).
- A missing value is `null` in the database and "No reading" on screen, never `0`. Garmin's negative sentinels (`-1`, `-2`) are missing values.
- Never print or log the API key, a token, the service-role key or his data values. Never `source` `.env.local`; load it only as `KEY=value` lines.
- A Garmin failure never blocks the dashboard, Train or a session page: every Garmin read is caught and shows nothing.
- Matching uses GMT; day labels use Garmin's local dates (`calendarDate`, `startTimeLocal`); "today" comes from the browser (`localDateString()`), as in Train.
- Logged sets stay the truth: Garmin's set count is only ever shown as "Garmin counted N sets".
- Tests mock Supabase and `fetch`; no test touches the live database or Garmin.
- Only the single athlete's id is written: `GARMIN_USER_ID` env var, required by both runners.
- iPad sizes (820×1180, 1180×820); existing dashboard style (`SECTION_HEADING`, `#222222` borders, `font-inter` text).

## Review Focus

1. A night without the watch: today's row has sleep and HRV null but resting HR set → those two tiles say "No reading", the other two show values (Task 2 test `readinessTiles — a night without the watch`).
2. Garmin's token step fails (500 from Vercel today) → the run is recorded `failed` at step `token` with the HTTP status, nothing else is written, the cron returns 200 (Task 3 test `runPull — token refused`, Task 4 route test).
3. Two Garmin activities inside one session's window, or one activity fitting two sessions → closest start wins, each used once, a kind mismatch never matches (Task 2 tests).
4. Rate limited (429) mid-run → stop at that endpoint, write nothing from this run (everything is fetched before anything is saved), record `rate_limited`; the next run fills the gap (Task 3 test).
5. Gaps in the AI's 7-day trends: today `garmin-trends.ts` turns a missing night into `0`, which with 3 of 7 nights recorded makes every trend noise → skip nulls (Task 6 test).

---

### Task 1: Tables (migration 034), types and mapping

**Files:**
- Create: `supabase/migrations/034_garmin_personal_api.sql`
- Modify: `src/lib/types/database.types.ts` (hand-add the new columns and tables in the existing shape; do not regenerate)
- Create: `src/lib/garmin/map.ts`, `src/lib/garmin/types.ts`
- Test: `src/lib/garmin/__tests__/map.test.ts` (fixtures already in `src/lib/garmin/__tests__/fixtures/`: `dailysummaries.json`, `sleep.json`, `hrv.json`, `stress.json`, `activities.json`, anonymised from the 2026-12-20 probe)

**Interfaces (produced):**
- Migration 034:
  - `garmin_daily` add: `hrv_weekly_avg int`, `hrv_baseline_low int`, `hrv_baseline_high int`, `body_battery_latest int`, `sleep_need_min int`, `pulled_at timestamptz`.
  - `garmin_activities`: `id uuid pk default gen_random_uuid()`, `user_id uuid not null references auth.users on delete cascade`, `garmin_id bigint not null`, `type_key text not null`, `name text`, `start_gmt timestamptz not null`, `start_local timestamp not null`, `duration_s numeric not null`, `distance_m numeric`, `avg_hr int`, `max_hr int`, `calories int`, `training_load numeric`, `aerobic_effect numeric`, `anaerobic_effect numeric`, `hr_zones_s numeric[]`, `active_sets int`, `workout_id uuid references workouts(id) on delete set null`, `raw jsonb not null`, `pulled_at timestamptz not null`; `unique (user_id, garmin_id)`; `unique (workout_id)`; index `(user_id, start_local desc)`.
  - `garmin_pull_runs`: `id uuid pk`, `user_id uuid not null references auth.users on delete cascade`, `runner text not null check (runner in ('mac','vercel'))`, `started_at timestamptz not null default now()`, `finished_at timestamptz`, `status text check (status in ('ok','failed','rate_limited'))`, `failed_step text`, `http_status int`, `days_written int not null default 0`, `activities_written int not null default 0`, `matched int not null default 0`; index `(user_id, started_at desc)`.
  - RLS enabled on both new tables, one owner policy each: `FOR SELECT USING (auth.uid() = user_id)`. No insert/update/delete policies (only the service role writes).
- `types.ts`: `GarminDailyRow` (all `garmin_daily` columns), `GarminActivityRow` (all `garmin_activities` columns except `id`, `workout_id`), `Endpoints = { summaries: unknown; sleep: unknown; hrv: unknown; stress: unknown }`.
- `map.ts`:
  - `mapDailyRows(userId: string, src: Endpoints, pulledAt: string): GarminDailyRow[]` — one row per `calendarDate` found in any source, sorted by date; entries with `calendarDate` null are skipped. Fields: `resting_hr ← heartRate.restingValue`; `body_battery_min/max/latest ← bodyBattery.minValue/maxValue/latestValue`; `steps ← movement.steps.value`; `active_kcal ← calories.burnedActive`; `sleep_total_min/deep/light/rem/awake ← round(<x>SleepSeconds / 60)` (`sleepTimeSeconds` for total); `sleep_score ← sleepScores.overall.value`; `sleep_need_min ← sleepNeed.actual`; `hrv_overnight_avg ← lastNightAvg`; `hrv_morning_status ← status`; `hrv_weekly_avg ← weeklyAvg`; `hrv_baseline_low/high ← baseline.balancedLow/balancedUpper`; `stress_avg ← values.overallStressLevel` (from the stress endpoint, not the daily summary); `body_battery_start/end ← null`; every other missing or negative number → `null`.
  - `mapActivity(userId: string, a: unknown, pulledAt: string): GarminActivityRow` — `start_gmt ← startTimeGMT` as UTC (`'2026-12-19 09:28:52'` → `'2026-12-19T09:28:52Z'`), `start_local ← startTimeLocal` with `T`; `distance_m` 0 → `null`; `avg_hr`, `max_hr`, `calories` rounded; `hr_zones_s` = the five `hrTimeInZone_n` (null when all missing); `raw` = the input.
  - Input shapes are parsed with zod (`.passthrough()`), so an unexpected shape throws a `GarminShapeError(endpoint)` instead of writing nonsense.

- [ ] **Step 1: Write the failing tests** — `map.test.ts`: (a) `mapDailyRows` over the fixtures gives rows for `2026-12-13`, `2026-12-17`, `2026-12-18`, `2026-12-19` with the fixture values in the right columns (e.g. `2026-12-17` `sleep_total_min` 420, `2026-12-18` `sleep_total_min` 430, `sleep_score` 71, `sleep_need_min` 490, `hrv_overnight_avg` 56, `hrv_baseline_low` 52, `hrv_baseline_high` 80, `stress_avg` 31, `resting_hr` 52, `body_battery_max` 70); (b) the `calendarDate: null` sleep entry adds no row; (c) a `-1` and a `-2` become `null`; (d) `mapActivity` on `activities.json[0]` gives `start_gmt '2026-12-19T09:28:52Z'`, `distance_m null`, rounded HR; (e) a summary entry without `heartRate` gives `resting_hr: null`, while a summaries payload that is not `{ data: [...] }` throws `GarminShapeError('summaries')`.
- [ ] **Step 2: Run** `npx vitest run src/lib/garmin` — Expected: FAIL (module not found).
- [ ] **Step 3: Write the migration file and the hand-added types; implement `types.ts` and `map.ts`.** Do not apply the migration (the controller applies it through MCP).
- [ ] **Step 4: Run** `npx vitest run src/lib/garmin` and `npx tsc --noEmit` — Expected: PASS; tsc shows only the 8 known error files.
- [ ] **Step 5: Commit** `feat(garmin): tables for activities and pull runs; map Garmin's daily and activity JSON to rows`

### Task 2: Matching and the words on screen (pure)

**Files:**
- Create: `src/lib/garmin/match.ts`, `src/lib/garmin/text.ts`
- Test: `src/lib/garmin/__tests__/match.test.ts`, `src/lib/garmin/__tests__/text.test.ts`, `src/lib/garmin/__tests__/isolation.test.ts`

**Interfaces (produced):**
- `match.ts`:
  - `activityDomain(typeKey: string): Domain | null` (`Domain` from `@/lib/train/format`): `strength_training → 'strength'`; `indoor_rowing`, `rowing → 'rower'`; `running`, `treadmill_running`, `trail_running`, `track_running → 'run'`; else `null`.
  - `type MatchActivity = { id: string; startGmt: string; typeKey: string }`, `type MatchSession = { workoutId: string; startedAt: string; finishedAt: string; domain: Domain }`.
  - `matchActivities(activities: MatchActivity[], sessions: MatchSession[]): { activityId: string; workoutId: string }[]` — sessions in order of `startedAt`; for each, the candidates are unused activities whose domain equals the session's and whose start is within `[startedAt − 30 min, finishedAt]`; the smallest `|start − startedAt|` wins, ties to the earlier activity; each activity and each session used at most once.
- `text.ts` (all exact copy):
  - `durationText(min: number): string` — `'7 h 20 min'`, `'7 h'`, `'45 min'`.
  - `type Tile = { title: string; value: string; detail: string[] }`; `readinessTiles(today: string, rows: GarminDailyRow[]): Tile[]` — four tiles from the row whose `date === today`, in this order:
    - `Sleep`: value `durationText(sleep_total_min)`; detail `Score ${sleep_score}` when set; then, when `sleep_need_min` is set, `Met your need of ${durationText(need)}` or `${durationText(need − total)} short of your need of ${durationText(need)}`.
    - `HRV`: value `${hrv_overnight_avg} ms`; detail the status word (`BALANCED → 'Balanced'`, `LOW → 'Low'`, `UNBALANCED → 'Unbalanced'`, `POOR → 'Poor'`, anything else omitted), then `Your balanced range ${low} to ${high} ms` when both are set.
    - `Body battery`: value `${body_battery_max}`; detail `Highest today`, then `Now ${body_battery_latest}` when set.
    - `Resting heart rate`: value `${resting_hr} bpm`; the 7-day average is the rounded mean of `resting_hr` on the 7 dates before today that have one; detail `Same as your 7-day average`, `${d} above your 7-day average of ${avg}` or `${d} below your 7-day average of ${avg}`; no detail when there is no earlier value.
    - A tile whose main value is missing (no row for today, or that field null) has value `No reading` and no detail.
  - `updatedLine(lastOkAt: Date | null, now: Date): string | null` — local clock (`getHours`, `getDate`…): `null` when never; within 24 h and the same day `From Garmin, updated 09:31`; within 24 h and the day before `From Garmin, updated yesterday 21:10`; older `Garmin has not updated since Sat 19 Dec, 21:10. It updates when your Mac is on.`
  - `kindLabel(typeKey: string): string` — `strength_training 'Strength'`, `indoor_rowing`/`rowing 'Rowing'`, running kinds `'Running'`, `lap_swimming`/`open_water_swimming 'Swimming'`, `cycling`/`indoor_cycling 'Cycling'`, `walking 'Walking'`, otherwise the key with `_` → space, first letter capital.
  - `type WeekActivity = Pick<GarminActivityRow, 'type_key' | 'start_local' | 'duration_s' | 'avg_hr' | 'training_load'> & { id: string; session: { workoutId: string; name: string } | null }`; `weekList(today: string, acts: WeekActivity[]): { items: { id: string; day: string; kind: string; time: string; duration: string; hr: string | null; load: string | null; session: { workoutId: string; name: string } | null }[]; total: string }` — activities whose `start_local` date is between `mondayOf(today)` (`@/lib/train/dates`) and `today`, newest first; `day` `'Mon 15'`, `time` `'16:50'`, `duration` `durationText(round(duration_s/60))`, `hr` `'103 bpm'`, `load` `'load 11'` (rounded); `total` `'This week: 2 h 17 min, load 41'`, or `'Nothing from Garmin this week yet.'` when there are none.
  - `sessionLines(a: Pick<GarminActivityRow, 'duration_s'|'avg_hr'|'max_hr'|'calories'|'training_load'|'aerobic_effect'|'anaerobic_effect'|'active_sets'>): string[]` — in order, each only when its values are set: `'48 min · average 116 bpm, highest 149 bpm'` (the HR parts drop out one by one), `'340 calories'`, `'Training load 25'`, `'Training effect: aerobic 2.0, anaerobic 0.2'`, `'Garmin counted 15 sets'` (only when `active_sets > 0`).

- [ ] **Step 1: Write the failing tests.** `match.test.ts`: the 17 Dec case (session `2026-12-17T19:21:50Z`–`20:27:03Z`, strength activity `19:38:00Z` → matched); an activity 31 min before start → not matched; one after finish → not matched; a rowing activity in a strength session's window → not matched; two strength activities in one window → the closer start wins and the other stays free for a later session; two sessions, one activity in both windows → the closer session gets it. `text.test.ts`: every copy line above with its exact string, including `readinessTiles — a night without the watch` (sleep and HRV null, resting HR 55 → `['No reading','No reading', <battery>, '55 bpm']` values), `updatedLine` with `new Date(2026, 11, 20, 9, 31)`-style local dates for all three branches, and `weekList` keeping Monday's activity and dropping last Sunday's. `isolation.test.ts`: no file under `src/lib/train` imports `@/lib/garmin` (read the files and assert).
- [ ] **Step 2: Run** `npx vitest run src/lib/garmin` — Expected: FAIL.
- [ ] **Step 3: Implement `match.ts` and `text.ts`.**
- [ ] **Step 4: Run** `npx vitest run src/lib/garmin` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(garmin): match activities to Train sessions; readiness and week words`

### Task 3: The puller

**Files:**
- Create: `src/lib/garmin/client.ts`, `src/lib/garmin/pull.ts`
- Test: `src/lib/garmin/__tests__/client.test.ts`, `src/lib/garmin/__tests__/pull.test.ts`

**Interfaces:**
- Consumes: Task 1 `mapDailyRows`, `mapActivity`, `GarminShapeError`; Task 2 `matchActivities`, `activityDomain`; `getProgram` (`@/lib/train/catalogue`) for an enrolment's domain.
- `client.ts`:
  - `class GarminHttpError extends Error { step: string; status: number }`.
  - `getToken(key: string, fetchFn: typeof fetch): Promise<string>` — `POST https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, header `Authorization: ApiKey ${key}`; 200 → the body trimmed (plain text; strip surrounding quotes; if it parses as JSON use `access_token`); otherwise `GarminHttpError('token', status)`.
  - `fetchWindow(token: string, start: string, end: string, fetchFn: typeof fetch): Promise<{ endpoints: Endpoints; activities: unknown[] }>` — `Authorization: Bearer ${token}`; the window is cut into ranges of at most 7 days; per range: `GET /usersummary-service/v2/dailysummaries?startDate=&endDate=`, `/sleep-service/sleep/dailySleepSummariesByDate?startDate=&endDate=`, `/hrv-service/hrv/daily/{start}/{end}`, `/usersummary-service/stats/stress/daily/{start}/{end}`; activities `GET /activitylist-service/activities/search/activities?start=0&limit=100&startDate=&endDate=` for the whole window, paging `start` by 100 until a page is short. Any non-200 throws `GarminHttpError(<endpoint name>, status)` (names: `summaries`, `sleep`, `hrv`, `stress`, `activities`). Ranges are concatenated per endpoint.
- `pull.ts`:
  - `type PullResult = { status: 'ok' | 'failed' | 'rate_limited'; failedStep?: string; httpStatus?: number; daysWritten: number; activitiesWritten: number; matched: number }`.
  - `runPull(opts: { supabase: SupabaseClient; fetchFn: typeof fetch; key: string; userId: string; runner: 'mac' | 'vercel'; now: Date; days: number }): Promise<PullResult>` — order: insert a `garmin_pull_runs` row; token; `fetchWindow(today − (days−1) … today)` with today = `now` as a UTC date; upsert `garmin_daily` (`onConflict: 'user_id,date'`); upsert `garmin_activities` (`onConflict: 'user_id,garmin_id'`, never sending `workout_id`, so an existing match is kept); match: unmatched activities whose `start_gmt` is in the window, against this user's `program_sessions` with `finished_at` not null and `created_at` in the window (join `program_enrolments` for `program_key`/`program_version` → `getProgram(...).domain`; unknown program → skipped) whose `workout_id` is not already on any `garmin_activities` row; write each match by activity id. On `GarminHttpError` 429 → `rate_limited` with that step; other `GarminHttpError` → `failed` with step and status; `GarminShapeError` → `failed`, step = endpoint, no status; any Supabase error → `failed`, step `save`. Whatever happens, the run row is finished with the result (a failure to finish it is logged and swallowed). Writes already made stay.
  - `pullDays(lastOk: Date | null, now: Date): number` — 30 when never pulled ok or last ok over 7 days ago, else 7.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` (routes by URL) and a fake Supabase (records calls; same style as `src/lib/actions/__tests__` mocks): `client.test.ts` — plain-text token, quoted token, JSON token; token 500 → `GarminHttpError('token', 500)`; a 10-day window makes two ranges per daily endpoint; activities page twice when the first page has 100. `pull.test.ts` — `runPull — token refused` (run row finished `failed`/`token`/500, no other writes); `runPull — rate limited at hrv` (daily rows not yet written because mapping happens after all fetches; run `rate_limited`, step `hrv`); happy path over the fixtures (daily upsert rows, activity upsert without `workout_id`, the 17 Dec activity matched to a fake finished Madcow session, run `ok` with counts); an already-matched activity is not re-matched; `pullDays` 30/7.
- [ ] **Step 2: Run** `npx vitest run src/lib/garmin` — Expected: FAIL.
- [ ] **Step 3: Implement `client.ts` and `pull.ts`.**
- [ ] **Step 4: Run** `npx vitest run src/lib/garmin` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(garmin): pull a window of Garmin data, save it, match it, record the run`

### Task 4: The two runners, and the old sync removed

**Files:**
- Create: `scripts/garmin-pull.ts`, `scripts/launchd/garmin-pull.sh`, `scripts/launchd/com.steven.hybrid-garmin-pull.plist`, `scripts/launchd/install-garmin-pull.sh`
- Modify: `src/app/api/cron/garmin-sync/route.ts`, `.env.example` (add `GARMIN_USER_ID=` and `GARMIN_PERSONAL_API_KEY=` with a comment that the Mac reads the key from /access)
- Delete: `src/lib/ingestion/garmin-sync.ts`, `src/lib/ingestion/__tests__/garmin-sync.test.ts`, `src/app/data/health/garmin/connect/page.tsx`, `src/components/data/health/GarminConnectForm.tsx`, `src/components/data/health/GarminMFAPrompt.tsx`, and in `src/lib/actions/health/garmin.actions.ts` the `connectGarmin`/`resyncNow` actions (delete the file if nothing else is left); `garmin-connect` from `package.json` (`npm uninstall garmin-connect`)
- Test: `src/app/api/cron/garmin-sync/__tests__/route.test.ts`

**Interfaces:**
- Consumes: Task 3 `runPull`, `pullDays`.
- `scripts/garmin-pull.ts`: reads `GARMIN_PERSONAL_API_KEY`, `GARMIN_USER_ID`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` from the environment (exits 1 with the missing variable's name only); reads the last ok run to choose `pullDays`; calls `runPull({ runner: 'mac', fetchFn: fetch, now: new Date() })`; prints one line `garmin-pull <ISO time> <status> [step] days=<n> activities=<n> matched=<n>`; exit 0 on `ok`, 2 otherwise.
- `scripts/launchd/garmin-pull.sh`: `cd` to the main checkout (`/Users/steven/Vibe Projects/hybrid-athleticism`); `set -a; eval "$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env.local)"; set +a`; `GARMIN_PERSONAL_API_KEY="$(cd "/Users/steven/Vibe Projects/access-index" && npx tsx bin/access.ts get garmin-personal-api-key-2d812f5d 2>/dev/null)"`; empty key → log `garmin-pull <time> failed key-unavailable` and exit 2; then `npx tsx scripts/garmin-pull.ts`. Never `set -x`, never echo variables.
- Plist: label `com.steven.hybrid-garmin-pull`, `ProgramArguments` = `/bin/bash` + the script's absolute path in the main checkout, `StartInterval` 10800, `StartCalendarInterval` `{ Hour 9, Minute 30 }`, `RunAtLoad` true, `StandardOutPath`/`StandardErrorPath` `~/Library/Logs/hybrid-garmin-pull.log` (absolute path), `EnvironmentVariables.PATH` including `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`.
- `install-garmin-pull.sh install|uninstall|run`: copies the plist to `~/Library/LaunchAgents/`, `launchctl bootstrap gui/$(id -u)` / `bootout`; `run` = `launchctl kickstart -k gui/$(id -u)/com.steven.hybrid-garmin-pull`. Not run by the implementer.
- Cron route: keeps the `CRON_SECRET` check; reads `GARMIN_PERSONAL_API_KEY` and `GARMIN_USER_ID` (missing → 200 `{ skipped: 'not configured' }`); `runPull({ runner: 'vercel', days: pullDays(...) })`; always 200 with `{ status, failedStep }` (a failed pull is recorded, not an error).

- [ ] **Step 1: Write the failing route test** — wrong secret → 401; not configured → 200 skipped; `runPull` mocked to `failed`/`token`/500 → 200 with `{ status: 'failed', failedStep: 'token' }` and `runner: 'vercel'` passed.
- [ ] **Step 2: Run** `npx vitest run src/app/api/cron` — Expected: FAIL.
- [ ] **Step 3: Write the route, the script, the shell wrapper, the plist and the installer; delete the old sync files and the dependency.** `grep -rn "garmin-sync\|garmin-connect\|GarminConnectForm\|GarminMFAPrompt\|resyncNow\|connectGarmin" src` must return nothing except the cron route's own path.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint <changed files>`, `plutil -lint scripts/launchd/com.steven.hybrid-garmin-pull.plist`, `bash -n scripts/launchd/*.sh` — Expected: all pass (tsc: 8 known files only). Do not run the script against Garmin.
- [ ] **Step 5: Commit** `feat(garmin): Mac and Vercel runners for the pull; remove the old login sync`

### Task 5: Readiness and this week on the dashboard

**Files:**
- Create: `src/lib/actions/garmin.actions.ts` (`'use server'`), `src/lib/actions/garmin.helpers.ts`, `src/components/garmin/GarminToday.tsx`
- Modify: `src/app/dashboard/page.tsx` (render `<GarminToday />` first, above the programs, in both the no-block and block layouts)
- Test: `src/lib/actions/__tests__/garmin.actions.test.ts`

**Interfaces:**
- Consumes: Task 2 `readinessTiles`, `updatedLine`, `weekList`, `WeekActivity`.
- `garmin.helpers.ts`: `type GarminDashboard = { lastOkAt: string | null; daily: GarminDailyRow[]; week: WeekActivity[] }`.
- `getGarminDashboard(today: string): Promise<ActionResult<GarminDashboard>>` — signed-in user only (RLS client); `lastOkAt` = latest `garmin_pull_runs.finished_at` with `status = 'ok'`; `daily` = `garmin_daily` rows from `today − 8` to `today`; `week` = `garmin_activities` with `start_local` from `mondayOf(today)` to the end of `today`, each with `session` = `{ workoutId, name: workouts.name }` when `workout_id` is set. A read error → `{ success: false }`.
- `GarminToday` (client): calls `getGarminDashboard(localDateString())` once on mount; renders nothing while loading, on failure, or when `lastOkAt` is null. Otherwise a section with heading `Readiness` (`SECTION_HEADING`), the four tiles in a 2×2 grid on portrait and 4 across on landscape, the `updatedLine` under them, then heading `This week from Garmin`, the `weekList` items (a matched item shows its session name as a link to `/train/session/${workoutId}`) and the total.

- [ ] **Step 1: Write the failing action test** — mocked Supabase: never pulled → `lastOkAt null`; the week query bounds are Monday and today; a matched activity carries the workout's name; a Supabase error → `success: false`.
- [ ] **Step 2: Run** `npx vitest run src/lib/actions/__tests__/garmin.actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement the action, helpers, component and the dashboard placement.**
- [ ] **Step 4: Run** the test, `npx tsc --noEmit`, `npx eslint <changed files>` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(garmin): readiness today and this week from Garmin on the dashboard`

### Task 6: Garmin on finished sessions, the Garmin health page, honest trends

**Files:**
- Modify: `src/lib/actions/train-sessions.helpers.ts` (`TrainSessionView.garmin: string[] | null`), `src/lib/actions/train-sessions.actions.ts` (`getTrainSession`), `src/components/train/SessionScreen.tsx` (finished view), `src/app/data/health/garmin/page.tsx`, `src/components/data/health/GarminDisplay.tsx`, `src/lib/analytics/health/garmin-trends.ts`
- Test: `src/lib/actions/__tests__/train-sessions.actions.test.ts` (extend), `src/lib/analytics/health/__tests__/garmin-trends.test.ts` (create or extend)

**Interfaces:**
- Consumes: Task 2 `sessionLines`.
- `getTrainSession`: when the session is finished, reads the `garmin_activities` row with this `workout_id` and sets `garmin = sessionLines(row)`; open session, no row, or a read error → `null` (`readOrNull`, never fails the page).
- Finished view: under the session's result, a section headed `From Garmin` (`SECTION_HEADING`) listing the lines, only when `view.garmin` is non-empty.
- Garmin page: props `{ lastRun: { finished_at: string | null; status: string | null; runner: string; failed_step: string | null } | null; dailies: GarminDailyRow[]; vo2: Vo2[] }`; no resync button and no connect link; the intro line `Your Mac pulls Garmin every 3 hours, at 09:30 and when it wakes.`; the last run as `Last pull: <local time>, <ok|failed at <step>|rate limited>, from <your Mac|Vercel>`; a table of the last 30 days (date, sleep, sleep score, HRV, resting HR, body battery high, stress, steps) with `–` for missing; the VO2 list as today.
- `garminSevenDayTrends`: build each series from non-null values only; `last_synced` unchanged.

- [ ] **Step 1: Write the failing tests** — finished session with a matched row → `garmin` equals `sessionLines` of it; open session → `null` and no Garmin read; read error → `null` and the view still loads. Trends: `[60, null, null, 62, 64, null, 66]` HRV gives the trend of `[60, 62, 64, 66]` ('up'), not of a series with zeros.
- [ ] **Step 2: Run** them — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint <changed files>` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(garmin): Garmin's numbers on finished sessions; the Garmin health page reads the new data; trends skip missing nights`

### Task 7 (controller): apply, release, install, prove

- [ ] **Step 1:** Apply `034_garmin_personal_api.sql` through the Supabase MCP; check the tables, columns and policies with SQL; check `get_advisors` security shows no new RLS warnings.
- [ ] **Step 2:** Add `GARMIN_USER_ID=<his profile id>` to `.env.local` (KEY=value line, appended without printing the file).
- [ ] **Step 3:** First pull by hand from the worktree: `scripts/launchd/garmin-pull.sh` pointed at the worktree (or the same commands by hand), with `days` 30 → `status ok`; SQL counts of `garmin_daily`, `garmin_activities`, matched rows (the 17 and 19 Dec Madcow sessions should match).
- [ ] **Step 4:** `/simplify` over the branch's changes, then a whole-branch review by a fresh reviewer against this plan's Review Focus; one fix wave if needed.
- [ ] **Step 5:** iPad walk (temporary account cannot have Garmin data, so walk as a temporary account for the empty states, and check the filled views by reading Steven's dashboard data through the action's output in a test or by SQL; never log in as Steven): dashboard without Garmin shows no section; Data → Health → Garmin empty state; a finished Train session without a match shows no `From Garmin`.
- [ ] **Step 6:** Merge to `main`, push, deployment READY.
- [ ] **Step 7:** Vercel env: add `GARMIN_PERSONAL_API_KEY` (piped from /access, never printed) and `GARMIN_USER_ID` to production; /access `also_in` entry for the key.
- [ ] **Step 8:** Install the launchd agent from the main checkout (`install-garmin-pull.sh install`), then `run`; the log shows `ok` and a new `garmin_pull_runs` row from `mac`.
- [ ] **Step 9:** Docs: CLAUDE.md (Garmin section: Personal API, two runners, tables 034, the cloud bug, never 0 for missing, readiness never changes programs; test count); spec status line; `docs/superpowers/future-releases.md` "Garmin next to Train sessions" → shipped, with the remaining device-push idea.
