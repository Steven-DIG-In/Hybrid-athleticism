# Catalogue batch 1 (plans that end, sessions by time, running) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add three programs, each run as its source designs it: Concept2 2k 12-week, NHS Couch to 5K and Hal Higdon Intermediate 5K. To do that, the existing queue engine learns plans that end, sessions set by time, pace memory by workout shape, and running as a new kind of training.

**Architecture:** This is approach A from the design: one engine. New slot kinds (`pieces`, `test`, `run-walk`) are prescribed and advanced by a new pure module, `src/lib/train/runner-cardio.ts`. `runner.ts` sends sessions there by slot kind, so the old `intervals`/`distance`/`ramp` paths are not touched. A definition with `weeks` gives each session a `week` and stops at the end. Its final save writes `finished: true` into the state, and `train_save_result` (migration 033) finishes the enrolment in the same transaction. Logging generalises `rowOutcome` behind the same `RowInput`.

**Tech Stack:** TypeScript 5, zod, Next.js 16 App Router, React 19, Supabase Postgres (plpgsql), Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-19-catalogue-batch-1-design.md`. Program tables:
- `.superpowers/sdd/2026-12-17-catalogue/research-rower.md` §1 (Concept2 2k 12-week)
- `.superpowers/sdd/2026-12-19-catalogue-expansion/research-running.md` §1 (NHS) and §6d (Higdon)
- Higdon's week table (missing from the notes) was read from https://www.halhigdon.com/plans/intermediate-5k-km.pdf on 2026-12-19.

## Global Constraints

- `src/lib/train/` stays pure: no import from `src/lib/ai/`, Supabase or Next.
- Madcow, Pete Plan v1 and v2 keep every number and behaviour. Their only edit is a new `licence: { kind: 'unchecked', … }` field (v2 inherits it from v1).
- Tests of those programs pass unchanged. The only edits to existing tests are:
  - the domain lists in Task 9 (adding `run`);
  - `coaches.test.ts` 'holds Pete Plan version 2 back' looks up `pete-plan` by key (Task 4);
  - the kettlebell fixture gains `licence` (Task 1).
- Every new definition and state field is optional, so stored states and prescriptions parse unchanged. Only `licence` is required on definitions.
- Weeks are places in the queue, never dates. A missed session rolls to the next picked day, and a plan simply takes longer.
- A session of a new kind marked not finished stays next and keeps its target. An unfinished final test or race does not end the program.
- Copy when a plan ends (exact): `That was the last session of <program name>. Program finished.`
- Copy when correcting that session as not finished (exact): `This session finished the program, so it stays finished.`
- All saves go through `train_enrol`, `train_start_session` and `train_save_result`. Migration 033 is applied by the controller through the Supabase MCP after review; then the types are regenerated and the hand-written alias block re-appended.
- No in-app timer in this batch: the watch or the erg monitor does the timing.
- Running shows no pace target, except "5K race pace" from an optional target 5K time (Higdon 400s only).
- Distances: Higdon uses its own km version, shown in km.
- Re-check every program table against its live page before committing its definition:
  - https://www.concept2.com/training/plans/2k-erg-test-12-week
  - https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/
  - https://www.halhigdon.com/training-programs/5k-training/intermediate-5k/ and https://www.halhigdon.com/plans/intermediate-5k-km.pdf
- Checks run against live data use a temporary account that is deleted afterwards. Layouts are checked at 820 × 1180 and 1180 × 820.
- `npx tsc --noEmit` already has errors in `src/lib/actions/__tests__/{endurance-roundtrip,inventory-allocation-pointer,workout-start-rebind}.test.ts` and `tests/e2e`. They are not ours; no new ones may appear.

## Review Focus

1. **Correcting the final test after the program has finished:** the numbers change, the program stays finished, and "not finished" is refused by the form, the action and the SQL. Tests in Tasks 6 and 7.
2. **Marking the final test or race not finished:** it stays next, the program stays active, and nothing is planned past it. Tests in Tasks 2 and 3.
3. **Doing Concept2's week-1 optional 5,000 m before the week-1 test:** it shows no target, sets the steady memory, and the queue does not move. Test in Task 2.
4. **Picking 4 days for Concept2 in week 12:** the fourth day offers week 12's steady row only before the last session; after the end nothing is planned. Test in Task 3.
5. **Old enrolments:** a stored Pete Plan or Madcow state with no new fields parses, prescribes and plans exactly as before. Covered by the unchanged tests and one new parse test in Task 1.
6. **Repeat this week at the first run, or with a session open:** refused with a sentence, and nothing changes. Test in Task 11.

---

# Release 1: engine + Concept2 2k 12-week

### Task 1: Definition and state format

**Files:**
- Modify: `src/lib/train/format.ts`
- Modify: `src/lib/train/catalogue/madcow-5x5.ts`, `src/lib/train/catalogue/pete-plan.ts` (add `licence` only)
- Modify: `src/lib/train/__tests__/fixtures/kettlebell-program.ts` (add `licence`)
- Create: `src/lib/train/__tests__/fixtures/timed-rower-program.ts`
- Test: `src/lib/train/__tests__/format.test.ts` (new)

**Interfaces:**
- Produces, in `format.ts`:
  - `licenceSchema = z.object({ kind: z.enum(['open','personal','reserved','unclear','unchecked']), note: z.string().min(1), attribution: z.string().nullable() })`, `type Licence`.
  - `pieceSchema = z.object({ meters?: positive, seconds?: positive, restSec: min(0) })`. Exactly one of `meters`/`seconds`. `restSec` is 0 after the last piece. `type Piece`.
  - Slot `{ kind: 'pieces', pieces: Piece[] (min 1), note: string }` and slot `{ kind: 'test', meters: positive, label: 'test' | 'race', note: string }`, both added to `slotSchema`.
  - `sessionDefSchema` gains `week?: int ≥ 1`.
  - `programSchema` gains:
    - `licence: licenceSchema` (required)
    - `weeks?: int ≥ 1`
    - `extraByWeek?: literal(true)` (picked days beyond `coreDaysPerWeek` take the current week's optional session)
    - `startRows?: boolean` (default: `domain === 'rower'`)
    - `timeOffSchema` gains `{ kind: 'none' }`.
  - `programStateSchema` gains:
    - `shapes?: record(string, { pace: number, reps: int ≥ 1 })`
    - `lastTest?: { meters: positive, seconds: positive }`
    - `finished?: literal(true)`
  - `PrescribedItem` gains:
    - `{ kind: 'pieces'; sport: 'row' | 'run'; pieces: Piece[]; targetPace: number | null; note: string; why: string }`
    - `{ kind: 'test'; sport: 'row' | 'run'; meters: number; label: 'test' | 'race'; lastPace: number | null; note: string; why: string }`
  - `Prescription` gains `week?: number`.
  - `SessionResult` gains `{ kind: 'cardio'; finished: boolean; avgPace: number | null; seconds: number | null; meters: number | null }`. `avgPace` is seconds per 500 m and is used only on the rower.
- `superRefine` rules added (message text is the implementer's):
  - with `weeks`: every core session has a `week`; core weeks run 1…`weeks` without gaps or going backwards; the last core session is in week `weeks`; sessions per week ≤ `coreDaysPerWeek`; every optional session has a `week` in 1…`weeks`.
  - without `weeks`: no session has a `week`, and there is no `extraByWeek`.
  - `extraByWeek` and `extraSession` are never both set.
  - `pieces`/`test` slots never share a program with `ramp`/`intervals`/`distance`.
  - a `pieces` slot with more than one piece has equal pieces (same `meters`/`seconds`, same `restSec`, last `restSec` 0).
- Madcow and Pete Plan v1: `licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null }`.
- Fixture `timedRowerProgram` (key `timed-rower`, name `Timed Rower`):
  - shape: rower, `weeks: 2`, `coreDaysPerWeek: 2`, `maxDaysPerWeek: 3`, `extraByWeek: true`, `startRows: false`, `timeOff: { kind: 'none' }`, licence unchecked.
  - sessions: `w1-test` (test 2000), `w1-a` (4 × 240 s, rest 120), `w2-a` (5 × 240 s, rest 120), `w2-test` (test 2000).
  - optional: `w1-steady` (week 1, one piece of 5000 m), `w2-steady` (week 2, one piece of 1800 s).

- [ ] **Step 1: Write the failing tests** in `format.test.ts`:
  - `existing definitions parse unchanged`: `programSchema.parse` of Madcow, Pete v1 and v2 deep-equals the object; `petePlanV2.licence` equals `petePlan.licence`.
  - `a stored state without the new fields parses`: `{ cursor: 3, lifts: {}, paces: { 'w1-speed': 112 }, rowed: [{ meters: 5000, seconds: 1200 }], lastSessionOn: '2026-12-01' }` parses, with `shapes`/`lastTest`/`finished` undefined.
  - `the timed rower fixture parses`.
  - Rejections, one `it` each: a core session without a week; weeks 1, 3 (a gap); the last core session in week 1 of 2; an optional session in week 3 of 2; `extraByWeek` without `weeks`; `extraByWeek` with `extraSession`; a `week` in a plan without `weeks`; a `pieces` slot beside an `intervals` slot in one program; pieces of 240 s and 180 s in one slot; a piece with both `meters` and `seconds`; a piece with neither; a definition without `licence`.
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/format.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, `licence` on the three existing definitions and the fixture, and the fixture file.
- [ ] **Step 4: Run** `npx vitest run src/lib/train`. Expected: PASS, with every existing test unchanged.
- [ ] **Step 5: Commit** `feat(train): definitions can end, set pieces by time, hold tests, and record their licence`

### Task 2: The cardio runner

**Files:**
- Create: `src/lib/train/runner-cardio.ts`
- Modify: `src/lib/train/runner.ts`, `src/lib/train/runner-rower.ts` (export the pace wording only), `src/lib/train/numbers.ts`
- Test: `src/lib/train/__tests__/runner-cardio.test.ts` (new)

**Interfaces:**
- `numbers.ts`: `clock(sec: number): string`, whole seconds. `336 → "5:36"`, `1665 → "27:45"`, `3750 → "1:02:30"`.
- `runner-rower.ts`: `export function paceReason(avg: number, target: number | null): string`. It is the four sentences `advanceRower` uses today, word for word. `advanceRower` calls it, and its output does not change.
- `runner-cardio.ts`:
  - `shapeKey(pieces: Piece[]): string`. Returns `'single'` for one piece; otherwise `${p.meters ? 'm' + p.meters : 't' + p.seconds}/r${p.restSec}` from the first piece. Examples: `t240/r120`, `m500/r120`.
  - `startCardio(def, inputs: StartInputs): ProgramState` gives `{ cursor: 0, lifts: {}, paces: {}, rowed: [], lastSessionOn: null, shapes: {} }`.
  - `prescribeCardio(def, state, session, meta: { week?: number; cycle; optional; variant; loading }): Prescription`.
  - `advanceCardio(def, state, rx, result, on): { state: ProgramState; reasons: string[] }`. The result must be `{ kind: 'cardio' }` unless the variant is `'short'`.
- `runner.ts` (routing is by slot kind; the old paths are unchanged):
  - `usesCardioSlots(def): boolean`: any session holds `pieces`, `test` or `run-walk`.
  - `needsRows(def): boolean` is `def.startRows ?? def.domain === 'rower'`.
  - `currentWeek(def, state): number` is `1` at cursor 0, else `def.sessions[min(cursor, len) - 1].week`.
  - `optionalNow(def, state): SessionDef[]` is `def.optional` without `weeks`, `[]` when `state.finished`, otherwise the optionals whose `week === currentWeek`.
  - `start` uses `startCardio` when `usesCardioSlots`.
  - `nextSessionKey`: with `weeks`, `def.sessions[min(cursor, len - 1)]` (never wraps).
  - `prescribe` passes `week: session.week` into `rx.week` for cardio sessions.
  - `advance` routes cardio sessions to `advanceCardio`.
- Prescribing a rower `pieces` slot, with `key = shapeKey(pieces)` and `m = state.shapes?.[key]`:

  | Case | `targetPace` | `why` |
  |---|---|---|
  | `m`, more than one piece, same reps | `m.pace` | `Same workout as last time: aim to beat your average, ${formatPace(m.pace)}.` |
  | `m`, more pieces than `m.reps` | `m.pace` | `More pieces than last time: hold your average, ${formatPace(m.pace)}.` |
  | `m`, fewer pieces | `m.pace` | `Aim at your average from last time, ${formatPace(m.pace)}.` |
  | `m`, single piece | `m.pace` | `Aim at your average from your last steady row, ${formatPace(m.pace)}.` |
  | no `m`, intervals, `lastTest` set | `round1(lastTest.seconds / lastTest.meters * 500)` | `First time at this workout: your ${metres(lastTest.meters)} test pace, ${pace}.` |
  | no `m`, otherwise (incl. any single piece) | `null` | `First time: row at a pace you can hold to the end. Your average sets the target for next time.` |

- A `test` slot has no target:
  - `lastPace` is the `lastTest` pace or `null`;
  - `why` is `Last time: ${formatPace(lastTest.seconds)}, ${formatPace(pace)} per 500 m.`, or `Your time sets the pace for the interval sessions that follow.` when there is no last test.
- The short variant is `[{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }]` and `hard: false`, as the rower has it today.
- Advance (`lastSessionOn = on` always):

  | Case | State | Reason |
  |---|---|---|
  | short | — | `Easy row done. Your planned session is still next.` |
  | not finished, with a target | — | `Not finished, so this session is still next and your target stays at ${formatPace(target)}.` |
  | not finished, no target | — | `Not finished, so this session is still next.` |
  | finished `pieces` | `shapes[key] = { pace: round1(avgPace), reps }` | `paceReason(avg, target)` |
  | finished `test` | `lastTest = { meters, seconds }` | `${metres(meters)} test: ${formatPace(seconds)}, ${formatPace(pace)} per 500 m.` (race: `race`) |
  | core and finished | `cursor + 1` | — |
  | optional and finished | shapes written, cursor unchanged | reason + ` It does not move your program.` |
  | with `weeks`, new `cursor === def.sessions.length` | `finished: true` | append `That was the last session of ${def.name}. Program finished.` |

- [ ] **Step 1: Write the failing tests** with `timedRowerProgram` (named as below; values are exact):
  - `starts with no rows and an empty pace memory`: `start(def, { bests: {}, rowed: [] })` equals the state above.
  - `a finished test records its time and moves on`: result `{ kind: 'cardio', finished: true, avgPace: 112.5, seconds: 450, meters: 2000 }` gives `lastTest {2000, 450}`, cursor 1, reasons `['2,000 m test: 7:30.0, 1:52.5 per 500 m.']`.
  - `first intervals aim at the latest test pace`: `w1-a` gives `targetPace 112.5` and the first-time why.
  - `intervals with no test and no memory have no target`.
  - `finished intervals are remembered by shape, not by session`: after `w1-a` at 110, `shapes['t240/r120']` is `{ pace: 110, reps: 4 }`; `w2-a` prescribes 110 with the "More pieces" why.
  - `the same shape and reps asks to beat it`.
  - `not finished stays next and keeps the target`.
  - `an optional steady row writes the single memory and never moves the queue`.
  - `every single piece shares one memory`: `w2-steady` (1800 s) targets the pace from `w1-steady` (5000 m).
  - `a first steady row has no target, even after a test`.
  - `the last core session finishes the plan`: from cursor 3, a finished test gives cursor 4, `finished: true`, and a last reason of `'That was the last session of Timed Rower. Program finished.'`.
  - `an unfinished last session does not finish the plan`.
  - `a rough day keeps the session next and sets nothing`.
  - `a prescription carries its week, and the queue never wraps`: at cursor 4, `nextSessionKey` is `'w2-test'`.
  - `optional sessions follow the week of the last finished core session`: cursors 0, 1, 2 give `['w1-steady']`; cursor 3 gives `['w2-steady']`; finished gives `[]`.
  - `shapeKey`: the three examples above.
  - `clock` and `paceReason` examples (`paceReason(110, null)` is `'Average 1:50.0. That is your target next time.'`).
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/runner-cardio.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** to the tables above.
- [ ] **Step 4: Run** `npx vitest run src/lib/train`. Expected: PASS, with `runner-rower`, `simulation` and `third-program` unchanged.
- [ ] **Step 5: Commit** `feat(train): sessions by time and tests, paced from the same workout last time`

### Task 3: Plans that end, and optional sessions by week, in the planner

**Files:**
- Modify: `src/lib/train/schedule.ts`
- Test: `src/lib/train/__tests__/schedule.test.ts`

**Interfaces:**
- `coreDays(def, days)` returns `days` only when `def.extraSession === undefined && !def.extraByWeek`.
- `planSessions` takes `state: Pick<ProgramState, 'cursor'> & Partial<Pick<ProgramState, 'lastSessionOn'>>`, which Task 14 needs.
- Slots are kept only when they get a session:
  - a queued place `cursor + q ≥ def.sessions.length` (with `weeks`) is dropped;
  - an extra day under `extraByWeek` takes the optional of week `p === 0 ? 1 : def.sessions[p - 1].week`, where `p = cursor + q`. If `p ≥ length`, or that week has no optional, it is dropped.
- `earliest`/`latest` are worked out from the kept slots. For programs without `weeks`, every slot is kept, so the output is identical.

- [ ] **Step 1: Write the failing tests** (today Mon 2026-12-21, timed-rower fixture with `coreDaysPerWeek: 2`; Concept2 cases are added in Task 4):
  - `a plan with weeks plans nothing after its last session`: cursor 2, days [1,3,5] gives keys `['w2-a', 'w2-test']` and nothing more.
  - `an extra picked day takes the current week's optional session`: cursor 0, days [1,2,4] (core [1,4], extra Tue) gives `w1-test` Mon, `w1-steady` Tue (extra), `w1-a` Thu, `w2-a` next Mon, `w2-steady` next Tue (extra), `w2-test` next Thu, then nothing.
  - `the last week's optional is offered only before the last session`: cursor 3, days [1,2,4] gives `w2-test` Mon, then nothing.
  - `isNext is the first queued session, not an extra`.
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/schedule.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/lib/train`. Expected: PASS, with every existing schedule test unchanged.
- [ ] **Step 5: Commit** `feat(train): a plan that ends plans nothing past its last session; optional days follow the week`

### Task 4: Concept2 2k, 12 weeks

Re-check the table against https://www.concept2.com/training/plans/2k-erg-test-12-week before committing.

**Files:**
- Create: `src/lib/train/catalogue/concept2-2k.ts`
- Modify: `src/lib/train/catalogue/index.ts` (`ALL_VERSIONS`), `src/components/train/program-text.ts` (`PROGRAM_SHORT['concept2-2k-12-week'] = 'C2'`), `src/lib/train/__tests__/coaches.test.ts` (find `pete-plan` by key in 'holds Pete Plan version 2 back'; no asserted value changes)
- Test: `src/lib/train/__tests__/concept2-2k.test.ts` (new), `src/lib/train/__tests__/schedule.test.ts`

**Interfaces:** `concept2TwoK12: ProgramDefinition`.
- Identity and fit:
  - `key 'concept2-2k-12-week'`, `version 1`, `name 'Concept2 2k, 12 weeks'`, `domain 'rower'`, `author 'Concept2'`, `sourceUrl` as above;
  - `level 'intermediate'`, `goals ['fitness']`, `coreDaysPerWeek 3`, `maxDaysPerWeek 4`, `typicalMinutes 45`, `kit ['rower']`.
- Structure and rules settings:
  - `weeks 12`, `extraByWeek true`, `startRows false`, `timeOff { kind: 'none' }`;
  - `lifts {}`, `startStepsBelowBest 0`, `dropOffer null`;
  - `licence { kind: 'personal', note: 'Concept2 plans are free to use for your own training. Not cleared for a public release.', attribution: null }`.
- Sessions: core keys `w{n}-d{1..3}`, optional `w{n}-steady`.
- Names:
  - `Week n: 2,000 m test`
  - `Week n: C x M min` (e.g. `Week 1: 4 x 4 min`)
  - `Week n: 5,000 m steady`
- `hard`: tests and intervals `true`, steady `false`.
- Pieces: `C` equal pieces of `M × 60` s, rest `R × 60` s, 0 after the last.
- Steady: one piece of the metres, note `'At a consistent pace.'`.
- Test: `{ kind: 'test', meters: 2000, label: 'test', note: 'Do not start too fast: row it evenly, or start 1 to 2 seconds per 500 m slower and finish faster.' }`.

| Week | D1 | D2 | D3 | D4 (optional) |
|---|---|---|---|---|
| 1 | test 2000 | 4 x 4/2 | 6 x 2/1 | 5000 |
| 2 | 4 x 4/2 | 3 x 6/3 | 6 x 2/1 | 5000 |
| 3 | 5 x 4/2 | 3 x 6/3 | 8 x 2/1 | 6000 |
| 4 | 5 x 4/2 | 3 x 6/3 | 8 x 2/1 | 6000 |
| 5 | 6 x 4/2 | 4 x 6/3 | 10 x 2/1 | 8000 |
| 6 | 6 x 4/2 | 4 x 6/3 | 10 x 2/1 | 8000 |
| 7 | 6 x 3/2 | 4 x 5/3 | 12 x 1/1 | 10000 |
| 8 | 6 x 2/2 | 4 x 4/3 | test 2000 | 10000 |
| 9-12 | weeks 5-8 written out in full | | | |

Pieces are given as count x work minutes / rest minutes.

- `description`: `'A 12-week plan that builds to a 2,000 m test: three sessions a week of intervals set by time, and an optional steady row. Weeks 9 to 12 repeat weeks 5 to 8. Each workout is paced off your average the last time you did it.'`
- `spacing`: `'Three sessions a week, and a steady row on a fourth day if you want one.'`
- `rules` (source):
  1. `Warm up for 5 to 10 minutes, starting easy and building to moderate, with a few short harder bursts near the end.`
  2. `Rest between pieces is very easy rowing, not stopping.`
  3. `Keep the stroke rate between 24 and 34 strokes a minute.`
  4. `Aim at your average pace from the last time you did that workout. The same workout again: try to go faster. More pieces than last time: hold the same pace.`
  5. `The average pace of an interval session is the average of its work pieces, not the rests.`
  6. `In a 2,000 m test, do not start too fast: row it evenly, or start 1 to 2 seconds per 500 m slower and finish faster.`
  7. `Day 4 is optional, for those who want to row four times a week.`
- `gaps` (ours):
  1. `The "intermediate" tag is ours; the source names no level.`
  2. `The source gives no first pace. The first time at an interval workout you aim at your latest 2,000 m test pace. A steady row has no target the first time; your average sets it.`
  3. `All steady rows share one target, whatever their distance.`
  4. `A session marked not finished stays next and keeps its target. The source has no rule for missed or unfinished sessions.`
  5. `Day 4 belongs to its week: it is offered once that week's day 1 is done (week 1's from the start) until the next week's day 1 is done, and on a fourth picked day. It never moves the plan, but its average sets your steady target. The last week's day 4 is offered only before the last session.`
  6. `Weeks 9 to 12 are weeks 5 to 8 again, written out. Finishing week 12's test finishes the program.`
  7. `The source gives no rule for time away; nothing changes.`

