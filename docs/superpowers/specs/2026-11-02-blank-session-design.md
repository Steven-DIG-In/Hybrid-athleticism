# Blank Session Creator — Design

**Status:** Approved by Steven 2026-11-02 (design sections in conversation; authorised spec → plan → implementation).
**Branch:** `feat/blank-session`, off `main` (`ac6c408`).
**Out of bounds without Steven's say-so:** merging to `main` (deploys to prod), applying the migration to the live database.

## Intent

Steven can train off-programme and have it count. He opens an empty lifting session and builds it set
by set with the tools programmed sessions already have, or uploads a Garmin `.fit` file for cardio.
On finishing, the AI scores the workout. Success: a gym session logged one-handed on a phone, a score
at the end, and the coach aware of it next time it generates, without the programme being disturbed.

## Decisions

| # | Decision |
| --- | --- |
| 1 | Blank sessions **count as training**: real history, visible in `/data` and PRs, seen by the coach; never touch block progress or pending sessions |
| 2 | Ranking = **score out of 10 against own history**, verdict, plus one line on fit with the week **when a block is active** |
| 3 | Movement entry = **type with suggestions from own history**; no catalogue |
| 4 | Cardio = **upload-only**. The `.fit` file creates the session; laps become efforts. No live cardio logging, no cardio timers |
| 5 | Lifting and cardio are separate sessions; no mixed session |
| 6 | Training max **never changes automatically**; if a set suggests a move, Steven is asked, and it changes only on accept |
| 7 | Storage = `workouts` rows with no block, `source` field. Hidden block and separate tables rejected |
| 8 | Existing ad-hoc entry point (`AdhocSessionModal` → `logAdhocWorkout`) is replaced |

## Defaults chosen without asking

- Lifting difficulty uses the existing `RIRSlider`, stored in `rir_actual`.
- Cardio difficulty: one RPE 1–10 prompt after upload, stored in `perceived_effort_rpe`. Optional.
- Lifting ranks automatically on End Protocol. Cardio ranks automatically after upload.
- Muscle group is optional, inferred from the most recent logged use of that exact name when one exists.
- Suggestions: the user's distinct `exercise_name` values, most recent first, case-insensitive match.
- Sets are stored as completed-only rows: there are no planned-but-unlogged sets in a blank session.
- Rest timer default comes from `suggestRestSeconds(null, null)` = 90s.
- Entry points: a "Blank session" action on the dashboard and on `/data`, replacing the old ad-hoc entry.
- A session left open is resumable and shows until ended or discarded. Discard deletes it.
- `.fit` parser: `fit-file-parser` (MIT). `@garmin/fitsdk` rejected because installing it means accepting
  Garmin's binding licence agreement, which is Steven's to accept.

## Data model — migration `028_blank_sessions.sql`

`workouts`
- `microcycle_id` becomes nullable.
- Add `source TEXT NOT NULL DEFAULT 'programmed' CHECK (source IN ('programmed','blank'))`.
- Add CHECK: `source = 'blank' OR microcycle_id IS NOT NULL`, so programmed rows keep today's guarantee.

`cardio_logs`
- Add `source_file_id TEXT`.
- Add unique index on `(user_id, source_file_id) WHERE source_file_id IS NOT NULL`, so the same file
  cannot be logged twice.
- `raw_data_json` holds `{ laps: [...], hr_zones: {...}, hr_series: [...] }`, the series downsampled to at
  most one point per 10 seconds. No new tables.

`session_assessments`
- Add `score SMALLINT CHECK (score BETWEEN 1 AND 10)`, `verdict TEXT`, `week_fit TEXT`, `ranked_at TIMESTAMPTZ`,
  `ranking_model TEXT`.
- `performance_summary` stays unused; do not repurpose it.

`exercise_sets`
- Migration 026 leaves INSERT open but freezes `set_number` and `notes` on UPDATE. Blank sessions use
  append-only INSERT plus the existing allowed UPDATE columns; deleting a mistaken set uses DELETE, which
  026 did not restrict. RLS on `exercise_sets` must be confirmed to permit owner INSERT and DELETE; if not,
  the migration adds owner-scoped policies.

After the migration: regenerate `database.types.ts` and re-append the hand-written alias block (repo rule).

## Components

Each is a unit with one job.

| Unit | Location | Job |
| --- | --- | --- |
| `blank-session.actions.ts` | `src/lib/actions/` | `startBlankSession`, `addBlankSet`, `deleteBlankSet`, `endBlankSession`, `discardBlankSession`, `getOpenBlankSession`, `getMovementSuggestions` |
| `fit-import.ts` | `src/lib/ingestion/` | Pure: bytes → `ParsedActivity` (sport, start, duration, distance, avg/max HR, laps, HR series, file id). No DB |
| `cardio-upload.actions.ts` | `src/lib/actions/` | Validate, parse, dedupe, create workout + `cardio_logs`, trigger ranking |
| `session-ranking.ts` + prompt + schema | `src/lib/ai/` | Build context, call `generateStructuredResponse`, validate |
| `session-ranking.actions.ts` | `src/lib/actions/` | Persist to `session_assessments`; retry entry point |
| `max-suggestion.ts` | `src/lib/training/` | Pure: given sets and current maxes, return suggested changes for main lifts |
| `BlankSessionLogger` | `src/components/workout/` | The screen. Reuses `RestTimer`, `RIRSlider`, `SessionSummary`. Does **not** modify `WorkoutLogger` |
| `MovementInput` | `src/components/workout/` | Typeahead over suggestions; free text allowed |
| `SessionRankingCard` | `src/components/workout/` | Score, verdict, week fit, retry |
| `MaxChangePrompt` | `src/components/workout/` | Old → new, accept or decline per lift; accept calls existing `setTrainingMax` |
| `CardioUpload` | `src/components/workout/` | File picker, parsed summary, optional RPE |
| Routes | `src/app/session/new`, `src/app/session/[id]`, `src/app/session/upload` | Thin pages |

