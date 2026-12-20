# Hybrid-Athleticism

Personal multi-agent AI coaching platform. Single real user (Steven); the architecture is multi-user ready but only one athlete exists — **his rows are live production training data**.

- **Stack:** Next.js 16 App Router, React 19, TypeScript 5, Supabase (Postgres, RLS, Vault, Storage), `@anthropic-ai/sdk`, Vitest 4, Tailwind 4.
- **GitHub:** `Steven-DIG-In/Hybrid-athleticism` · **Supabase project:** `kuqgtholljrxnbxtmrnz` (EU-West-1).

## Commands

- `npm run dev` — Next dev server on port 3001 (not 3000).
- `npm test` — `vitest run`; suite is 2,380 passing + 1 todo (2026-12-20). `npm run test:watch` for watch mode. Tests live in `src/**/__tests__/`, mock Supabase via `vi.mock` + `vi.hoisted` — no DB access.
- `npm run build` / `npm run lint` — standard Next build and eslint.
- One-off probes live in `scripts/` (`test-engine.ts`, `introspect-db.ts`, …) — run with `npx tsx`.

## Database and deploy

- Migrations are plain SQL in `supabase/migrations/` (001–033), applied through the Supabase MCP — there is no local Supabase CLI stack. After a migration, regenerate types via MCP and re-append the hand-written alias block (it gets clobbered; see memory feedback `supabase-type-regen-clobbers-aliases`).
- Supabase free tier auto-pauses the project (happened 09-07, 09-23) — if queries fail with ECONNREFUSED, `restore_project` via MCP first.
- Env in `.env.local` (see `.env.example`): Supabase URL/anon/service-role, `ANTHROPIC_API_KEY`, `CRON_SECRET`.
- Deploy = push to `main`; Vercel auto-deploys (no local `.vercel/` link). Functions run in Dublin (`regions: ["dub1"]` in `vercel.json`), next to the database; from the US each page took 2–4x longer. `vercel.json` runs one cron: `/api/cron/garmin-sync` daily 07:00. Vercel Hobby plan — route `maxDuration` caps at 300.

## Architecture

- Three layers: **runtime skills** (`src/lib/skills/` — deterministic formulas: 531 progression, VDOT pacer, volume landmarks), **coach configs** (`src/lib/coaches/configs/` — persona + methodology + assigned skills), **generic orchestrator** (`src/lib/ai/orchestrator.ts` — config-driven, writes decisions to `agent_activity`).
- Block model: `mesocycles` (4–8 week blocks) → `microcycles` (weeks) → `session_inventory` (AI-generated sessions). Generation pipeline lives in `src/lib/engine/`; the canonical per-week path is `generateWeekInventory()` in `src/lib/actions/inventory-generation.actions.ts`.
- **Block wizard → generators:** archetype → `mesocycles.goal` via `ARCHETYPE_GOALS` (enum is only HYPERTROPHY/STRENGTH/ENDURANCE/HYBRID_PEAKING). Wizard availability writes through to `profiles.available_days`/`session_duration_minutes` — the scheduler, weekly prompt and head coach all read the profile, not `ai_context_json.carryover`.
- Weekly pools are validated against the block's head-coach `domainAllocations` (else wizard counts) ±1 via `rangesFromCoachCounts`; the static archetype table is only a legacy fallback. Before 2026-09-23 this clamped every block to 3 lifting/week.
- **Prescription/execution ownership is enforced by Postgres column grants** (migration 026), not convention: `exercise_sets.target_*` are write-once (UPDATE revoked), `actual_*`/`logged_at` are the athlete's. Guard test: `__tests__/prescription-ownership.test.ts`.
- **Train (`/train`, since 2026-12-17)** runs published programs by rule, with no AI. A program is a versioned definition file in `src/lib/train/catalogue/`; the engine in `src/lib/train/` is pure: definition + state → session, session + result → next state. Nothing there may import from `src/lib/ai/`, Supabase or Next. Design: `docs/superpowers/specs/2026-12-16-train-section-design.md`.
  - Programs are independent. Nothing plans, compares or limits them across each other (Steven removed a week planner during the build).
  - All saves go through `train_enrol`, `train_start_session` and `train_save_result` (migration 029). Any other change to an enrolment reads its `revision`, checks for an open session, then writes filtered on that revision and raises it.
  - Add a program = one definition file plus its catalogue entry. Change a live program's numbers = a new version, never an edit: enrolments keep the version they started on.
  - **Dates are worked out, never stored** (`src/lib/train/schedule.ts`): picked weekdays (`train_days`, 030) + queue + moves (`train_day_moves`, 031, "this date's session is on that date instead"). An undone session rolls to that program's next day; nothing is ever marked missed. Days and moves belong to the kind of training, change no program or queue, and a failed read of them must never block training. Pete Plan v1 days beyond its two interval days show its `extraSession` (steady). A plan with `weeks` plans nothing past its last session; its optional sessions belong to the week in progress (`extraByWeek`). A session with `restDaysBefore` (Higdon's test and race) waits that many clear days after the run before it; for such programs every date offered for a move is re-planned to check it holds, and a move never pushes the next session.
  - The dashboard (`ProgramsDashboard`) and the Train tab both read `getTrainHome().plan`; keep it the only source of dates. An active AI block shows below the programs (`BlockDashboard`). Design: `docs/superpowers/specs/2026-12-17-train-dashboard-design.md`.
  - **How it felt** (`train_feelings`, 032): five faces and a note per lift and per session. For looking back only; nothing in a program may read it. It saves through `/api/train/feelings`, not a Server Action, because those wait for each other and a stuck one would hold up sets and Finish.
  - A missed lift repeats. Weights are stored exactly and rounded to the loadable step only when shown.
  - **Plans that end** (catalogue batch 1, 2026-12-19): a definition with `weeks` is a fixed-length plan. Its last session finishes the enrolment in the same save (`train_save_result`, migration 033); a correction may rewrite that session but never reopens the program ("This session finished the program, so it stays finished.", enforced in the action and in SQL). Weeks are places in the queue, never dates; a session marked not finished stays next.
  - **New plans keep pace memory by workout shape** (`state.shapes`, keys like `t240/r120`, `m400/rm400`, `single`; `runner-cardio.ts`), and tests/races set `lastTest`. Pete and Madcow keep their own runners unchanged; routing is by slot kind (`usesCardioSlots`).
  - **Running is a kind of training** (domain `run`: shelf, coach, days, level; old settings rows read running as intermediate). Runs are logged as finished + time + distance if known; no pace target, except "5K race pace" from an optional target 5K on Higdon's 400s. Multi-piece runs store no pace. Run/walk "Rough day" is a brisk walk. Programs in the catalogue now: Madcow 5x5, Pete Plan v1/v2, Concept2 2k 12-week, NHS Couch to 5K (repeat this week allowed), Hal Higdon Intermediate 5K.
  - **Every definition records its `licence`** (`open` / `personal` / `reserved` / `unclear` / `unchecked`, note, attribution), shown on its rules page. Concept2 is personal use, Higdon reserved, Couch to 5K open (OGL, not NHS-endorsed; "Couch-to-5K" is a third-party trademark). Check names and licences before any public release.
  - Every definition carries its time facts (`time`: warm-up, work, cool-down, session minutes, hours a week), which of them are `estimated` by us, and its `beforeAndAfter` and `shortOnTime` tips, each marked source / ours / app. Metadata only: adding them needs no new version. The coach's minutes reason reads `time.session[1]`.
  - Programs run as their source designs them (Steven, 2026-12-19). The Pete Plan v2 queue is the page's six-session week (intervals, steady, intervals, steady, hard distance, steady) over a three-week cycle; a core distance row moves the queue on and changes no pace. v1 (two interval sessions + optional extras) stays for enrolments on it.