- [ ] **Step 1: Write the failing tests:**
  - `writes out every session`: 36 core and 12 optional sessions. A summary per week (`test2000`, `4x240/120`, `steady5000`) equals the table for weeks 1-8. Weeks 9-12 summaries equal weeks 5-8. Keys are unique. `week` is 1..12, three per week.
  - `runs from the first test to the finish`: start, then advance all 36 core sessions finished (test 450 s; intervals at 110). Checks:
    - `w1-d2` targets 112.5 (the test pace);
    - `w2-d1` (4 × 4/2 again) says "Same workout as last time";
    - `w3-d1` (5 × 4/2) says "More pieces than last time";
    - the state ends with `finished: true`, cursor 36;
    - the last reason is `'That was the last session of Concept2 2k, 12 weeks. Program finished.'`.
  - schedule: cursor 34, days [1,2,4,6], today Mon gives `w12-d2` Mon, `w12-steady` Tue (extra), `w12-d3` Thu, then nothing. Cursor 0 with the same days gives `w1-d1`, `w1-steady` (extra), `w1-d2`, `w1-d3`.
  - `is on the rower shelf next to the Pete Plan`: `recommend('rower', athlete(5 days, intermediate, kit rower), CATALOGUE)` lists `concept2-2k-12-week` as `recommended`.
