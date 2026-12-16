# Train Section Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Train section where Steven picks published programs and code, not AI, runs them session by session.

**Architecture:** Programs are versioned definition files. A pure engine (`src/lib/train/`) turns definition + state into a session, and a logged result into the next state. Server actions load, call the engine and save through three Postgres functions, so each save is all-or-nothing. Screens are thin.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript 5, Supabase, Zod 4, Vitest 4, Tailwind 4. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-16-train-section-design.md`. Read it first; its appendix holds the test numbers.

## Global Constraints

- No AI call anywhere in Train. Nothing under `src/lib/train/` imports from `src/lib/ai/`, Supabase or Next.
- Never run tests or probes against live rows. Tests use `createFakeSupabase` from `src/lib/__tests__/helpers/fake-supabase.ts`.
- Work on branch `feat/train-section` off `main`. Check `git remote -v` and the branch before every commit. Commit locally; never push or merge without Steven's yes.
- **Gates, each needing Steven's explicit yes:** applying migration 029 to the live database; creating a test account; pushing or merging to `main` (deploys to production).
- Tests live in `src/**/__tests__/*.test.ts` and run in Node, so logic goes in `.ts`, not `.tsx`.
- `'use server'` files export only async functions; helpers and types go in a `*.helpers.ts` sibling.
- Modality values are uppercase: `LIFTING`, `CARDIO`.
- Weights in kg, paces in seconds per 500 m to 0.1, dates as `YYYY-MM-DD` from the client (`localDateString()`).
- Program text is in our own words, with author and source link. Rules of ours are listed under `gaps`.
- Screens follow the current style (black, `#0a0a0a` cards, `font-space-grotesk` headings) with touch targets of at least 44 px.
- Baseline: 886 tests pass, 1 todo. `npm test` and `npm run build` pass at the end of every task.

## Decisions made while planning

- **Two weights per lift, `current` and `next`.** Madcow's heavy day ramps on this week's weight while its triple uses next week's. Keeping both makes the miss rule fall out: after a miss they are equal.
- **Heavier than planned but short of the reps** is neither a success nor a miss. The target stays.
- **Nothing is shown below an empty bar (20 kg).**
- **"A full week away"** for the rower means seven clear days between sessions, so rowing once a week costs nothing.
- **Planner preference 4 has a limit.** If keeping rowing away from Madcow C would leave the rower a full session behind, the rower goes ahead. Without this a five-day week drifts to three lifts per row.
- **Estimated 5-rep bests use sets of 1–10 reps.** Longer sets overestimate.
- **Closing the old block** uses the existing `closeMesocycle`. It deletes no training data, marks unlogged sessions as missed and writes a retrospective. The prompt says so.

## Review Focus

1. **Finish tapped twice, or the reply lost:** one result, one step up. (Tasks 7, 10)
2. **Comma decimals and odd paces** (`62,5`, `1:57,3`, `157`): commas work; a pace without a colon, or outside 1:20–4:00, is refused with a plain message. (Task 10)
3. **Light lifts:** the first set of a 35 kg bench shows 20 kg, never 17.5. (Task 2)
4. **Session opened one day, finished days later, or near midnight:** it counts on the day of the first logged set, in Steven's timezone. (Task 10)
5. **Starting weight typed as zero, blank or 600:** refused before enrolling. (Task 9)

## File map

| File | Responsibility |
| --- | --- |
| `src/lib/train/format.ts` | Zod schema and types for definitions, state, prescriptions, results |
| `src/lib/train/loading.ts` | Rounding to loadable weights |
| `src/lib/train/catalogue/{index,madcow-5x5,pete-plan}.ts` | Definitions and lookup by key and version |
| `src/lib/train/runner.ts` + `runner-lifting.ts`, `runner-rower.ts` | start, prescribe, advance |
| `src/lib/train/time-off.ts` | Gap, restart and drop rules |
| `src/lib/train/coaches.ts`, `planner.ts` | Recommend; suggest today |
| `supabase/migrations/029_train_section.sql` | Tables, constraints, functions |
| `src/lib/actions/train-programs.actions.ts` + `.helpers.ts` | Settings, catalogue, enrolment |
| `src/lib/actions/train-sessions.actions.ts` + `.helpers.ts` | Today, start, log, finish, correct, discard |
| `src/app/train/**`, `src/components/train/**` | Screens |

---

### Task 1: Program format and the two definitions

**Files:** Create `src/lib/train/format.ts`, `loading.ts`, `catalogue/madcow-5x5.ts`, `catalogue/pete-plan.ts`, `catalogue/index.ts`. Test `src/lib/train/__tests__/{loading,catalogue}.test.ts`.

**Interfaces — Produces:**

```ts
// format.ts — every type is inferred from an exported Zod schema
type Domain = 'strength' | 'rower'
type Level = 'beginner' | 'intermediate' | 'advanced'
type Goal = 'strength' | 'muscle' | 'fitness' | 'endurance'
type RampSet = { of: 'current' | 'next'; fraction: number; reps: number; progresses?: true }
type Slot =
  | { kind: 'ramp'; lift: string; sets: RampSet[] }
  | { kind: 'intervals'; reps: { meters: number; restSec: number }[] }
  | { kind: 'distance'; minMeters: number; maxMeters: number | null; strokeRate: [number, number] | null
      slowerThanIntervals: { sessionKeys: string[]; seconds: number } | null; note: string }
type SessionDef = { key: string; name: string; hard: boolean; heavy?: true; slots: Slot[] }
type LiftDef = { name: string; aliases: string[]; step: number }
type TimeOff =
  | { kind: 'offer-restart'; afterDays: number; fraction: number }
  | { kind: 'slower'; secondsPerWeek: number }
type ProgramDefinition = {
  key: string; version: number; name: string; domain: Domain; author: string; sourceUrl: string
  level: Level; goals: Goal[]; coreDaysPerWeek: number; maxDaysPerWeek: number; typicalMinutes: number
  kit: string[]; description: string; rules: string[]; gaps: string[]
  lifts: Record<string, LiftDef>; startStepsBelowBest: number
  dropOffer: { afterMisses: number; fraction: number } | null
  timeOff: TimeOff; sessions: SessionDef[]; optional: SessionDef[]
}
type LiftState = { current: number; next: number; misses: number
  last: { outcome: 'made' | 'missed' | 'held'; reps: number } | null }
type RowedPiece = { meters: number; seconds: number }
type ProgramState = { cursor: number; lifts: Record<string, LiftState>; paces: Record<string, number>
  rowed: RowedPiece[]; lastSessionOn: string | null }
// loading.ts
type Loading = { step: number; min: number }
function roundToLoadable(weight: number, loading: Loading): number
// catalogue/index.ts
const CATALOGUE: ProgramDefinition[]                       // newest version of each
function getProgram(key: string, version?: number): ProgramDefinition | null
```

The schema rejects: a ramp naming a lift missing from `lifts`, duplicate session keys, a fraction outside 0–1, `slowerThanIntervals` naming an unknown session, and a session that mixes `ramp` with rower slots.

- [ ] **Step 1: Write the failing tests**

```ts
// loading.test.ts — nearest, ties down, never under the bar
const lb = { step: 5, min: 0 }, kg = { step: 2.5, min: 20 }
expect([.5, .625, .75, .875, 1].map(f => roundToLoadable(280 * f, lb))).toEqual([140, 175, 210, 245, 280])
expect([.5, .625, .75, .875, 1].map(f => roundToLoadable(285 * f, lb))).toEqual([140, 180, 215, 250, 285])
expect(roundToLoadable(61.25, kg)).toBe(60)
expect(roundToLoadable(17.5, kg)).toBe(20)

// catalogue.test.ts
for (const p of CATALOGUE) expect(programSchema.safeParse(p).success).toBe(true)
expect(getProgram('madcow-5x5')!.sessions.map(s => s.key)).toEqual(['a', 'b', 'c'])
expect(getProgram('pete-plan')!.sessions.map(s => s.key)).toEqual(
  ['w1-speed', 'w1-endurance', 'w2-speed', 'w2-endurance', 'w3-speed', 'w3-endurance'])
// pyramid rests: 1:30 for each 250 m just rowed
expect(pyramid.reps.map(r => r.restSec)).toEqual([90, 180, 270, 360, 270, 180, 0])
expect(getProgram('nope')).toBeNull()
// plus one rejection test per schema rule above
```

- [ ] **Step 2: Run** `npx vitest run src/lib/train`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** Values the spec does not spell out as data:
  - **Madcow** `version: 1`, goals `['strength','muscle']`, core and max days 3, 60 min, kit `['barbell_rack']`, `startStepsBelowBest: 3`, `dropOffer: { afterMisses: 3, fraction: 0.2 }`, `timeOff: { kind: 'offer-restart', afterDays: 21, fraction: 0.9 }`.
  - **Lift keys and steps:** `squat` 2.5, `deadlift` 2.5, `bench` 1.25, `press` 1.25, `row` 1.25. Names and aliases as in the spec.
  - **A** (squat, bench, row): five sets of 5 `of: 'next'` at .5, .625, .75, .875, 1; the last `progresses`.
  - **B** squat: `of: 'current'` at .5, .625, .75, .75. Press and deadlift: `of: 'next'` at .625, .75, .875, 1; the last `progresses`. Order: squat, press, deadlift.
  - **C** (`heavy`): `of: 'current'` at .5, .625, .75, .875 × 5; `of: 'next'` at 1 × 3; `of: 'current'` at .75 × 8.
  - **Pete Plan** `version: 1`, goals `['fitness','endurance']`, core 2, max 6, 60 min, kit `['rower']`, `timeOff: { kind: 'slower', secondsPerWeek: 1 }`, `dropOffer: null`. The last rep of every interval session has `restSec: 0`. All six core sessions are `hard`.
  - **Optional:** `hard-distance` (hard, 5,000 m+, no target) and `steady` (8,000–15,000 m, 22–25 spm, 10 s slower than the three endurance sessions).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): program format, Madcow 5x5 and Pete Plan definitions`

### Task 2: Runner for lifting

**Files:** Create `src/lib/train/runner.ts`, `runner-lifting.ts`. Test `src/lib/train/__tests__/runner-lifting.test.ts`.

**Interfaces — Produces** (add `Prescription`, `SessionResult` to `format.ts`):

```ts
type PrescribedItem =
  | { kind: 'lift'; lift: string; exerciseName: string; why: string
      sets: { reps: number; weight: number; progresses: boolean }[] }
  | { kind: 'intervals'; reps: { meters: number; restSec: number }[]; targetPace: number; why: string }
  | { kind: 'distance'; minMeters: number; maxMeters: number | null; strokeRate: [number, number] | null
      noFasterThan: number | null; why: string }
  | { kind: 'easy'; minutes: number; why: string }
type Prescription = { sessionKey: string; name: string; cycle: number; variant: 'full' | 'short'
  hard: boolean; optional: boolean; items: PrescribedItem[] }
type SessionResult =
  | { kind: 'lifting'; tops: Record<string, { reps: number; weight: number } | null> }
  | { kind: 'intervals'; avgPace: number | null; finished: boolean }
  | { kind: 'untimed' }                                   // distance and easy rows
type StartInputs = { bests: Record<string, number>; rowed: RowedPiece[] }

function start(def: ProgramDefinition, inputs: StartInputs): ProgramState
function nextSessionKey(def: ProgramDefinition, state: ProgramState): string
function prescribe(def, state, opts: { sessionKey?: string; variant: 'full' | 'short'; loading: Loading }): Prescription
function advance(def, state, rx: Prescription, result: SessionResult, on: string): { state: ProgramState; reasons: string[] }
```

- [ ] **Step 1: Write the failing tests.** Helper `inPounds(def)` returns Madcow with steps 5 (squat, deadlift) and 2.5 (others), with `loading = { step: 5, min: 0 }`.

```ts
// start: a 5-rep best of 300 → first top 285
// Squat A rows from the spec appendix: 280 week, success → 285 row, 3 reps → 280 row again
// Deadlift B rows: 340 → 345 → 350
// C after A at 280 made: [140,175,210,245] × 5, 285 × 3, 210 × 8
// C after A at 280 missed: the triple is 280
// small steps stay heavier in C: bench current 60, next 61.25, kg loading → triple 62.5
// kg micro-steps: bench next 60 → made → shown 60 → made → shown 62.5
// heavier counts: shown 80, did 85 × 5 → next is 87.5
// heavier but short (85 × 4) and lighter (75 × 5): next and misses unchanged
// miss: next unchanged, misses + 1; a later success resets misses to 0
// missing C's triple changes nothing
// short version: only the first lift is prescribed; cursor still moves; other lifts unchanged
// a lift with tops[lift] = null is unchanged
// bench at 35 kg in A: first set shows 20, not 17.5
// cursor 3 → cycle 2, session 'a'
```

  Write each line as its own `it`, with those numbers asserted by `toEqual`/`toBe`.

- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/runner-lifting.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The two rules the tests do not fully determine:
  - After a session whose set `progresses`, with `target` the exact `next` and `shown` its rounded value:

```ts
if (done.weight === shown && done.reps >= reps)      made(target)        // exact value keeps micro-steps
else if (done.weight > shown && done.reps >= reps)   made(done.weight)
else if (done.weight === shown)                      missed()            // current = target, next = target
else                                                 held()              // current = target, next = target
// made(w): current = w, next = w + step, misses = 0
```

  - A `next` set with `progresses` unset (C's triple) shows `max(round(next), round(current) + loading.step)` when `next > current`, else `round(next)`.
  - `why` copy: made and higher on the bar → `Up 2.5 kg: you got all 5 last time.` · made, same on the bar → `Same on the bar: one more good session and it goes up.` · missed → `Same weight: you got 3 of 5 last time.` · held → `Same target as last time.` · first time → `Starting weight.`
- [ ] **Step 4: Run** it again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): run lifting programs by rule`

### Task 3: Runner for the rower

**Files:** Create `src/lib/train/runner-rower.ts`; modify `runner.ts` to dispatch by slot kind. Test `__tests__/runner-rower.test.ts`.

**Interfaces — Consumes:** Task 2 types. **Produces:** `firstPace(rowed: RowedPiece[], totalMeters: number): number`, `formatPace(sec: number): string` (`117.3` → `1:57.3`).

- [ ] **Step 1: Write the failing tests**

```ts
const tenK = { meters: 10000, seconds: 2476.9 }, fiveK = { meters: 5000, seconds: 1190 }
expect(firstPace([fiveK, tenK], 4000)).toBe(119)        // shortest piece at least as long
expect(firstPace([fiveK, tenK], 7500)).toBe(123.8)
expect(firstPace([fiveK], 7500)).toBe(119)              // none long enough → the longest
// first w1-speed: eight 500s, targetPace from firstPace, why mentions the piece used
// finished with avgPace 118.2 → cursor + 1; the next w1-speed (three weeks on) targets 118.2
// a slower average (125) also becomes the next target
// not finished: cursor and paces unchanged
// short version: one 'easy' item of 15 minutes; cursor and paces unchanged; lastSessionOn updated
// optional steady: cursor unchanged; noFasterThan = slowest endurance pace + 10, else firstPace(rowed, 7500) + 10
// optional hard-distance: noFasterThan null
```

- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** `why` copy: repeat → `Hold your last average, 1:58.2, then row the last one as fast as you can.` · first → `First time: a pace you know you can hold, from your 10,000 m.`
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): run rower programs by rule`

### Task 4: Time off, drops and simulation

**Files:** Create `src/lib/train/time-off.ts`. Test `__tests__/{time-off,simulation}.test.ts`.

**Interfaces — Produces:**

```ts
function clearDays(lastSessionOn: string | null, today: string): number     // days strictly between; 0 if null
function applyTimeOff(def, state, today): { state: ProgramState; reason: string | null }
function restartOffer(def, state, today): { days: number; fraction: number } | null
function restartInputs(def, state, fraction): StartInputs    // such that start() opens at fraction × next
function dropOffers(def, state): { lift: string; from: number; to: number }[]
function applyDrop(def, state, lift: string): ProgramState    // next = next × 0.8, misses = 0
```

- [ ] **Step 1: Write the failing tests**

```ts
// rower: last session 7 days ago → no change; 8 days ago → +1.0 s; 15 days ago → +2.0 s,
//   on every stored pace, and rowed pieces slow by the same pace
// strength: 20 days since the last session → null; 21 → { days: 21, fraction: 0.9 }; applyTimeOff leaves it alone
// restart at 0.9 from next = 100: start(def, restartInputs(...)) has next 90 and cursor 0
// three misses on squat → one offer, 100 → 80; applyDrop clears misses; two misses → none
// simulation, 12 weeks × both programs × {perfect, patchy, repeated misses, 4-week break, rough days}, seeded:
//   next never rises after a session that did not make the top set
//   core session keys come out in queue order with none skipped
//   the same inputs give deep-equal output twice
```

  `restartOffer` counts days since the last session (21 = three weeks). `applyTimeOff` uses `clearDays`.

- [ ] **Step 2: Run** `npx vitest run src/lib/train`. Expected: the new files FAIL.
- [ ] **Step 3: Implement** the six functions.
- [ ] **Step 4: Run** it. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): time off, weight drops and long-run simulation`

### Task 5: Coaches

**Files:** Create `src/lib/train/coaches.ts`. Test `__tests__/{coaches,third-program}.test.ts`, fixture
`__tests__/fixtures/kettlebell-program.ts`.

**Interfaces — Produces:**

```ts
type Athlete = { levels: Record<Domain, Level>; goals: Goal[]; daysPerWeek: number
  sessionMinutes: number; kit: string[]; history: { programKey: string; status: 'finished' | 'stopped' }[] }
type Recommendation = { programKey: string; verdict: 'recommended' | 'fits' | 'not-now'; reasons: string[] }
const COACHES: Record<Domain, { name: string; intro: string }>
function recommend(domain: Domain, athlete: Athlete, catalogue: ProgramDefinition[]): Recommendation[]
function goalsFromProfile(archetype: string | null): Goal[]
```

Hard checks: kit, level equal, `coreDaysPerWeek <= daysPerWeek`. Score: +2 per shared goal, +1 if `maxDaysPerWeek >= daysPerWeek`, +1 if minutes fit, +1 finished before, −2 stopped before; ties by name. Top three that pass are `recommended`. Archetypes: `hybrid_fitness` → strength, fitness · `strength_focus` → strength · `endurance_focus` → endurance · `conditioning_focus` → fitness · `longevity` or null → strength, fitness.

- [ ] **Step 1: Write the failing tests**

```ts
// Steven's case (intermediate, 5 days, 60 min, rack + rower): both programs 'recommended'
//   reasons include 'Built for intermediates.' and 'You have the kit: barbell and rack.'
// no barbell_rack → 'not-now' with 'Needs a barbell and rack.'; still returned
// beginner level → 'not-now'; 45 minutes → still recommended, reasons include 'Sessions can run past your 45 minutes.'
// five passing fixtures → exactly three 'recommended', two 'fits'
// output length always equals the shelf length
// third program (the format proof): a two-session kettlebell fixture parses, starts, prescribes, advances
//   and is recommended, with no edit to any engine file
```

- [ ] **Step 2: Run** it. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): coaches recommend programs with reasons`

### Task 6: Week planner

**Files:** Create `src/lib/train/planner.ts`. Test `__tests__/planner.test.ts`.

**Interfaces — Produces:**

```ts
type ActiveProgram = { enrolmentId: string; def: ProgramDefinition; state: ProgramState }
// any completed workout; programKey is null outside Train
type RecentSession = { date: string; programKey: string | null; sessionKey: string | null; variant: 'full' | 'short' }
type Suggestion =
  | { kind: 'session'; enrolmentId: string; sessionKey: string; reasons: string[]; bent: string | null }
  | { kind: 'rest'; reasons: string[] } | { kind: 'done' } | { kind: 'none' }
type Choice = { enrolmentId: string; sessionKey: string; optional: boolean }
function suggestNext(a: { programs: ActiveProgram[]; recent: RecentSession[]; daysPerWeek: number; today: string }):
  { suggestion: Suggestion; instead: Choice[] }
```

Algorithm, in order:

1. No programs → `none`. A session already completed today → `done`.
2. Distinct training days from `today - 6` to yesterday ≥ `daysPerWeek`, or all six previous days trained → `rest`.
3. Candidates are each program's next core session. Drop a hard rower session if a hard rower session was done yesterday. If that leaves none, suggest the rower's `steady` session.
4. `behind = share × (total + 1) − done`, over program core sessions in the last seven days. A short rower
   session is neither hard nor counted here, as it leaves the queue alone. Highest wins (compare with 1e-9 slack); ties to the least recently done, never-done first, then strength.
5. If the winner is a hard rower session, and yesterday was a `heavy` session or the lifting program's next session is `heavy`, take the lifting candidate instead when there is one, unless the rower's `behind ≥ 1`. If there is no alternative, keep it and set `bent`.
6. `instead` always holds every other next core session and every optional session.

- [ ] **Step 1: Write the failing tests**

```ts
// both programs, no history, five days running: 'a', 'w1-speed', 'b', 'c', 'w1-endurance'
//   (day 4 is C, not a row the day before it; day 5 rows because it is a full session behind)
// 28 simulated days at daysPerWeek 5: never two hard rows on consecutive days; at most 5 days in any 7;
//   rower share of core sessions between 0.3 and 0.45
// daysPerWeek 3 reached → 'rest', and instead includes 'steady'
// blank sessions (programKey null) count towards the limit and the six-day run
// only the Pete Plan, hard row yesterday → 'steady'
// C yesterday, rower slightly behind → lifting; rower a full session behind → rower, bent set
// session done today → 'done'
```

- [ ] **Step 2: Run** it. Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): suggest today's session across programs`

### Task 7: Migration and types

**Files:** Create `supabase/migrations/029_train_section.sql`. Modify `src/lib/types/database.types.ts` (tables, functions), `src/lib/__tests__/helpers/fake-supabase.ts` (add `rpc`). Test `src/lib/__tests__/train-migration.test.ts` (text guard in the style of `prescription-ownership.test.ts`).

**Interfaces — Produces:**

- **`train_settings`**: `user_id` PK, `days_per_week` 1–7, `levels` jsonb, `weight_step_kg` numeric default 2.5 (> 0), `updated_at`.
- **`program_enrolments`**: `id`, `user_id`, `program_key`, `program_version`, `domain`, `status` in (`active`,`paused`,`finished`,`stopped`), `inputs`, `state`, `revision` int default 0, `started_on` date, `ended_at`, `created_at`. Unique index on `(user_id, domain) WHERE status = 'active'`.
- **`program_sessions`**: `id`, `user_id`, `enrolment_id`, `workout_id` unique with `ON DELETE CASCADE`, `session_key`, `cycle`, `variant`, `optional` boolean, `prescription`, `state_before`, `state_after`, `outcome`, `reasons`, `finished_at`, `created_at`.
- **`workouts`**: `source` check becomes `('programmed','blank','train')`. Both block-link constraints are recreated to treat `train` as `blank`. Unique index on `(user_id) WHERE source = 'train' AND NOT is_completed`.
- RLS on all three tables: owner only, `USING` and `WITH CHECK (auth.uid() = user_id)`.
- Functions, `SECURITY INVOKER`, `search_path = public`, execute granted to `authenticated` only:

```sql
train_enrol(p_program_key text, p_program_version int, p_domain text, p_inputs jsonb, p_state jsonb,
            p_started_on date, p_replace uuid DEFAULT NULL) RETURNS uuid
train_start_session(p_enrolment_id uuid, p_expected_revision int, p_session jsonb, p_workout jsonb, p_sets jsonb) RETURNS uuid
train_save_result(p_workout_id uuid, p_mode text, p_sets jsonb, p_cardio jsonb, p_outcome jsonb,
                  p_state_after jsonb, p_reasons jsonb, p_completion jsonb) RETURNS void
```

  - `train_enrol` stops `p_replace` (must be the user's, in the same domain) and inserts, in one go.
  - `train_start_session` locks the enrolment, requires `active` and a matching revision, then inserts workout, sets and program session.
  - `train_save_result` locks the enrolment. `finish`: returns quietly if already completed. `correct`: allowed only for that enrolment's latest finished session with none open. Both write sets, cardio log, completion, outcome, `state_after`, the enrolment's `state`, and `revision + 1`.
- Fake: `createFakeSupabase({ rpcs: { name: (args, api) => data } })`, `client.rpc(name, args)` returning `{ data, error }`, with calls recorded in `fake.rpcCalls`.

- [ ] **Step 1: Write the failing guard test:** the SQL enables RLS on each new table, contains no `SECURITY DEFINER`, and contains no `DROP TABLE`, `DELETE FROM` or `TRUNCATE`.
- [ ] **Step 2: Run** it. Expected: FAIL, file missing.
- [ ] **Step 3: Write the migration, types and `rpc` support.** Add the types in the generated file's own shape; keep the hand-written alias block at the end.
- [ ] **Step 4: Prove the SQL on a throwaway Postgres.** In a new scratch folder outside the repo, install `@electric-sql/pglite`, stub `auth.uid()`, the roles and the existing tables with the columns from 001, 026 and 028, and apply 029. Check, showing the output: finishing twice leaves one result and `revision` 1; a stale revision fails and leaves no workout; a second open Train session fails; correcting an older session fails; a train row with a microcycle fails; a second user sees nothing.
- [ ] **Step 5: Run** `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(train): schema and atomic save functions (not applied)`

Do not apply this to the live database here. That is the first gate in Task 13.

### Task 8: Keep the old app out of it

**Files:** Modify `src/app/workout/[id]/page.tsx:29`, `src/components/workout/blank-session.view.ts`, `src/app/session/[id]/page.tsx`, `src/components/data/recent-session.ts`, `src/lib/actions/recalibrate-from-top-set.actions.ts:97`, `src/lib/actions/workout.actions.ts` (`completeWorkout`, `startWorkout`, `swapExercise`, `updateWorkoutDate`). Test `src/lib/actions/__tests__/train-isolation.test.ts`, plus the existing tests for the view helpers.

- [ ] **Step 1: Write the failing tests**

```ts
expect(resolveSessionPage({ source: 'train', is_completed: false, modality: 'LIFTING' }, undefined)).toEqual({ kind: 'train' })
expect(recentSessionHref({ id: 'w1', source: 'train' })).toBe('/train/session/w1')
// recalibrateFromTopSet on a train workout → [] and profiles.training_maxes unchanged
// completeWorkout, startWorkout, swapExercise, updateWorkoutDate on a train workout
//   → { success: false, error: 'Open this session in Train.' } with no writes
```

- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Recalibration returns early unless `source === 'programmed'`. Both old pages redirect train workouts to `/train/session/[id]`. Then read every remaining `from('workouts')` caller (`grep -rln "from('workouts')" src`) and list in the commit body why each is safe: scoped by microcycle, by `source`, or meant to include Train.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(train): keep Train sessions out of blocks and training maxes`

### Task 9: Settings, catalogue and enrolment actions

**Files:** Create `src/lib/actions/train-programs.helpers.ts`, `train-programs.actions.ts`. Test `__tests__/train-programs.{helpers,actions}.test.ts`.

**Interfaces — Produces** (each action returns `Promise<ActionResult<T>>`):

```ts
// helpers
type TrainSettings = { daysPerWeek: number; levels: Record<Domain, Level>; weightStepKg: number }
type BestGuess = { weight: number | null; older: { weight: number; date: string } | null }
function bestFiveRep(sets: { exercise_name: string; actual_reps: number; actual_weight_kg: number; logged_at: string }[],
                     lift: LiftDef, today: string): BestGuess
function validateInputs(def: ProgramDefinition, inputs: StartInputs): string | null
// actions
getTrainSettings(): { settings: TrainSettings; saved: boolean }
saveTrainSettings(input: TrainSettings): null
getCatalogue(): { domain: Domain; coach: { name: string; intro: string }; items: { def: ProgramDefinition; rec: Recommendation }[] }[]
getProgramStart(key: string, today: string): { def: ProgramDefinition; bests: Record<string, BestGuess>
  replaces: { enrolmentId: string; name: string } | null; oldBlock: { id: string; name: string; unlogged: number } | null }
enrol(input: { programKey: string; inputs: StartInputs; startedOn: string; replaceEnrolmentId: string | null
  closeBlockId: string | null }): { enrolmentId: string; blockError: string | null }
setEnrolmentStatus(id: string, status: 'active' | 'paused' | 'stopped'): null
restartEnrolment(id: string, today: string): { enrolmentId: string }
acceptDrop(id: string, lift: string): null
```

- [ ] **Step 1: Write the failing tests**

```ts
// bestFiveRep: 100 × 5 twenty days ago → 100; 90 × 8 → 97.5 (Epley to 5 reps, rounded down to 2.5)
//   only an old set (40 days) → weight null, older filled with its date
//   ignores sets over 10 reps, 'Back Squat (FSL)', 'Back Squat (Warm-up)'; reads 'Overhead Press (Barbell)' for press
// validateInputs: missing, zero or over 500 kg lift → a sentence naming the lift;
//   rower needs 1–3 pieces, one ≥ 5000 m, each pace between 80 and 240 s per 500 m
// settings: unsaved → days from profiles.available_days, both levels 'intermediate', step 2.5, saved false
//   saving never writes to profiles
// enrol: calls train_enrol with state from start(); refuses an active program in the domain without replaceEnrolmentId
//   closeBlockId → closeMesocycle called after enrolling; if that fails the enrolment stands and blockError is set
// pause, stop, restart and drop are refused while that program has an open session
// resume is refused when another program in the domain is active
// restart at 0.9 replaces the old enrolment in one train_enrol call
// oldBlock is null when no mesocycle is active
```

- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** `acceptDrop` updates with `.eq('revision', loadedRevision)` and bumps it. Kit, minutes and goal come from `profiles.equipment_list`, `session_duration_minutes`, `goal_archetype`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): settings, catalogue and enrolment`

### Task 10: Session actions

**Files:** Create `src/lib/actions/train-sessions.helpers.ts`, `train-sessions.actions.ts`. Test `__tests__/train-sessions.{helpers,actions}.test.ts`.

**Interfaces — Produces:**

```ts
// helpers
function parsePace(raw: string): number | 'invalid'                  // 'm:ss.t'; 80–240
function resultFromSets(rx: Prescription, sets: LoggedSet[]): SessionResult
type TrainSessionInput = { kind: 'lifting' }
  | { kind: 'row'; avgPace: number | null; finished: boolean; minutes: number; meters: number | null
      avgHr: number | null; rpe: number | null }
// actions
getTrainHome(today: string): { openWorkoutId: string | null; settingsSaved: boolean
  programs: { enrolmentId: string; name: string; domain: Domain; cycle: number; restart: { days: number } | null
              drops: { lift: string; name: string; from: number; to: number }[] }[]
  suggestion: Suggestion; today: { enrolmentId: string; full: Prescription; short: Prescription } | null
  instead: { enrolmentId: string; programName: string; rx: Prescription }[] }
startTrainSession(input: { enrolmentId: string; sessionKey: string; variant: 'full' | 'short'; today: string }): { workoutId: string }
getTrainSession(workoutId: string): { workout: WorkoutWithSets; rx: Prescription; programName: string; enrolmentId: string
  finished: boolean; correctable: boolean; reasons: string[] }
saveTrainSet(input: { workoutId: string; setId: string; reps: number; weightKg: number; today: string }): { isPr: boolean }
finishTrainSession(workoutId: string, input: TrainSessionInput, today: string): { reasons: string[] }
correctTrainSession(workoutId: string, input: TrainSessionInput, sets: { id: string; reps: number; weightKg: number }[]): { reasons: string[] }
discardTrainSession(workoutId: string): null
getEnrolmentPage(id: string): { def: ProgramDefinition; state: ProgramState; status: string
  history: { workoutId: string; date: string; name: string; variant: string; reasons: string[] }[]
  bests: { label: string; value: string; date: string }[] }
```

- [ ] **Step 1: Write the failing tests**

```ts
expect(parsePace('1:57.3')).toBe(117.3); expect(parsePace('1:57,3')).toBe(117.3)
for (const bad of ['157', '1:75', '0:50', '5:00', '']) expect(parsePace(bad)).toBe('invalid')
// start: one train_start_session call; sets carry target_reps and target_weight_kg; workout has source 'train',
//   no microcycle, no inventory link; state_before already includes applyTimeOff
// start with a session open → returns that workoutId, no new call
// start accepts only the next core session or an optional one, else 'That session is not next in this program.'
// finish lifting with nothing logged → 'Log at least one set, or discard this session.'
// finish: state_after equals advance(...) from state_before; a retry after a lost reply succeeds with the same reasons
// session started Monday, first set logged Tuesday → completed_date Tuesday; row → today
// intervals marked finished without a pace → 'Enter your average pace.'
// row: cardio_logs gets avg_pace_sec_per_km = pace × 2, cardio_type 'INTERVALS' | 'STEADY' | 'HARD_DISTANCE' | 'EASY',
//   device_source 'train'
// correct: recomputes from state_before, only when correctable
// discard removes sets, then the workout; enrolment untouched; refused when finished
// none of these call completeWorkout, advanceBlockPointer or recalibrateFromTopSet
```

- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** The client sends what was lifted, never state: the server recomputes the prescription and `advance`. The first logged set moves the workout's `scheduled_date` to that set's `today`, as `dateEmptySession` does for blank sessions, and finishing copies it to `completed_date`. `recent` for the planner is every completed workout in the last 14 days, left-joined to `program_sessions`.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): start, log, finish and correct sessions`

### Task 11: Catalogue and start screens

**Files:** Create `src/app/train/layout.tsx` (as `dashboard/layout.tsx`, header "Train"), `src/app/train/settings/page.tsx`, `src/app/train/catalogue/page.tsx`, `src/app/train/catalogue/[key]/page.tsx`, `src/app/train/catalogue/[key]/start/page.tsx`; `src/components/train/{SettingsForm,ProgramCard,ProgramRules,StartForm}.tsx`, `start-form.state.ts`. Modify `src/components/ui/bottom-nav.tsx`: add Train (`Dumbbell` icon, `/train`) after Dashboard. Test `src/components/train/__tests__/start-form.state.test.ts`.

**Interfaces — Produces:** `buildInputs(fields): { inputs: StartInputs } | { errors: Record<string, string> }` and `previewFirstSession(def, inputs, loading): Prescription`.

- [ ] **Step 1: Write the failing tests:** `'62,5'` becomes 62.5; a blank lift gives an error on that field; a row of `10000` m and `41:16.9` becomes `{ meters: 10000, seconds: 2476.9 }`; the preview for a best squat of 85 shows a top set of 77.5.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement** the state helpers and screens:
  - **Catalogue:** one shelf per domain with the coach's name and intro; recommended first; "Not a fit right now" items stay visible and openable.
  - **Program page:** card, every session in the cycle, rules, `gaps` under "Rules we added", and author with source link.
  - **Start:** older bests as a hint (`Best: 82.5 kg on 12 Oct`), never filled in. If a program is replaced, say which. If `oldBlock` exists, a ticked box: `Close "HYPERTROPHY Block 7". Your history stays. Its 36 unlogged sessions will be marked as missed.`
- [ ] **Step 4: Run** `npm test && npm run build && npx eslint src/app/train src/components/train`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(train): catalogue, program and start screens`

### Task 12: Today, session and program screens

**Files:** Create `src/app/train/page.tsx`, `src/app/train/session/[workoutId]/page.tsx`, `src/app/train/programs/[enrolmentId]/page.tsx`; `src/components/train/{TrainHome,PrescriptionView,LiftingLogger,RowLogger,SessionResult,EnrolmentActions}.tsx`, `train-session.state.ts`. Test `__tests__/train-session.state.test.ts`.

**Interfaces — Consumes:** `callAction`, `guardUnload`, `localDateString` from `blank-session.state.ts`; `RestTimer`, `suggestRestSeconds`. **Produces:** a `trainSetsReducer` with set status `planned | saving | saved | failed`, and `canFinish(sets): { ok: true; unlogged: number } | { ok: false; reason: string }`.

- [ ] **Step 1: Write the failing tests:** sets start `planned` with target reps and weight filled in; a failed save keeps the typed values and can be retried; `canFinish` refuses with a set `saving` or `failed`; with planned sets left it allows finishing and reports how many.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement:**
  - **`/train`** renders `TrainHome`, a client component that calls `getTrainHome(localDateString())`, because only the phone knows the date. First visit without settings shows the settings form.
  - **Today card:** session, items with `why`, Start, Rough day. Rough day swaps to the short version with the button `I feel fine, give me the full one`. "Or do instead" lists the others. An open session replaces the card with Resume. A `bent` note shows under the reasons.
  - **Offers:** restart → `You have not done this for 24 days. Start over at 90% of your last weights?` with Start over / Carry on. Drop → `Three misses in a row on squat. Drop from 100 to 80 kg?`
  - **Lifting:** tap a set to confirm it as planned, or edit first; rest timer after each.
  - **Row:** shows reps, rests and target; asks for average pace, a "Finished every rep" switch (on), and optional heart rate and effort.
  - **Finishing** with unlogged sets asks once, then shows "What changes next time" from `reasons`. The latest finished session offers Correct.
- [ ] **Step 4: Run** `npm test && npm run build && npx eslint src/app/train src/components/train`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(train): today, logging and program screens`

### Task 13: Check the whole thing and release

- [ ] **Step 1:** Run `/simplify` over the branch. Re-run `npm test && npm run build`. Commit if anything changed.
- [ ] **Step 2: Gate, ask Steven:** apply migration 029 to the live database, and create a separate test account for the walk-through so his own data is never used.
- [ ] **Step 3:** Compare the live `workouts` constraints with those the migration replaces, then apply it through the Supabase MCP. Regenerate the types and re-append the alias block. Run `npm test`. Check with a SELECT that existing `workouts` row counts per `source` are unchanged.
- [ ] **Step 4: Walk through as the test account** on a 390 × 844 screen on the local dev server, with a screenshot of each: settings, catalogue, start both programs, log Madcow A with one missed lift, finish and read the reasons, rough day on the next session, a 500 m interval row, correct it, pause and restart a program. Check the database rows for that account after each save.
- [ ] **Step 5:** Open `/dashboard`, `/data` and a blank session on the test account to confirm they still work.
- [ ] **Step 6:** Update the repo's `CLAUDE.md` (Train architecture, migration range, test count). Commit.
- [ ] **Step 7: Gate, ask Steven:** merge and push to `main`. Then confirm that the deployment is ready and `/train` loads.
- [ ] **Step 8:** Ask Steven whether to remove the test account. Delete only its rows, by user id, and only with a yes.