- `src/core/` is a retired rebuild — do not put new work there. The one live piece is `src/core/domains/endurance/` (immutable endurance prescriptions, wired into generation and `/data/endurance`). Everything else ships in `src/lib/`.
- **Check-in/readiness loop — wired 2026-09-07** (was the known half-built area). All three stages existed with ZERO callers: `checkAndTriggerCheckIn`, `submitSelfReport` and `runCheckInCycle`. Consequence: `athlete_self_reports` stayed empty, all 14 `check_in_windows` sat at `open`, `getReadiness` could only ever return `UNKNOWN`, and `runCheckInCycle` ran on its neutral fallbacks — pinning ~35% of the recovery weighting (sleep/energy/stress/motivation/soreness) to a constant. Now: `/dashboard/check-in` form → `completeWeeklyCheckIn` (report → trigger → cycle, in that order — the trigger writes the completion counters the cycle reads). The due-check (`getDueCheckIn`) is READ-ONLY by design; viewing the dashboard must never advance the coaching cycle. The scheduling rule is pure and unit-tested in `src/lib/check-in/trigger.ts`.

## Gotchas

- **Never run destructive integration tests** that delete or wipe rows scoped to the live user — Steven is actively training. Unit-test with mocked clients, or seed additive-only rows and clean only those by id.
- `workouts.source` is `programmed`, `blank` or `train`. "Not blank" no longer means programmed: filter on the value you want. Train workouts have no microcycle or inventory link, and must stay out of the old planner, its recalibration and AI prompts (`train-isolation.helpers.ts`).
- `session_inventory.completed_at` is only stamped from 2026-07-26; older completed rows have it null. Always check `status === 'completed'`, never `completed_at`.
- `mesocycles.end_date` is `GENERATED ALWAYS` — it cannot be moved by a week rebase (`rebaseMicrocyclesFromWeek`), so date-keyed nudges can fire early.
- Files with `'use server'` reject non-async exports — sync helpers and types go in a `*.helpers.ts` sibling.
- The live interventions table is `ai_coach_interventions` (not `agent_interventions`); modality enums are uppercase (`LIFTING`, `CARDIO`, …) — lowercase comparisons silently match nothing.
- Allocation signal is `training_day`, not `scheduled_date` (which stays null on inventory even after auto-allocate).
- `profiles.coaching_team` beats the block archetype — a coach missing from the team is dropped by the head coach.
- `recent_training_activity` is written only by onboarding; `athlete_injuries` by onboarding plus the post-block wizard's "Still current?" tile (`resolveInjury`). There is no manual training-max UI. Data fixes = SQL replicating the owning action (`setTrainingMax` also writes `athlete_capabilities`).
- Every coach prompt renders injuries and recent training through `src/lib/ai/prompts/athlete-history.ts` (dated, stale-flagged). Don't hand-roll another renderer — an undated return-from-illness note made the head coach plan a "Post-Pneumonia Rebuild" a month after the athlete was back (2026-10-26).
- `medical_events` feeds only the doctor report and health snapshot — never coach context.
- Coach prompts must demand intent, not example workouts — literal examples in a directive get reproduced verbatim every week (the 2026-07-26 conditioning-variety bug).

## Memory

- Cross-AI: `~/.claude/memory/projects/hybrid-athleticism.md`
- Auto-memory entries are tagged `project_hybrid_athleticism_*` under `~/.claude/projects/-Users-steven-Vibe-Projects/memory/` (ranked backlog: `project_hybrid_athleticism_audit_backlog.md`)