- [ ] **Step 2: Run** `npx vitest run src/lib/train`. Expected: FAIL.
- [ ] **Step 3: Implement** the definition with small builders (`test()`, `timed(count, min, restMin)`, `steady(m)`), register it, and add the short name.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): Concept2 2k 12-week plan, as Concept2 sets it`

### Task 5: Logging sessions by time and tests

**Files:**
- Modify: `src/lib/actions/train-sessions.helpers.ts`, `src/lib/actions/train-session-reads.helpers.ts` (`rowBests` gains tests), `src/lib/scheduling/train-load.ts`
- Test: `src/lib/actions/__tests__/train-sessions.helpers.test.ts`, `src/lib/scheduling/__tests__/train-load.test.ts`

**Interfaces:**
- `RowInput` gains `seconds?: number | null`: the exact time to 0.1 s for a single piece or a test. When it is given, the server sets `minutes = round2(seconds / 60)`.
- `CardioLog.cardio_type` becomes `'INTERVALS' | 'STEADY' | 'HARD_DISTANCE' | 'EASY' | 'TEST' | 'RACE' | 'RUN_WALK' | 'TEMPO'`.
- `plannedMinutes(rx: Prescription): number | null`. It is the total of `pieces` set by time, rests included, in minutes to 0.1 (4 × 4/2 → 22). It is `null` when any piece is by distance.
- `rowOutcome(rx, input)`: if `rx` holds `pieces`/`test`/`run-walk`, it hands off to a new `cardioOutcome`. The old path is untouched.
- `cardioOutcome` refuses, in this order:
  1. `'Say whether you finished the session.'`
  2. a single piece or test without `seconds` or `minutes`: `'Enter your time.'`
  3. a rower single piece by time, finished, without `meters`: `'Enter the distance you rowed.'`
  4. rower intervals finished without `avgPace`: `'Enter your average pace.'`
  5. the existing `ROW_CHECKS`, and `PACE_ERROR` outside 80-240 s per 500 m.
- `cardioOutcome` result for rower intervals:
  - `avgPace` = typed;
  - `meters` = finished ? (by distance: the sum; by time: `round(workSeconds / avgPace * 500)`) : given;
  - `seconds` = `minutes × 60`.
- `cardioOutcome` result for a single piece or test:
  - `seconds` = given;
  - `meters` = finished and (test or by distance) ? prescribed : given;
  - `avgPace` = meters ? `round1(seconds / meters * 500)` : null.
- Cardio log: `avg_pace_sec_per_km = avgPace × 2`. `cardio_type`: rower intervals `INTERVALS`, rower single `STEADY`, test `TEST` (race `RACE`), short `EASY`.
- `rowInputFrom` for `outcome.kind === 'cardio'`: `finished` from the outcome; `seconds` from `outcome.seconds` for single pieces and tests; `avgPace` only for rower intervals; `meters` is `null` when the app worked it out (finished and prescribed or derived).
- `sameRow` stays as written.
- `rowBests` also lists the fastest finished test per distance as `{ label: '2,000 m test', value: formatPace(seconds), date }`.
- `trainSessionLoad` name: a session with a `test` slot is `Test row`; otherwise `Interval row` / `Steady row` as today.

- [ ] **Step 1: Write the failing tests:**
  - `logs timed intervals at the typed average of the work pieces`: 4 × 4/2, `{ finished: true, avgPace: 112.5, minutes: 22 }` gives result `{ kind: 'cardio', finished: true, avgPace: 112.5, seconds: 1320, meters: 4267 }` and cardio `{ cardio_type: 'INTERVALS', duration_minutes: 22, distance_km: 4.267, avg_pace_sec_per_km: 225 }`.
  - `refuses finished intervals without an average pace`.
  - `logs a test to the tenth of a second`: `{ finished: true, seconds: 450, minutes: 7.5, meters: null }` gives `avgPace 112.5, meters 2000`, `cardio_type 'TEST'`.
  - `an unfinished test keeps the distance typed`.
  - `a steady row by time needs its distance when finished`.
  - `plannedMinutes` is 22 for 4 × 4/2 and null for a 5,000 m piece.
  - `rowInputFrom` round-trips each case (`sameRow` true).
  - train-load: `Test row` scores `totalLoad` 7; Concept2 `w1-d2` 6; `w1-steady` 4; Pete names unchanged.
- [ ] **Step 2: Run** `npx vitest run src/lib/actions/__tests__/train-sessions.helpers.test.ts src/lib/scheduling`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): log sessions by time and tests: finished, time, distance, average pace`