`WorkoutLogger` is deliberately left alone: 1,794 lines, built around pre-existing rows, and its routing sends
an empty workout to the conditioning logger.

## Data flow

**Lifting:** Start → workout row (`source='blank'`, `microcycle_id` null, `modality='LIFTING'`, `scheduled_date` today,
`session_inventory_id` null) → enter movement → add set → INSERT into `exercise_sets` (`actual_*`, `target_*` null,
`logged_at` now) with PR detection reused → rest timer starts → End Protocol → complete → rank → summary with
ranking card and any max prompt.

`endBlankSession` must not call `completeWorkout` unchanged, because `recalibrateFromTopSet` runs there. Instead,
extract the shared completion write, or skip recalibration when `source='blank'`. Either way a test must prove no
training max write happens for a blank session.

**Cardio:** Pick `.fit` → server parses → reject duplicate → workout row (`source='blank'`, `modality='CARDIO'`,
`scheduled_date` from the file, not today) plus one `cardio_logs` row (`device_source='garmin_fit'`) → summary → optional RPE → rank.

**Ranking context:** this session; last 8 weeks of the same movements or modality, programmed and blank; recovery signals
already used by coach context where available; active block and current week summary if one exists, otherwise `week_fit` is
null and never invented. Prompt examples must not become templates; context must be date-stamped (repo feedback rules).

## Programme integration

**Coach context.** New `loadRecentBlankSessions(userId, since)`, added by date to the generation context paths
(`loadPreviousWeekData` and `generate-pool.ts`). Shape it as completed work, never as missed or targeted work.

**Queries to fix.** `generate-pool.ts:126` (`.neq` excludes NULL), `data.actions.ts:85` (explicit not-null).
`/data` strength and endurance analytics are block-scoped by `microcycle_id` and must also include blank sessions in the same
date window. `endurance-series.ts:76` requires `endurance_prescription` and must admit blank cardio.
Null targets must not read as `targetReps: 0` (`context.ts:69`) or as missed (`context.ts:120`).

**Generation deletes.** `generateSessionPool`, `cleanOrphanWorkouts`, `regenerate.ts`, `session/regenerate.ts` and
`deallocate.ts` scope by microcycle. A test must prove a blank workout survives each path that touches it.

**PRs** key on exact `exercise_name`; suggestions exist to keep that clean.

**Ad-hoc retirement.** Remove the `AdhocSessionModal` entry point and route to `/session/new`. Keep historic rows readable.
Delete `logAdhocWorkout` only if nothing else calls it.

## Errors

- Every Supabase result is checked; a failed write surfaces in the UI (repo's dominant bug class).
- Failed set save: the set stays on screen, marked unsaved, with retry; never silently lost.
- Ranking failure never blocks ending a session: the workout is saved first, ranking is best-effort, and `SessionRankingCard` offers retry.
- `.fit` errors are specific: not a FIT file, no activity in file, already uploaded (link to the session), strength activity file.
- `.fit` with no HR: accepted, HR fields null, ranking told HR is absent.
- Server action body limit: `next.config` has no `serverActions.bodySizeLimit`, and Next's default is 1 MB. Set `4mb`, under Vercel's 4.5 MB
  request limit, and reject larger files with a clear message.
- Ranking runs with `maxDuration` within the Hobby cap (300s); a single call, so 60s is the target.

## Testing

Vitest, `src/**/__tests__/**/*.test.ts`, mocked Supabase, no destructive tests against the live user. Vitest does not run `.tsx`, so logic
must live in testable `.ts` modules. TDD per unit.

Required proofs: no training max write on blank completion; block pointer and inventory untouched; blank workout survives generation paths;
`fit-import` against a real `.fit` fixture; duplicate upload rejected; ranking without an active block returns null `week_fit`; ranking failure
leaves the session saved; null targets don't count as missed; `MaxChangePrompt` accept path calls `setTrainingMax`, decline writes nothing.

Gate: `npm test`, `npm run lint`, `npm run build`.

## Assumptions (unverified, research waived by Steven)

- Session load and rating basis come from general training knowledge, not checked sources.
- The default model in `src/lib/ai/client.ts` and Anthropic SDK `^0.78.0` are used as is, not re-validated.
- Vercel Hobby limits come from a repo feedback note.
- Steven's Garmin `.fit` exports contain laps and HR records: verify against a real export. Until one exists, the parser is tested on a public fixture.
- "FTE" in Steven's message means `.fit`; not yet confirmed.

## Not in scope

Live cardio logging, cardio timers, mixed sessions, exercise catalogue, league-table ranking, automatic Garmin sync,
keep-alive ping (declined), editing a ranked session's score.

## Changes made during implementation

- End Protocol routes to `/session/[id]?rank=1`; that page owns the summary, ranking and max prompt, with suggestions computed server-side. `BlankSessionLogger` does not render `SessionSummary`.
- `.zip` uploads holding one `.fit` are accepted (Garmin "Export Original"), via `fflate`.
- Rest timer uses `suggestRestSeconds(reps, rir)`, not a fixed 90s.
- Ranking history is same-sport for cardio, so programmed cardio (no sport recorded) is excluded.
- Next-block strategy reads blank sessions from the previous block's start, capped at 8 weeks.
- Blank workouts also carry a CHECK forbidding any block link.
- `endurance-series.ts` is unchanged: blank cardio shows through `getEnduranceAnalytics`.
- Recent Activity links blank sessions only.