### Task 6: Migration 033 and the actions around a finished program

**Files:**
- Create: `supabase/migrations/033_train_plans_that_end.sql`
- Modify: `src/lib/actions/train-sessions.actions.ts`, `src/lib/actions/train-session-reads.helpers.ts` (`isCorrectable`), `src/lib/actions/train-sessions.helpers.ts` (`TrainHomeProgram.weeks`, `TrainSessionView.endsProgram`), `src/lib/actions/train-programs.helpers.ts` (`FRIENDLY`, `validateInputs`), `src/lib/actions/train-programs.actions.ts` (`cleanInputs` uses `needsRows`)
- Test: `src/lib/__tests__/train-finish-migration.test.ts` (new), `src/lib/actions/__tests__/train-sessions.actions.test.ts`, `src/lib/actions/__tests__/train-programs.helpers.test.ts`

**Interfaces:**
- `isCorrectable` allows `status === 'finished' && row.state_after?.finished === true`, alongside today's `'active'`; the other conditions stay.
- `TrainSessionView.endsProgram: boolean` is `enrolment.status === 'finished' && state_after.finished === true`.
- `correctTrainSession` refuses `{ kind: 'row', finished: false }` when `endsProgram`, with `STAYS_FINISHED = 'This session finished the program, so it stays finished.'`, before any write.
- `FRIENDLY` gains `['program stays finished', STAYS_FINISHED]`.
- `getTrainHome`: `optional: optionalNow(def, state).map(prescribe…)`, `weeks: def.weeks ?? null`.
- `startTrainSession` accepts `nextSessionKey` or `optionalNow(def, state)` keys only.
- `validateInputs`/`cleanInputs` ask for rows only when `needsRows(def)`.
- The migration SQL (a decision, written in full):

```sql
-- Train: a plan that ends finishes its enrolment.
-- See docs/superpowers/specs/2026-12-19-catalogue-batch-1-design.md, "Weeks and the end".
--
-- Replaces train_save_result (029) with the same arguments. Two changes:
--   1. A save whose new state says the plan is complete ("finished": true) finishes an
--      active enrolment (status 'finished', ended_at now()) in the same transaction.
--   2. A correction may rewrite the session that finished a program, on the finished
--      enrolment. Its new state must still say finished: a correction never reopens it.
-- Nothing here ever sets an enrolment back to active. The rest is 029's text.
--
-- Apply as ONE TRANSACTION. Changes no existing row: no stored state says "finished" yet.
-- Grants are restated; CREATE OR REPLACE keeps them, so who may call it does not change.

CREATE OR REPLACE FUNCTION public.train_save_result(
    p_workout_id UUID,
    p_mode TEXT,
    p_sets JSONB,
    p_cardio JSONB,
    p_outcome JSONB,
    p_state_after JSONB,
    p_reasons JSONB,
    p_completion JSONB
) RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_user_id UUID := auth.uid();
    v_enrolment_id UUID;
    v_enrolment_status TEXT;
    v_enrolment_state JSONB;
    v_is_completed BOOLEAN;
    v_session public.program_sessions%ROWTYPE;
    v_latest_id UUID;
    v_updated INT;
    v_sets JSONB := COALESCE(NULLIF(p_sets, 'null'::jsonb), '[]'::jsonb);
    v_cardio JSONB := NULLIF(p_cardio, 'null'::jsonb);
    -- An absent key is NULL here, and means not finished: COALESCE keeps IF NOT v_completes from skipping.
    v_completes BOOLEAN := COALESCE((p_state_after -> 'finished') = 'true'::jsonb, FALSE);
BEGIN
    IF v_user_id IS NULL THEN
        RAISE EXCEPTION 'not authenticated';
    END IF;
    IF p_mode IS NULL OR p_mode NOT IN ('finish', 'correct') THEN
        RAISE EXCEPTION 'unknown mode';
    END IF;

    SELECT enrolment_id INTO v_enrolment_id
    FROM public.program_sessions
    WHERE workout_id = p_workout_id AND user_id = v_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'session not found';
    END IF;

    SELECT status, state INTO v_enrolment_status, v_enrolment_state
    FROM public.program_enrolments
    WHERE id = v_enrolment_id AND user_id = v_user_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'enrolment not found';
    END IF;

    SELECT is_completed INTO v_is_completed
    FROM public.workouts
    WHERE id = p_workout_id AND user_id = v_user_id AND source = 'train'
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'session not found';
    END IF;

    SELECT * INTO v_session
    FROM public.program_sessions
    WHERE workout_id = p_workout_id AND user_id = v_user_id
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'session not found';
    END IF;

    IF p_mode = 'finish' THEN
        IF v_session.finished_at IS NOT NULL THEN
            RETURN;
        END IF;
        IF p_completion ->> 'completed_at' IS NULL OR p_completion ->> 'completed_date' IS NULL THEN
            RAISE EXCEPTION 'completion missing';
        END IF;
    ELSE
        IF v_enrolment_status = 'finished' THEN
            -- Only the session that finished it can be corrected, and it stays finished.
            IF (v_session.state_after -> 'finished') IS DISTINCT FROM 'true'::jsonb THEN
                RAISE EXCEPTION 'enrolment not active';
            END IF;
            IF NOT v_completes THEN
                RAISE EXCEPTION 'program stays finished';
            END IF;
        ELSIF v_enrolment_status <> 'active' THEN
            RAISE EXCEPTION 'enrolment not active';
        END IF;
        IF NOT v_is_completed OR v_session.finished_at IS NULL THEN
            RAISE EXCEPTION 'session not correctable';
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.program_sessions
            WHERE enrolment_id = v_enrolment_id AND user_id = v_user_id AND finished_at IS NULL
        ) THEN
            RAISE EXCEPTION 'session still open';
        END IF;

        SELECT id INTO v_latest_id
        FROM public.program_sessions
        WHERE enrolment_id = v_enrolment_id AND user_id = v_user_id AND finished_at IS NOT NULL
        ORDER BY finished_at DESC, created_at DESC
        LIMIT 1;
        IF v_latest_id <> v_session.id THEN
            RAISE EXCEPTION 'session not correctable';
        END IF;

        IF v_enrolment_state IS DISTINCT FROM v_session.state_after THEN
            RAISE EXCEPTION 'session not correctable';
        END IF;
    END IF;

    UPDATE public.exercise_sets AS es
    SET actual_reps = s.reps,
        actual_weight_kg = s.weight_kg,
        logged_at = COALESCE(es.logged_at, now())
    FROM jsonb_to_recordset(v_sets) AS s(id UUID, reps SMALLINT, weight_kg NUMERIC)
    WHERE es.id = s.id AND es.workout_id = p_workout_id AND es.user_id = v_user_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> jsonb_array_length(v_sets) THEN
        RAISE EXCEPTION 'set not found';
    END IF;

    IF v_cardio IS NOT NULL THEN
        UPDATE public.cardio_logs AS c
        SET cardio_type = v.cardio_type,
            duration_minutes = v.duration_minutes,
            distance_km = v.distance_km,
            avg_pace_sec_per_km = v.avg_pace_sec_per_km,
            avg_heart_rate_bpm = v.avg_heart_rate_bpm,
            perceived_effort_rpe = v.perceived_effort_rpe,
            device_source = 'train'
        FROM jsonb_to_record(v_cardio) AS v(
            cardio_type TEXT, duration_minutes NUMERIC, distance_km NUMERIC,
            avg_pace_sec_per_km NUMERIC, avg_heart_rate_bpm SMALLINT, perceived_effort_rpe NUMERIC
        )
        WHERE c.workout_id = p_workout_id AND c.user_id = v_user_id;
        IF NOT FOUND THEN
            INSERT INTO public.cardio_logs
                (workout_id, user_id, cardio_type, duration_minutes, distance_km,
                 avg_pace_sec_per_km, avg_heart_rate_bpm, perceived_effort_rpe, device_source)
            SELECT p_workout_id, v_user_id, v.cardio_type, v.duration_minutes, v.distance_km,
                   v.avg_pace_sec_per_km, v.avg_heart_rate_bpm, v.perceived_effort_rpe, 'train'
            FROM jsonb_to_record(v_cardio) AS v(
                cardio_type TEXT, duration_minutes NUMERIC, distance_km NUMERIC,
                avg_pace_sec_per_km NUMERIC, avg_heart_rate_bpm SMALLINT, perceived_effort_rpe NUMERIC
            );
        END IF;
    END IF;

    IF p_mode = 'finish' THEN
        UPDATE public.workouts
        SET is_completed = TRUE,
            completed_at = (p_completion ->> 'completed_at')::timestamptz,
            completed_date = (p_completion ->> 'completed_date')::date,
            actual_duration_minutes = round((p_completion ->> 'duration_minutes')::numeric)::int
        WHERE id = p_workout_id AND user_id = v_user_id;
    ELSIF v_cardio IS NOT NULL THEN
        UPDATE public.workouts
        SET actual_duration_minutes = round((v_cardio ->> 'duration_minutes')::numeric)::int
        WHERE id = p_workout_id AND user_id = v_user_id;
    END IF;

    UPDATE public.program_sessions
    SET outcome = p_outcome,
        state_after = p_state_after,
        reasons = p_reasons,
        finished_at = COALESCE(finished_at, now())
    WHERE id = v_session.id AND user_id = v_user_id;

    -- The save that completes a plan finishes an active enrolment. SET sees the old row,
    -- so a finished one keeps its ended_at and is never set back to active.
    UPDATE public.program_enrolments
    SET state = p_state_after,
        revision = revision + 1,
        status = CASE WHEN status = 'active' AND v_completes THEN 'finished' ELSE status END,
        ended_at = CASE WHEN status = 'active' AND v_completes THEN now() ELSE ended_at END
    WHERE id = v_enrolment_id AND user_id = v_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.train_save_result(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB)
    FROM public, anon;
GRANT EXECUTE ON FUNCTION public.train_save_result(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB)
    TO authenticated;
```

- [ ] **Step 1: Write the failing tests:**
  - `train-finish-migration.test.ts`, in the style of `train-migration.test.ts`:
    - no `drop table` / `delete from` / `truncate` / `security definer`, and no UPDATE/INSERT outside the function;
    - the header says "one transaction";
    - `CREATE OR REPLACE FUNCTION public.train_save_result(` with the 8 arguments in 029's order;
    - `SECURITY INVOKER`, `SET search_path = public`, `auth.uid()`;
    - contains `RAISE EXCEPTION 'program stays finished'`, `THEN 'finished' ELSE status END` and `THEN now() ELSE ended_at END`;
    - does not match `/THEN\s+'active'/`;
    - still contains `'session not correctable'`, `'session still open'` and `v_enrolment_state IS DISTINCT FROM v_session.state_after`;
    - restates the REVOKE and GRANT lines.
  - actions:
    - `finishing the last session of a plan saves a state that says finished` (the mocked `rpc` gets `p_state_after.finished === true`);
    - `the session that finished a program can be corrected on the finished enrolment` (`getTrainSession` gives `correctable: true, endsProgram: true`);
    - `refuses not finished when correcting the session that finished the program` (the error is `STAYS_FINISHED`; `rpc` is not called);
    - `the home card offers only this week's optional session`;
    - `starting another week's optional session is refused` (`'That session is not next in this program.'`);
    - `Concept2 starts with no rows`.
  - helpers: `friendlyTrainError('program stays finished')` equals `STAYS_FINISHED`; `validateInputs(concept2, { bests: {}, rowed: [] })` is `null`.
- [ ] **Step 2: Run** `npx vitest run src/lib/__tests__/train-finish-migration.test.ts src/lib/actions`. Expected: FAIL.
- [ ] **Step 3: Implement** the SQL file and the action changes. Do **not** apply the migration; the controller does that in Task 8.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): finishing a plan's last session finishes the program (migration 033)`

### Task 7: The screens for timed sessions, tests and finished programs

**Files:**
- Modify: `src/components/train/program-text.ts`, `row-log.state.ts`, `RowForm.tsx`, `RowCorrection.tsx`, `HomeCard.tsx`, `train-home.state.ts`, `EnrolmentScreen.tsx`, `ProgramRules.tsx`, `StartForm.tsx`, `start-form.state.ts`
- Test: `src/components/train/__tests__/{program-text,row-log.state,train-home.state,start-form.state}.test.ts`

**Interfaces:**
- `program-text.ts`:
  - `describePieces(pieces: Piece[]): string[]` gives `'4 × 4:00, 2:00 rest'`, `'5,000 m'`, `'30:00'`.
  - `describePrescribed` for `pieces`:
    - more than one piece: title `'Intervals'`, lines = `describePieces` + `Target: ${formatPace} per 500 m` when a target is set, then `note` if any;
    - a single piece: title `'Steady'`, same lines.
  - `describePrescribed` for `test`: title `'Test'` (race: `'Race'`), lines `[metres(meters), note]`.
  - `outlineSession`/`describeSession` cover the new slots. The outline note for rower pieces is `'The target pace depends on your rows before this one.'`; tests get none.
  - `shapeLabel(key: string): string`: `'t240/r120'` gives `'4:00 pieces, 2:00 rest'`; `'single'` gives `'Steady rows'`.
  - `licenceLine(l: Licence): string` per kind:

    | Kind | Text |
    |---|---|
    | `open` | `'Open licence.'` |
    | `personal` | `'For personal use only.'` |
    | `reserved` | `'All rights reserved: for personal use only.'` |
    | `unclear` | `'Licence unclear.'` |
    | `unchecked` | `'Licence not checked yet.'` |

    `ProgramRules` shows this line, the note, and `attribution` when not null.
- `row-log.state.ts`:
  - `rowKind` adds `'timed'` (`pieces` with more than one piece) and `'piece'` (a single piece or a test).
  - `finishedLabel(rx)`: intervals/timed `'Finished every piece'`, test `'Finished the test'`, piece `'Finished the whole piece'`; the old `'intervals'` keeps `'Finished every rep'`.
  - `'timed'`: a pace field as for intervals; minutes prefilled with `plannedMinutes`; metres optional when not finished.
  - `'piece'`: a time field (`m:ss.t`), required, prefilled with the piece's time when it is set by time; sends `seconds` and `minutes = round2(seconds / 60)`. The metres field is hidden when finished and the piece is by distance or a test, required when finished and by time, and optional otherwise. Shows `That is ${formatPace} per 500 m.`
- `RowForm` gains `finishedLocked?: boolean`, which hides the switch and keeps `finished: true`. `RowCorrection` passes `view.endsProgram`.
- `train-home.state.ts`:
  - `weekLabel(rx, weeks: number | null): string`: `'Week 2 of 12'`, else `'Cycle n'`. `HomeCard` uses it.
  - `progressLine(def, state, status): string | null`: `'Week 2 of 12. Next: Week 2: 3 x 6 min.'`; finished gives `'Finished all 12 weeks.'`; no `weeks` gives `null`. `EnrolmentScreen` shows it under the status.
  - `currentNumbers` for `usesCardioSlots` programs: rows = the last test (`{ label: '2,000 m test', value: formatPace(seconds) }`), then each `shapes` entry as `{ label: shapeLabel(key), value: '${formatPace} per 500 m' }`. With no rows, `EnrolmentScreen` hides the block.
  - `restartQuestion` for programs with `weeks`: `'Start over from week 1? Your targets are cleared; your history stays.'`
- `start-form.state.ts`: `initialFields` gives `rows: needsRows(def) ? [one] : []`. `StartForm` shows the rows block only when `needsRows`.

- [ ] **Step 1: Write the failing tests** with the exact values above:
  - `describePieces` cases; `describePrescribed` of a 4 × 4/2 item with target 112.5, and of a test;
  - the existing `'says something for every session of every program'` now includes Concept2;
  - `shapeLabel`; `licenceLine` for all five kinds;
  - `shownMinutes(4×4/2)` is `'22'`; `buildRowInput` finished without a pace gives `errors.pace`;
  - a test with `'7:30.0'` gives `{ finished: true, avgPace: null, minutes: 7.5, seconds: 450, meters: null, avgHr: null, rpe: null }`;
  - `weekLabel`, `progressLine` (active and finished), `currentNumbers` for Concept2 with `lastTest` and one shape;
  - `initialFields(concept2).rows` is `[]`.
- [ ] **Step 2: Run** `npx vitest run src/components/train`. Expected: FAIL.
- [ ] **Step 3: Implement** the helpers, then the components. Keep the existing Train look.
- [ ] **Step 4: Run** `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): show and log sessions by time and tests; a finished program says so`

### Task 8: Release 1 verification (controller steps)

- [ ] **Step 1:** `npm test`, `npm run build`, `npm run lint` are green; `npx tsc --noEmit` shows only the already-known errors.
- [ ] **Step 2:** Before applying, check the live database through the MCP.
  - Constraints: if any CHECK touches `domain` or `cardio_type`, stop and widen it in 033.
    ```sql
    SELECT conrelid::regclass, conname, pg_get_constraintdef(oid)
    FROM pg_constraint
    WHERE contype = 'c'
      AND conrelid IN ('public.program_enrolments'::regclass, 'public.program_sessions'::regclass,
                       'public.train_days'::regclass, 'public.train_day_moves'::regclass,
                       'public.cardio_logs'::regclass);
    ```
  - Function text: `SELECT pg_get_functiondef('public.train_save_result(uuid,text,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure);` matches 029's.
- [ ] **Step 3:** Apply 033 through the MCP as one transaction.
  - Regenerate the types and re-append the hand-written alias block; expect no diff in `train_save_result`'s signature.
  - `SELECT status, count(*) FROM program_enrolments GROUP BY 1` gives the same counts as before.
- [ ] **Step 4:** Walk through with a temporary account at 820 × 1180 and 1180 × 820:
  - pick 4 rowing days and start Concept2 (no rows asked);
  - week 1: log the test, see the day-2 target equal the test pace, mark an interval session not finished (it stays next), and do the 4th-day steady row;
  - with `execute_sql` on that account only, set its state cursor to 35 (and raise `revision`); log the final test and see "Program finished" and the program under past programs;
  - correct the final test: it can be corrected, no "Finished" switch shows, and the program stays finished;
  - delete the account.
- [ ] **Step 5:** Whole-branch review, then merge to `main` and push on Steven's yes; check the deployment is READY.

---

# Release 2: running + Couch to 5K + repeat this week

### Task 9: Running as a kind of training

**Files:**
- Modify: `src/lib/train/format.ts` (`domainSchema = z.enum(['strength', 'rower', 'run'])`), `src/lib/train/coaches.ts`, `src/components/train/program-text.ts`, `src/components/train/TrainCalendar.tsx` (`iconOf`: run gives `getModalityMiniConfig('CARDIO', 'run')`), `src/components/train/TrainHome.tsx` (`'Strength, rowing and running programs.'`), `src/components/train/EnrolmentScreen.tsx` (numbers title: strength `'Next top weights'`, rower `'Target paces'`, run `'Your times'`), `src/lib/actions/train-sessions.actions.ts` (`getEnrolmentPage` bests: strength gives `liftBests`, else `rowBests`), `src/lib/scheduling/train-load.ts` (sport word `run` for the run domain: `Interval run` / `Steady run` / `Test run`)
- Modify tests that spell out every domain (add `run`, nothing else): `dashboard.state.test.ts`, `train-days.state.test.ts`, `train-programs.helpers.test.ts`, `train-programs.actions.test.ts`, `train-sessions.actions.test.ts`, `coaches.test.ts`, `third-program.test.ts`, `program-text.test.ts`
- Test: those files, plus `train-load.test.ts`

**Interfaces:**
- `COACHES.run = { name: 'Running coach', intro: 'Builds running fitness, one run at a time.' }`.
- `DOMAIN_LABELS` becomes an explicit record `{ strength: 'Strength', rower: 'Rower', run: 'Running' }`.
- `DOMAIN_SHORT.run = 'Run'`; `DOMAIN_ACTIVITY.run = 'running'`.
- Settings default `run: 'intermediate'`, via `levelsBy`; old rows without `run` read as intermediate.
- Isolation from the old planner needs no change: it goes by `workouts.source = 'train'` (`train-isolation.helpers.ts`), and runs are `modality: 'CARDIO'`. No database CHECK on domain exists (verified in Task 8).

- [ ] **Step 1: Write the failing tests:**
  - `domainSchema.options` equals `['strength','rower','run']`;
  - the three label records;
  - `COACHES.run`;
  - `settingsFromRow({ levels: { strength: 'beginner', rower: 'advanced' }, … }).levels.run` is `'intermediate'`;
  - `spokenDay` says `'running planned'`;
  - `getTrainHome` days are `{ strength, rower, run: [] }`;
  - `trainSessionLoad` for a run session named `Steady run` gives `totalLoad` 4 with `lower_body` in its muscle groups.
- [ ] **Step 2: Run** `npm test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): running is a kind of training with its own shelf, coach, days and level`

### Task 10: Run/walk blocks and logging runs

**Files:**
- Modify: `src/lib/train/format.ts`, `src/lib/train/runner-cardio.ts`, `src/lib/actions/train-sessions.helpers.ts`, `src/components/train/program-text.ts`, `row-log.state.ts`, `RowForm.tsx`, `FinishedSession.tsx`
- Test: `runner-cardio.test.ts`, `train-sessions.helpers.test.ts`, `program-text.test.ts`, `row-log.state.test.ts`

**Interfaces:**
- Slot `{ kind: 'run-walk', blocks: { kind: 'run' | 'walk'; seconds: positive; label?: string }[] (min 1) }`, allowed only in the `run` domain (superRefine).
- Item `{ kind: 'run-walk'; blocks; totalSec: number; why: string }`. `why` is `'Run and walk for the times shown. Your watch or a timer keeps the time.'`
- Run items carry `sport: 'run'` and `targetPace: null`.
- The `easy` item gains `sport?: 'run'`. The short version for runs reads `'Short version: 15 easy minutes.'`, and its done reason is `'Easy run done. Your planned session is still next.'`.
- `advanceCardio` for runs:
  - finished core: `cursor + 1`, `'Done. That moves you on to the next session.'`;
  - test or race: `lastTest` with reason `` `5K test: ${clock(seconds)}.` `` (race: `5K race`);
  - not finished: stays, with `'Not finished, so this session is still next.'`;
  - the end of the plan is as in Task 2.
- `describeRunWalk(blocks): string[]`. Repeated run+walk pairs are grouped, labels are kept, and the total comes last. Week 1 gives `['Warm-up walk 5:00', 'Run 1:00, walk 1:30: 7 times', 'Run 1:00', 'Cool-down walk 5:00', 'Total 28:30']`.
- Logging runs:
  - `rowKind` is `'timed'` for `run-walk` and multi-piece runs: minutes prefilled with the planned total when known, metres optional, no pace field.
  - Single run pieces and run tests are `'piece'`: time required; metres prefilled with the prescribed distance (editable, optional) when by distance; a test's metres are hidden when finished.
  - Shows `That is ${clock(secPerKm)} per km.` when both are given.
  - Server: `avg_pace_sec_per_km = round1(seconds / (meters / 1000))` when metres are known; refuse `'That pace is not realistic. Check the distance and the time.'` outside 150–900 s per km.
  - `cardio_type`: `run-walk` `RUN_WALK`, multi-piece run `INTERVALS`, single run piece `rx.hard ? 'TEMPO' : 'STEADY'`, test `TEST`, race `RACE`.
- `FinishedSession` fallback for runs: `'What you ran was not saved with this session.'`

- [ ] **Step 1: Write the failing tests:**
  - `describeRunWalk` for weeks 1, 3 and 5 run 3 (`['Warm-up walk 5:00', 'Run 20:00', 'Cool-down walk 5:00', 'Total 30:00']`);
  - a finished run/walk moves on; an unfinished one stays;
  - a run/walk log `{ finished: true, minutes: 28.5, meters: 3900 }` gives cardio `RUN_WALK`, `distance_km 3.9`, `avg_pace_sec_per_km 438.5`;
  - a run with no distance gives a pace of `null`;
  - a run/walk slot in a rower program is rejected.
- [ ] **Step 2: Run** the affected test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): run/walk sessions, and logging a run: finished, time, distance if you have it`

### Task 11: Repeat this week

**Files:**
- Modify: `src/lib/train/format.ts` (`repeatWeek?: literal(true)`, requires `weeks`), `src/lib/train/runner.ts`, `src/lib/actions/train-programs.actions.ts`, `src/components/train/train-home.state.ts`, `src/components/train/EnrolmentScreen.tsx`
- Test: `runner-cardio.test.ts`, `train-programs.actions.test.ts`, `train-home.state.test.ts`

**Interfaces:**
- `repeatWeek(def, state): ProgramState` sets `cursor` to the index of the first core session of `currentWeek(def, state)`. It changes nothing else.
  - It throws `'nothing to repeat'` at cursor 0 or when finished.
  - It throws `'this program has no week to repeat'` without `def.repeatWeek`.
- `repeatTrainWeek(enrolmentId: string): Promise<ActionResult<null>>` follows `acceptDrop`'s order:
  1. `loadLiveEnrolment`;
  2. `hasOpenSession` gives `dbFail('session still open')`;
  3. the definition;
  4. offer checks, failing with `'There is no week to repeat yet.'`;
  5. `writeEnrolment(ctx, row, { state })`; a lost race gives `CHANGED`.
- No SQL: it is the same revision-checked write as other enrolment changes. Afterwards the last session can no longer be corrected, as after a weight drop.
- `repeatWeekOffer(page: Pick<EnrolmentPage,'def'|'state'|'status'>): { week: number } | null` gives an offer only when `def.repeatWeek`, the status is live, `cursor > 0` and the plan is not finished.
- The UI shows a `Repeat week ${n}` button, then a `ConfirmPanel`: question `` `Go back to the first run of week ${n}? Nothing you logged changes.` ``, yes `` `Repeat week ${n}` ``, no `'Keep going'`.

- [ ] **Step 1: Write the failing tests:**
  - `repeatWeek`: cursor 4 (week 2, run 2 next) gives 3; cursor 3 (week 1 done) gives 0; cursor 0 throws; a definition without the flag throws; `lastSessionOn` and `shapes` are unchanged.
  - action: success writes with `.eq('revision', r)` and `revision r + 1`; an open session is refused; a lost race gives `CHANGED`.
  - `repeatWeekOffer` cases.
- [ ] **Step 2: Run** the affected test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): repeat this week, where the source allows it`

### Task 12: NHS Couch to 5K

Re-check the table against https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/ before committing.

**Files:**
- Create: `src/lib/train/catalogue/nhs-couch-to-5k.ts`
- Modify: `catalogue/index.ts`, `program-text.ts` (`PROGRAM_SHORT['nhs-couch-to-5k'] = 'C5'`)
- Test: `src/lib/train/__tests__/couch-to-5k.test.ts` (new)

**Interfaces:** `nhsCouchTo5k: ProgramDefinition`.
- Identity and fit:
  - `key 'nhs-couch-to-5k'`, `version 1`, `name 'NHS Couch to 5K'`, `domain 'run'`, `author 'NHS'`, `sourceUrl` as above;
  - `level 'beginner'`, `goals ['fitness', 'endurance']`, `coreDaysPerWeek 3`, `maxDaysPerWeek 3`, `typicalMinutes 35`, `kit []`.
- Structure and rules settings: `weeks 9`, `repeatWeek true`, `startRows false`, `timeOff { kind: 'none' }`, `optional []`, `lifts {}`, `dropOffer null`.
- `licence`:
  - `kind: 'open'`
  - `note: 'Open Government Licence v3.0 (NHS website terms 3.4 and 3.6). It must not suggest NHS endorsement (3.11). The name "Couch-to-5K" is also a registered trademark of another company: check it before any public release.'`
  - `attribution: 'Contains public sector information licensed under the Open Government Licence v3.0. Based on the NHS Couch to 5K plan. Not endorsed by the NHS.'`
- Sessions: keys `w{n}-r{1..3}`, names `Week n, run r`, all `hard: false`.
- Each session is one `run-walk` slot: `{walk 300, label 'Warm-up walk'}`, then the blocks below, then `{walk 300, label 'Cool-down walk'}`.

  | Week | Runs | Blocks (R/W in seconds) | Total with walks |
  |---|---|---|---|
  | 1 | 1-3 | (R60 W90) ×7, R60 | 28:30 |
  | 2 | 1-3 | (R90 W120) ×5, R90 | 29:00 |
  | 3 | 1-3 | R90 W90 R180 W180 R90 W90 R180 | 25:00 |
  | 4 | 1-3 | R180 W90 R300 W150 R180 W90 R300 | 31:30 |
  | 5 | 1 | R300 W180 R300 W180 R300 | 31:00 |
  | 5 | 2 | R480 W300 R480 | 31:00 |
  | 5 | 3 | R1200 | 30:00 |
  | 6 | 1 | R300 W180 R480 W180 R300 | 34:00 |
  | 6 | 2 | R600 W180 R600 | 33:00 |
  | 6 | 3 | R1500 | 35:00 |
  | 7 | 1-3 | R1500 | 35:00 |
  | 8 | 1-3 | R1680 | 38:00 |
  | 9 | 1-3 | R1800 | 40:00 |

- `description`: `'A 9-week plan from walking to running 30 minutes without stopping. Three runs a week of running and walking set by time, each with a 5-minute walk to warm up and to cool down.'`
- `spacing`: `'Three runs a week, with a rest day between each.'`
- `rules`:
  1. `Each run starts with a 5-minute warm-up walk and ends with a 5-minute cool-down walk.`
  2. `Stretch before and after each run.`
  3. `Take a rest day between runs.`
  4. `If you need to, repeat any run or week.`
- `gaps`:
  1. `A run marked not finished stays next, so you do it again. The source lets you repeat any run.`
  2. `"Repeat this week" goes back to the first run of the week you are in, or of the week you just finished.`
  3. `The plan sets no pace or distance. Log the distance if you want it.`
  4. `The source has no rule for time away: the plan carries on where you left it.`

- [ ] **Step 1: Write the failing tests:**
  - 27 sessions; totals in seconds per session equal `[1710×3, 1740×3, 1500×3, 1890×3, 1860, 1860, 1800, 2040, 1980, 2100, 2100×3, 2280×3, 2400×3]`;
  - every session starts and ends with a 300 s labelled walk;
  - `repeatWeek` is set;
  - a full run of 27 finished sessions ends with `'That was the last session of NHS Couch to 5K. Program finished.'`;
  - an unfinished w9-r3 leaves it next and active;
  - `recommend('run', beginner athlete, CATALOGUE)` recommends it;
  - the attribution is shown by `ProgramRules` (via `licenceLine` and its fields).
- [ ] **Step 2: Run** `npx vitest run src/lib/train`. Expected: FAIL.
- [ ] **Step 3: Implement** with a builder `rw(...blocks)` that adds the warm-up and cool-down walks.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): NHS Couch to 5K, run/walk by time over nine weeks`

### Task 13: Release 2 verification (controller steps)

- [ ] **Step 1:** `npm test`, `npm run build`, `npm run lint` are green; `npx tsc --noEmit` shows only the known errors.
- [ ] **Step 2:** Walk through with a temporary account at both iPad sizes:
  - Settings shows "Running level" and the catalogue has a Running shelf;
  - with running set to beginner, start Couch to 5K with 3 picked days;
  - the session screen lists the blocks and the total;
  - log a run (finished, no distance), then an unfinished one (it stays next);
  - "Repeat week 1" goes back and needs confirming;
  - the dashboard, calendar and week strip show "Run", and the load bar counts it;
  - delete the account.
- [ ] **Step 3:** Whole-branch review, then merge and push on his yes; check the deployment is READY. Tell Steven his running level defaults to intermediate, so Couch to 5K shows as "Not a fit right now" until he sets running to beginner.

---

# Release 3: Hal Higdon Intermediate 5K

### Task 14: Recovery by distance, race pace from a target 5K, rest before a test or race

**Files:**
- Modify: `src/lib/train/format.ts`, `runner-cardio.ts`, `schedule.ts`, `time-off.ts` (`restartInputs` carries `targetFiveK`), `src/lib/actions/train-programs.helpers.ts`, `src/lib/actions/train-programs.actions.ts`, `src/components/train/{program-text.ts,start-form.state.ts,StartForm.tsx,train-home.state.ts}`
- Test: `format.test.ts`, `runner-cardio.test.ts`, `schedule.test.ts`, `time-off.test.ts`, `train-programs.helpers.test.ts`, `start-form.state.test.ts`, `program-text.test.ts`

**Interfaces:**
- `pieceSchema` gains `recoveryMeters?: positive`. When it is set, `restSec` is 0, and the last piece has neither.
- `shapeKey` uses `/rm${recoveryMeters}` when present (e.g. `m400/rm400`).
- The `pieces` slot gains `showRacePace?: literal(true)`.
- `sessionDefSchema` gains `restDaysBefore?: int ≥ 1`.
- `programSchema` gains `askTargetFiveK?: literal(true)`.
- `StartInputs` gains `targetFiveK?: number | null` (seconds), and the state gains `targetFiveK?: positive`.
- `startCardio` copies `targetFiveK` when given.
- `validateInputs`: if given, it must be 720–3600 s, else `'Enter a 5K time between 12:00 and 60:00, like 28:00.'`.
- The `pieces` item gains `racePace: number | null`, seconds per km: `state.targetFiveK / 5` when the slot has `showRacePace` and a target is set.
- `describePrescribed` adds `` `Your 5K race pace: ${clock(racePace)} per km. Run these faster.` `` (28:00 gives `5:36`).
- `describePieces` gives `'5 × 400 m, 400 m jog or walk to recover'`.
- `planSessions`: a queued session with `restDaysBefore n` takes no slot dated on or before `prev + n` days. `prev` is the previous kept queued slot's date, or `state.lastSessionOn` for the next session. Skipped slots are dropped.
- Start form: `targetField = 'target-5k'`, label `'Target 5K time (optional)'`, hint `'Like 28:00. It shows your 5K race pace on the 400 m repeats.'`; it is parsed with `parseTime`. `currentNumbers` adds `{ label: 'Target 5K', value: '28:00 (5:36 per km)' }`.

- [ ] **Step 1: Write the failing tests:**
  - `shapeKey` of 5 × 400 m with 400 m recovery is `m400/rm400`;
  - race pace is 336 with a target of 1680, and null without one;
  - `validateInputs` with 600 is refused, with null it is fine;
  - `restartInputs` keeps `targetFiveK`;
  - schedule with Higdon-like data: last done Thu, days [2,3,4,6,7] (Tue, Wed, Thu, Sat, Sun), next session `restDaysBefore 2` gives Sun, not Sat; last done the Tuesday before gives Sat;
  - old programs plan unchanged;
  - `describePieces` recovery wording;
  - start-form parsing of `'28:00'` gives 1680.
- [ ] **Step 2: Run** the affected test files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): recovery by distance, a target 5K for race pace, and rest before a test or race`

### Task 15: Hal Higdon Intermediate 5K

Re-check against https://www.halhigdon.com/training-programs/5k-training/intermediate-5k/ and the km PDF before committing; the workout notes were read through a summarising fetch.

**Files:**
- Create: `src/lib/train/catalogue/higdon-intermediate-5k.ts`
- Modify: `catalogue/index.ts`, `program-text.ts` (`PROGRAM_SHORT['higdon-intermediate-5k'] = 'HH'`)
- Test: `src/lib/train/__tests__/higdon-5k.test.ts` (new)

**Interfaces:** `higdonIntermediate5k: ProgramDefinition`.
- Identity and fit:
  - `key 'higdon-intermediate-5k'`, `version 1`, `name 'Hal Higdon Intermediate 5K'`, `domain 'run'`, `author 'Hal Higdon'`;
  - `level 'intermediate'`, `goals ['fitness', 'endurance']`, `coreDaysPerWeek 5`, `maxDaysPerWeek 5`, `typicalMinutes 40`, `kit []`.
- Structure and rules settings: `weeks 8`, `startRows false`, `askTargetFiveK true`, `timeOff { kind: 'none' }`, `optional []`.
- `licence { kind: 'reserved', note: '© Hal Higdon, LLC. All rights reserved. For personal use; ask Hal Higdon, LLC before any public release.', attribution: null }`.
- 38 sessions; weeks 4 and 8 have four, because the source rests on their Saturday.
- Keys: `w{n}-easy-a`, `w{n}-speed`, `w{n}-easy-b`, `w{n}-sat`, `w{n}-long`, `w4-test`, `w8-race`.
- Names: `Week n: 4.8 km easy`, `Week n: 5 x 400 m`, `Week n: 30 min tempo`, `Week n: 4.8 km fast`, `Week n: 8.1 km long run`, `Week 4: 5K test`, `Week 8: 5K race`.

| Wk | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 1 | 4.8 easy | 5 × 400 | 4.8 easy | 4.8 easy | 8.1 long |
| 2 | 4.8 easy | 30 min tempo | 4.8 easy | 4.8 fast | 8.1 long |
| 3 | 4.8 easy | 6 × 400 | 4.8 easy | 6.4 easy | 9.7 long |
| 4 | 4.8 easy | 35 min tempo | 4.8 easy | 5K test (`restDaysBefore 2`) | — |
| 5 | 4.8 easy | 7 × 400 | 4.8 easy | 6.4 fast | 9.7 long |
| 6 | 4.8 easy | 40 min tempo | 4.8 easy | 8.1 easy | 11.3 long |
| 7 | 4.8 easy | 8 × 400 | 4.8 easy | 8.1 fast | 11.3 long |
| 8 | 4.8 easy | 30 min tempo | 3.2 easy | 5K race (`restDaysBefore 2`) | — |

Distances are in km; the 400s are metres.

- Slot `note`s (the source's effort words):

  | Session | Hard | Note |
  |---|---|---|
  | easy | false | `'At an easy pace: you should be able to talk with a training partner. Walk if you need to.'` |
  | long | false | `'At a comfortable pace, not worrying about speed or distance.'` |
  | fast | true | `'Somewhat faster than on an easy day.'` |
  | tempo | true | `'A continuous run: start easy and build in the middle to near 10K race pace. Go by feel, not your watch.'` |
  | 400s | true, `showRacePace` | `'Warm up: jog 1.6 to 3.2 km, stretch, and run a few 100 m sprints. Run each 400 m hard, faster than your race pace for the 5K, then jog or walk 400 m to recover.'` |
  | test / race | true | `{ kind: 'test', meters: 5000, label: 'test'/'race', note: 'Run it as a race.' }` |

- `rules` (source):
  1. `When the schedule says run, run at an easy pace: you should be able to talk.`
  2. `Long runs are at a comfortable pace, not worrying about speed or distance.`
  3. `On "fast" days, go somewhat faster than on an easy day.`
  4. `Tempo runs build to near 10K race pace in the middle; go by feel.`
  5. `400 m repeats are faster than your race pace for the 5K, with a 400 m jog or walk between.`
  6. `Do not be afraid to stop to walk, or to drink.`
  7. `Week 4 ends with a 5K test race; week 8 is a lighter week before the 5K race.`
- `gaps` (ours):
  1. `Entry level from the source: you have raced a 5K and run 3 to 4 days and 15 to 20 miles a week.`
  2. `The source rests on Monday and Friday, and on the Saturday of weeks 4 and 8. Here the test and the race wait at least two clear days after the run before them; otherwise the runs take your picked days in order.`
  3. `A run marked not finished stays next. An unfinished test or race does not end the program.`
  4. `A target 5K time, if you give one, only turns "race pace for the 5K" into a number on the 400 m repeats. Every other run is by feel, as the source sets it.`
  5. `Distances come from the source's kilometre version.`
  6. `The source has no rule for missed runs or time away; nothing changes.`

- [ ] **Step 1: Write the failing tests:**
  - 38 sessions; the per-week summary equals the table; weeks 4 and 8 have 4 sessions;
  - `w4-test`/`w8-race` have `restDaysBefore 2`;
  - a full run finishes with `'That was the last session of Hal Higdon Intermediate 5K. Program finished.'`;
  - with a target of 28:00, `w1-speed` shows `racePace 336`; `w2-speed` (tempo) has none;
  - a plan with days Tue/Wed/Thu/Sat/Sun puts `w4-test` on Sunday after Thursday's run;
  - `recommend('run', intermediate athlete, CATALOGUE)` recommends it.
- [ ] **Step 2: Run** `npx vitest run src/lib/train`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(train): Hal Higdon Intermediate 5K, with a test in week 4 and the race in week 8`

### Task 16: Release 3 verification (controller steps)

- [ ] **Step 1:** `npm test`, `npm run build`, `npm run lint` are green; `npx tsc --noEmit` shows only the known errors.
- [ ] **Step 2:** Walk through with a temporary account at both iPad sizes:
  - start Higdon with target 28:00 and 5 picked days;
  - the 400s show "5:36 per km"; the tempo and easy runs show words only;
  - log an easy run with a distance; see the week-4 test planned after a rest;
  - set the cursor to 37 with `execute_sql` on that account; log the race; see the program finished and the race correctable;
  - delete the account.
- [ ] **Step 3:** Whole-branch review, then merge and push on his yes; check the deployment is READY.
- [ ] **Step 4:** Update CLAUDE.md's Train section with: plans that end (033), pace memory by workout shape for new plans, running as a kind of training, the licence field, and the new test count.

---

## Self-review

1. **Spec coverage:**
   - Weeks and the end: Tasks 1-3, 6.
   - Corrections of the final session: Tasks 6-7.
   - Optional sessions by week: Tasks 2-3.
   - Sessions by time: Tasks 2, 5, 7, 10.
   - Not finished stays next: Tasks 2, 10.
   - Repeat a week: Task 11.
   - Pace by workout shape, and single pieces sharing one memory: Task 2.
   - Optional sessions writing pace memory: Task 2.
   - Tests and races: Tasks 2, 5, 15.
   - Running sessions: Tasks 14-15.
   - Running as a kind of training: Task 9.
   - Licence: Tasks 1, 7, 12.
   - Load scoring: Tasks 5, 9.
   - History and bests: Tasks 5, 9.
   - Isolation: Task 9 (no change needed).
   - Pete beginner's easier start and the Concept2 4-week baseline are later batches and are not built.
2. **Design deviations recorded:**
   - Explicit `week` per session instead of "place ÷ core days per week", because Higdon's weeks 4 and 8 have four sessions.
   - A first steady row has no target, instead of the latest test pace.
   - `restDaysBefore` keeps Higdon's Saturday rest.
3. **Type names used across tasks:** `usesCardioSlots`, `needsRows`, `currentWeek`, `optionalNow`, `repeatWeek`, `shapeKey`, `startCardio`/`prescribeCardio`/`advanceCardio`, `paceReason`, `clock`, `plannedMinutes`, `STAYS_FINISHED`, `endsProgram`, `weekLabel`, `progressLine`, `shapeLabel`, `licenceLine`, `describePieces`, `describeRunWalk`, `repeatTrainWeek`, `repeatWeekOffer`.

### Critical Files for Implementation
- /Users/steven/Vibe Projects/hybrid-athleticism/.worktrees/train-section/src/lib/train/format.ts
- /Users/steven/Vibe Projects/hybrid-athleticism/.worktrees/train-section/src/lib/train/runner.ts (and the new runner-cardio.ts beside it)
- /Users/steven/Vibe Projects/hybrid-athleticism/.worktrees/train-section/src/lib/train/schedule.ts
- /Users/steven/Vibe Projects/hybrid-athleticism/.worktrees/train-section/src/lib/actions/train-sessions.helpers.ts
- /Users/steven/Vibe Projects/hybrid-athleticism/.worktrees/train-section/supabase/migrations/029_train_section.sql (source of the 033 replacement)
