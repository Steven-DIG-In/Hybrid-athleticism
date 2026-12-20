# Program facts, commitment and guidance (step 1b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every program in the catalogue carries its time facts and its guidance. Each catalogue card shows the commitment: days a week, minutes a session with warm-up and cool-down, hours a week, and length. The program page shows "Warm-up and cool-down" and "Short on time". An open session shows the warm-up and cool-down reminder. Every fact the source does not state is marked "our estimate", and every tip says whose it is: the source's, ours or the app's.

**Architecture:** The facts and tips are metadata on the published definitions in `src/lib/train/catalogue/`. They change no number, so no program gets a new version. `programSchema` gains `time`, `estimated`, `beforeAndAfter` and `shortOnTime`, and loses `typicalMinutes`; the coach's minutes reason reads the new session time instead. The wording is worked out in `program-text.ts` (pure, tested). Three small components show it: `ProgramCard` (commitment), `ProgramGuidance` (program page and enrolment page), and `BeforeAndAfter` (also on the open session page, fed by a new `guidance` field on `TrainSessionView`). No database change, no new write, no migration.

**Tech Stack:** TypeScript 5, zod, Next.js 16 App Router, React 19, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-17-catalogue-filters-design.md`, sections "Filters (revised…)" (the commitment on each card; "A fact the source does not state is marked 'our estimate'"), "Followed as designed" (warm-up, activation and cool-down counted in every session's time and shown as a reminder on the program and session pages; "Short on time" opening "These programs work best followed as written"; tips marked as the source's, ours or the app's; Rough day stays) and "Order of work" (step 1b).
**Replaces for 1b:** Task 1 and the card and page parts of Task 4 of `docs/superpowers/plans/2026-12-19-catalogue-filters.md`. That plan was written when only Madcow and the Pete Plan existed. Its filter work (Tasks 2, 3 and the filter parts of 4) waits for step 5.
**Research:** the Appendix below: what each source says, with URLs, read on 2026-12-20, and how every number was worked out.

## Scope (Steven, 2026-12-20)

- In: the facts, the commitment on each card, the warm-up and cool-down reminder on program and session pages, "Short on time" on each program page.
- Not in: filters (Goal → Kind → Experience), plain program names, the "Adapted from a public write-up" credit, the age suggestion. Names, `author`, keys and `level` stay as they are.

## Global Constraints

- `src/lib/train/` stays pure: no import from `src/lib/ai/`, Supabase or Next.
- Programs run as designed. The new fields are metadata on the published versions. No new version, no change to any session, slot, rule, gap, rest, pace, weight or queue. Every runner, schedule, simulation and program test passes unchanged, except the edits listed in each task.
- Keys, names, `author`, `level` and the "By … Read the source" line do not change.
- "A fact the source does not state is marked 'our estimate'." On screen the mark is the words `(our estimate)` after the fact.
- Tips run in this order: the source's, then ours, then the app's. Each shows its label: `From the source`, `Our advice`, `In the app`.
- The "Short on time" section opens with the line `These programs work best followed as written.` (screen copy, not a tip).
- App tips must say what the app does today. Rough day is unchanged: Madcow does the first lift only and counts the session; rower programs row 15 easy minutes; Couch to 5K walks briskly for 15 minutes; Higdon runs 15 easy minutes; in all but Madcow the planned session stays next.
- Times are minutes, `[low, high]`. Hours a week are rounded to the half hour, the low end down and the high end up.
- Steven uses an iPad: check at 820 × 1180 and 1180 × 820. Plain British English, short sentences. Tap targets at least 44 px.
- No database change. Checks against live data use a temporary account that is deleted afterwards. Never touch Steven's rows.
- `npx tsc --noEmit` already has errors in `src/lib/actions/__tests__/{endurance-roundtrip,inventory-allocation-pointer,workout-start-rebind}.test.ts` and `tests/e2e`. They are not ours; no new ones may appear.
- Suite green: `npm test` (2,350 passing + 1 todo before this plan), `npm run build`, `npm run lint`.

## Review Focus

1. **Every estimate is marked, and nothing the source states is.** Each program's `estimated` list matches the Appendix; the card and the warm-up line show `(our estimate)` exactly where it says. Tests in Tasks 1 and 2.
2. **No program number moves.** Only the test edits listed in Task 1 are allowed; every runner, schedule, simulation, Concept2, Couch to 5K and Higdon test is otherwise unchanged. Pete Plan v1 (still used by old enrolments) parses with its own facts. Task 1.
3. **The coach's minutes reason now reads the session's top time** (`time.session[1]`), so Madcow's reason for Steven becomes "Sessions can run past your 60 minutes." No verdict changes for him. Test in Task 1.
4. **The app tips are true of the engine.** A test prescribes each program's Rough day and checks it is what its tip says. Task 1.
5. **The session page shows the reminder of the session's own program version, and only while the session is open.** Tests in Task 4 (action); walk-through in Task 5.
6. **Exact copy.** Every string in this plan is asserted word for word. Tasks 1 and 2.

---

### Task 1: Facts and guidance in the definitions

**Files:**
- Modify: `src/lib/train/format.ts` (`programSchema`, new schemas and types, `guidanceOf`)
- Modify: `src/lib/train/catalogue/madcow-5x5.ts`, `pete-plan.ts` (v1 and v2), `concept2-2k.ts`, `nhs-couch-to-5k.ts`, `higdon-intermediate-5k.ts`
- Modify: `src/lib/train/coaches.ts` (minutes reason)
- Create: `src/lib/train/__tests__/fixtures/facts.ts`
- Modify: `src/lib/train/__tests__/fixtures/{kettlebell-program,timed-rower-program,race-rest-program,run-walk-program}.ts` (drop `typicalMinutes`, spread `FIXTURE_FACTS`)
- Test: `src/lib/train/__tests__/catalogue.test.ts`, `src/lib/train/__tests__/format.test.ts`
- Test edits allowed: `coaches.test.ts`, `couch-to-5k.test.ts`, `higdon-5k.test.ts` (listed in Step 1)

**Interfaces (produced, in `format.ts`):**
- `export type Span = [number, number]` — `spanSchema`: two numbers ≥ 0, low ≤ high.
- `export const tipSchema = z.object({ text: z.string().min(1), from: z.enum(['source', 'ours', 'app']) })`; `export type Tip`; `export type TipSource = Tip['from']`.
- `export const factSchema = z.enum(['days', 'warmUp', 'work', 'coolDown', 'length'])`; `export type Fact`.
- `timeSchema = z.object({ warmUp: Span, work: Span, coolDown: Span, session: Span, weekHours: Span })`; `export type ProgramTime`. All minutes except `weekHours`. Checks (messages are the implementer's):
  - `work[0] > 0`;
  - `warmUp[0] + work[0] + coolDown[0] <= session[0]` and `session[1] <= warmUp[1] + work[1] + coolDown[1]` (the parts never sum to more or less than the whole allows; the high ends need not add up, because the longest work can have no warm-up);
  - both ends of `weekHours` are multiples of 0.5, and `weekHours[0] > 0`.
- `programSchema`:
  - removes `typicalMinutes`;
  - adds `time: timeSchema`, `estimated: z.array(factSchema)` (no repeats), `beforeAndAfter: z.array(tipSchema).min(1)`, `shortOnTime: z.array(tipSchema).min(1)`;
  - `superRefine` adds: in each tip list, `from` never goes back in the order source → ours → app.
- `export type Guidance = Pick<ProgramDefinition, 'time' | 'estimated' | 'beforeAndAfter'>` and `export function guidanceOf(def: ProgramDefinition): Guidance` (returns exactly those three fields).
- `coaches.ts`: in `reasonsFor`, `p.typicalMinutes <= a.sessionMinutes` becomes `p.time.session[1] <= a.sessionMinutes`. The two reason texts do not change. Nothing else in the coach changes.
- `fixtures/facts.ts`: `export const FIXTURE_FACTS = { time: { warmUp: [5, 5], work: [30, 40], coolDown: [5, 5], session: [40, 50], weekHours: [1.5, 3.5] }, estimated: [], beforeAndAfter: [{ text: 'Warm up first.', from: 'ours' }], shortOnTime: [{ text: 'Keep it short.', from: 'ours' }] } satisfies Pick<ProgramDefinition, 'time' | 'estimated' | 'beforeAndAfter' | 'shortOnTime'>`. Each of the four fixtures drops `typicalMinutes` and spreads it.

**Values.** Minutes, except hours a week. Derivations and sources are in the Appendix.

| Program (key, version) | warmUp | work | coolDown | session | weekHours | estimated |
|---|---|---|---|---|---|---|
| `madcow-5x5` 1 | 5-10 | 45-60 | 5-10 | 55-80 | 2.5-4 | `['warmUp', 'work', 'coolDown']` |
| `pete-plan` 1 | 0-15 | 20-75 | 5-5 | 30-80 | 1.5-7.5 | `['days', 'warmUp', 'work', 'coolDown']` |
| `pete-plan` 2 | 0-15 | 20-75 | 5-5 | 30-80 | 4-7 | `['warmUp', 'work', 'coolDown']` |
| `concept2-2k-12-week` 1 | 5-10 | 7-50 | 5-5 | 17-65 | 1-3.5 | `['work', 'coolDown']` |
| `nhs-couch-to-5k` 1 | 5-5 | 15-30 | 5-5 | 25-40 | 1-2 | `[]` |
| `higdon-intermediate-5k` 1 | 0-25 | 19-79 | 5-10 | 25-85 | 2-5 | `['warmUp', 'work', 'coolDown']` |

Pete Plan v2 is built by spreading v1, so it must set its own `time` (same as v1 but `weekHours: [4, 7]`) and `estimated`. Both versions share `beforeAndAfter` and `shortOnTime`: define them once as `PETE_BEFORE_AND_AFTER` and `PETE_SHORT_ON_TIME`.

**Tips, exact text, in this order** (`S` = `'source'`, `O` = `'ours'`, `A` = `'app'`):

Madcow 5x5, `beforeAndAfter`:
1. S `The first three sets of each lift are like warm-ups.`
2. O `Before the first lift, warm up for 5 to 10 minutes: a few minutes of easy cardio, then wake up your hips, back and shoulders.`
3. O `Finish with 5 to 10 minutes of easy movement and stretching.`

Madcow 5x5, `shortOnTime`:
1. S `Shorter rests are fine in the first weeks, while the weights are still light.`
2. S `Rest 1 to 2 minutes after the lighter ramp sets. Keep 3 to 5 minutes for the heavier sets and the top set.`
3. S `Do not skip day C's back-off set: it changes the program and can stall your progress.`
4. O `If you must cut a set, keep each lift's top set: it is the one that moves your weights up.`
5. A `Rough day does the first lift only. It counts as the session, and the lifts you skip keep their weights.`

The Pete Plan (v1 and v2), `beforeAndAfter`:
1. S `The harder the session, the more you should warm up. Steady rows need no real warm-up.`
2. S `Before endurance intervals, row 1 to 2 km at a steady pace. Before speed intervals, row 2 to 3 km with a few short, faster bursts.`
3. S `Warm up properly, but do not tire yourself out doing it.`
4. O `Before hard distance, row 1 to 2 km steady.`
5. O `Row easy for 5 minutes to cool down.`

The Pete Plan (v1 and v2), `shortOnTime`:
1. S `The speed and endurance interval sessions are the core of each week. The rest is as much distance as you have time for.`
2. S `8 to 15 km for a steady row is a guide, not a rule. Go longer when you have the time.`
3. O `On a short day, shorten a steady row first and keep the interval sessions whole.`
4. O `Keep the full rest between interval pieces: your pace targets assume it.`
5. A `A steady row ended short still counts as done.`
6. A `Rough day is 15 easy minutes of rowing, and the planned session stays next.`

Concept2 2k, 12 weeks, `beforeAndAfter`:
1. S `Warm up for 5 to 10 minutes: start easy, build to moderate, and add a few short, harder bursts near the end.`
2. O `Take the full 10 minutes before a 2,000 m test.`
3. O `Row very easy for 5 minutes to cool down.`

Concept2 2k, 12 weeks, `shortOnTime`:
1. S `The fourth workout each week is optional.`
2. O `On a short day, warm up for 5 minutes rather than skip it, and row the whole workout.`
3. A `Rough day is 15 easy minutes of rowing, and the planned session stays next.`

NHS Couch to 5K, `beforeAndAfter`:
1. S `Every run starts with a 5-minute warm-up walk and ends with a 5-minute cool-down walk.`
2. S `Before you start, take a few moments to stretch.`
3. S `Stretch after the cool-down walk: it helps your muscles recover and may stop them feeling tight the next day.`
4. A `Both walks are part of every run here, and are counted in its time.`

NHS Couch to 5K, `shortOnTime`:
1. S `It is fine to repeat any run or week.`
2. S `You can always come back to the plan at any time.`
3. O `Keep the warm-up and cool-down walks, even on a busy day: they are part of the run.`
4. A `Rough day is 15 minutes of brisk walking, and the planned run stays next.`
5. A `Repeat this week, on your program's page, takes you back to the first run of the week.`

Hal Higdon Intermediate 5K, `beforeAndAfter`:
1. S `Before the 400 m repeats, warm up: jog 1.6 to 3.2 km, stretch, and run a few 100 m sprints. Cool down afterwards with a short jog.`
2. S `A tempo run has its own warm-up and cool-down: it starts with 5 to 10 minutes of easy running and ends with 5 to 10 minutes easy.`
3. S `Stretching is an important part of any training program.`
4. O `On easy and long runs, start slowly for the first few minutes. Afterwards, walk for 5 minutes and stretch.`
5. O `Before the 5K test and the race, jog easy for 10 to 15 minutes and run a few short, faster strides.`

Hal Higdon Intermediate 5K, `shortOnTime`:
1. S `On easy days, cover the distance suggested, or about that distance. Do not worry about how fast.`
2. S `Strength and stretching workouts can go on whatever day suits you.`
3. O `If you must cut, shorten an easy run. Keep the 400 m repeats, the tempo runs, the long run, the test and the race whole.`
4. O `Keep the warm-up before the 400 m repeats: they are run hard.`
5. A `Rough day is 15 easy minutes of running, and the planned run stays next.`

- [ ] **Step 1: Write the failing tests.**
  In `catalogue.test.ts`, a new `describe('facts and guidance')`:
  - `carries each program's time facts, and which are ours`: for each row of the Values table, `{ time, estimated }` of `getProgram(key, version)` deep-equals it.
  - `carries each program's tips, word for word`: for each program and version, `beforeAndAfter` and `shortOnTime` deep-equal the lists above (as `{ text, from }` objects; copy them into the test).
  - `shares the Pete Plan tips between versions`: `getProgram('pete-plan', 1)!.beforeAndAfter` equals v2's; same for `shortOnTime`.
  - `puts each week's hours within its days and session times`: for every program and version, `weekHours[0] * 60 >= coreDaysPerWeek * session[0] - 30` and `weekHours[1] * 60 <= maxDaysPerWeek * session[1] + 30`.
  - `says what Rough day does, as the engine does it`: with `inputs = { bests: { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }, rowed: [{ meters: 5000, seconds: 1200 }] }` and `loading = { step: 2.5, min: 20 }`, `rx = prescribe(def, start(def, inputs), { variant: 'short', loading })`:
    - `madcow-5x5`: `rx.items` has length 1, `rx.items[0]` has `kind: 'lift'` and `lift: 'squat'`; and `advance(def, state, rx, { kind: 'lifting', tops: { squat: null } }, '2026-12-21').state.cursor` is 1 (the session counts).
    - `pete-plan` (v2) and `concept2-2k-12-week`: `rx.items` equals `[{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }]`.
    - `nhs-couch-to-5k`: `rx.items[0]` matches `{ kind: 'easy', minutes: 15, sport: 'walk' }`.
    - `higdon-intermediate-5k`: `rx.items[0]` matches `{ kind: 'easy', minutes: 15, sport: 'run' }`.
    (If a program's `start` needs other inputs, give it what it needs; the expected items stay as written.)
  - `guidanceOf takes the three fields only`: `guidanceOf(madcow)` deep-equals `{ time: madcow.time, estimated: madcow.estimated, beforeAndAfter: madcow.beforeAndAfter }`.

  In `format.test.ts`, one `it` per rejection, each on a clone of Madcow:
  - `time.work: [60, 45]`; `time.work: [0, 45]`; `time.session: [50, 80]` (below the parts' sum of 55); `time.session: [55, 100]` (above 80); `time.weekHours: [2.4, 4]`; `time.weekHours: [0, 4]`;
  - `estimated: ['colour']`; `estimated: ['work', 'work']`;
  - `beforeAndAfter: []`; a tip `{ text: '', from: 'ours' }`; a tip `{ text: 'x', from: 'someone' }`;
  - `shortOnTime` with an `'app'` tip before a `'source'` tip;
  - a definition without `time`.
  And `the four fixtures parse with FIXTURE_FACTS`.

  Edits to existing tests (the only ones allowed in this task):
  - `coaches.test.ts`: in "recommends Madcow for Steven with the exact reasons", "marks a missing barbell and rack not-now…" and "fails on too few days…", `'Fits your 60-minute sessions.'` becomes `'Sessions can run past your 60 minutes.'`. Every other line and every verdict stays.
  - `couch-to-5k.test.ts` and `higdon-5k.test.ts`: remove `typicalMinutes: 35` / `typicalMinutes: 40` from the `toMatchObject`.
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/catalogue.test.ts src/lib/train/__tests__/format.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, `guidanceOf`, the values and tips in all six definitions (v1 and v2), the fixtures and the coach line. `ProgramCard` still reads `def.typicalMinutes`: change it to `minutesLabel(def.time.session[1])` for now so it compiles; Task 3 replaces the line.
- [ ] **Step 4: Run** `npx vitest run src/lib/train` and `npx tsc --noEmit`. Expected: PASS, with only the listed test edits; tsc shows only the known errors.
- [ ] **Step 5: Commit** `feat(train): each program carries its time facts, warm-up and short-on-time tips, and which are ours`

### Task 2: The words: commitment, warm-up line, tip labels

**Files:**
- Modify: `src/components/train/program-text.ts`
- Test: `src/components/train/__tests__/program-text.test.ts`

**Interfaces (produced, in `program-text.ts`):**
- `export function spanText([lo, hi]: Span): string` — `[5, 10]` → `'5 to 10'`; `[5, 5]` → `'5'`; `[0, 15]` → `'up to 15'`; `[2.5, 4]` → `'2.5 to 4'` (numbers through `num`).
- `export function minutesText(s: Span): string` — `spanText` plus `' minutes'` (`' minute'` when the high end is 1).
- `export const timeIsEstimate = (def: Pick<ProgramDefinition, 'estimated'>): boolean` — true when `estimated` holds `'warmUp'`, `'work'` or `'coolDown'`.
- `export type CommitmentLine = { text: string; estimate: boolean }`.
- `export function commitment(def: ProgramDefinition): CommitmentLine[]` — exactly four lines, in this order:
  1. days: `daysLabel(def)`; estimate when `estimated` holds `'days'`;
  2. session: `` `${spanText(time.session)} minutes a session, with warm-up and cool-down` ``; estimate when `timeIsEstimate`;
  3. week: `` `About ${spanText(time.weekHours)} hours a week` `` (`hour` when the high end is 1); estimate when `timeIsEstimate`;
  4. length: `` `Runs for ${weeks} weeks` ``, or `'No set end'` without `weeks`; estimate when `estimated` holds `'length'`.
- `export function warmUpLine(def: Guidance): CommitmentLine` — `` `Warm up for ${minutesText(warmUp)}, and cool down for ${minutesText(coolDown)}.` ``; estimate when `estimated` holds `'warmUp'` or `'coolDown'`.
- `export const ESTIMATE_NOTE = '(our estimate)'`.
- `export const TIP_FROM: Record<TipSource, string> = { source: 'From the source', ours: 'Our advice', app: 'In the app' }`.
- `export const FOLLOW_AS_WRITTEN = 'These programs work best followed as written.'`
- `export const WAITS_TIP: Tip = { text: 'No time today? The session waits for your next training day. Nothing is marked missed.', from: 'app' }`.
- `export const shortOnTimeTips = (def: ProgramDefinition): Tip[] => [...def.shortOnTime, WAITS_TIP]`.
- `minutesLabel` stays until Task 3 removes it with its last caller.

- [ ] **Step 1: Write the failing tests** in `program-text.test.ts`:

```ts
const line = (text: string, estimate = false) => ({ text, estimate })

describe('commitment', () => {
    it('writes spans and minutes', () => {
        expect(spanText([5, 10])).toBe('5 to 10')
        expect(spanText([5, 5])).toBe('5')
        expect(spanText([0, 15])).toBe('up to 15')
        expect(spanText([2.5, 4])).toBe('2.5 to 4')
        expect(minutesText([1, 1])).toBe('1 minute')
        expect(minutesText([0, 15])).toBe('up to 15 minutes')
    })
    it('writes the commitment of every program, marking our estimates', () => {
        const withWarmUp = (s: string) => `${s} minutes a session, with warm-up and cool-down`
        expect(commitment(getProgram('madcow-5x5')!)).toEqual([
            line('3 days a week'), line(withWarmUp('55 to 80'), true), line('About 2.5 to 4 hours a week', true), line('No set end'),
        ])
        expect(commitment(getProgram('pete-plan')!)).toEqual([
            line('6 days a week'), line(withWarmUp('30 to 80'), true), line('About 4 to 7 hours a week', true), line('No set end'),
        ])
        expect(commitment(getProgram('pete-plan', 1)!)).toEqual([
            line('2 to 6 days a week', true), line(withWarmUp('30 to 80'), true), line('About 1.5 to 7.5 hours a week', true), line('No set end'),
        ])
        expect(commitment(getProgram('concept2-2k-12-week')!)).toEqual([
            line('3 to 4 days a week'), line(withWarmUp('17 to 65'), true), line('About 1 to 3.5 hours a week', true), line('Runs for 12 weeks'),
        ])
        expect(commitment(getProgram('nhs-couch-to-5k')!)).toEqual([
            line('3 days a week'), line(withWarmUp('25 to 40')), line('About 1 to 2 hours a week'), line('Runs for 9 weeks'),
        ])
        expect(commitment(getProgram('higdon-intermediate-5k')!)).toEqual([
            line('5 days a week'), line(withWarmUp('25 to 85'), true), line('About 2 to 5 hours a week', true), line('Runs for 8 weeks'),
        ])
    })
    it('marks a length the source does not give, and says hour for one', () => {
        const madcow = getProgram('madcow-5x5')!
        const def = { ...madcow, weeks: 6, estimated: ['length' as const], time: { ...madcow.time, weekHours: [0.5, 1] as [number, number] } }
        expect(commitment(def)[2]).toEqual(line('About 0.5 to 1 hour a week'))
        expect(commitment(def)[3]).toEqual(line('Runs for 6 weeks', true))
    })
})

describe('warm-up and short on time', () => {
    it('writes the warm-up line of every program', () => {
        expect(warmUpLine(getProgram('madcow-5x5')!)).toEqual(line('Warm up for 5 to 10 minutes, and cool down for 5 to 10 minutes.', true))
        expect(warmUpLine(getProgram('pete-plan')!)).toEqual(line('Warm up for up to 15 minutes, and cool down for 5 minutes.', true))
        expect(warmUpLine(getProgram('concept2-2k-12-week')!)).toEqual(line('Warm up for 5 to 10 minutes, and cool down for 5 minutes.', true))
        expect(warmUpLine(getProgram('nhs-couch-to-5k')!)).toEqual(line('Warm up for 5 minutes, and cool down for 5 minutes.'))
        expect(warmUpLine(getProgram('higdon-intermediate-5k')!)).toEqual(line('Warm up for up to 25 minutes, and cool down for 5 to 10 minutes.', true))
    })
    it('labels whose advice each tip is', () => {
        expect(TIP_FROM).toEqual({ source: 'From the source', ours: 'Our advice', app: 'In the app' })
        expect(ESTIMATE_NOTE).toBe('(our estimate)')
        expect(FOLLOW_AS_WRITTEN).toBe('These programs work best followed as written.')
    })
    it('ends every short-on-time list with the app tip that a session waits', () => {
        for (const def of CATALOGUE) {
            const tips = shortOnTimeTips(def)
            expect(tips.slice(0, -1)).toEqual(def.shortOnTime)
            expect(tips.at(-1)).toEqual({ text: 'No time today? The session waits for your next training day. Nothing is marked missed.', from: 'app' })
        }
    })
})
```

- [ ] **Step 2: Run** `npx vitest run src/components/train/__tests__/program-text.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/components/train` and `npx tsc --noEmit`. Expected: PASS; only the known tsc errors.
- [ ] **Step 5: Commit** `feat(train): words for a program's commitment, warm-up and whose advice a tip is`

### Task 3: The commitment on each card, the guidance on the program pages

**Files:**
- Create: `src/components/train/ProgramGuidance.tsx` (exports `TipList`, `BeforeAndAfter`, `ShortOnTime`, `ProgramGuidance`)
- Modify: `src/components/train/ProgramCard.tsx`, `src/components/train/ProgramScreen.tsx`, `src/components/train/EnrolmentScreen.tsx`

**Interfaces:**
- Consumes: Task 1's `Guidance`, `Tip`; Task 2's `commitment`, `warmUpLine`, `ESTIMATE_NOTE`, `TIP_FROM`, `FOLLOW_AS_WRITTEN`, `shortOnTimeTips`.
- `TipList({ tips }: { tips: Tip[] })` — a `<ul>`; each tip is its text, then on its own line a small grey label `TIP_FROM[tip.from]`.
- `BeforeAndAfter({ guidance, heading = "h2" }: { guidance: Guidance; heading?: "h2" | "h3" })` — heading `Warm-up and cool-down` (same small mono uppercase style as "How it works"), then `warmUpLine` (with ` ${ESTIMATE_NOTE}` in grey when `estimate`), then `TipList` of `beforeAndAfter`.
- `ShortOnTime({ def })` — heading `Short on time`, the line `FOLLOW_AS_WRITTEN`, then `TipList` of `shortOnTimeTips(def)`.
- `ProgramGuidance({ def, folded = false })` — `BeforeAndAfter` then `ShortOnTime`. With `folded`, both sit inside a closed `<details>` whose `<summary>` reads `Warm-up, cool-down and short on time` (at least 44 px tall).
- `ProgramCard`: the line `{daysLabel(def)} · {minutesLabel(…)} · {LEVEL_LABELS[def.level]}` becomes two parts: the level on its own line (`LEVEL_LABELS[def.level]`), then a `<ul>` of the four `commitment(def)` lines, each with ` ${ESTIMATE_NOTE}` in grey when `estimate`. Reasons stay below. The card shows on the shelf and at the top of the program page, so both get it.
- `ProgramScreen`: `<ProgramGuidance def={def} />` goes after the Start link and before `SessionList`, so the guidance is above a long session list (Concept2 has 36 sessions).
- `EnrolmentScreen`: `<ProgramGuidance def={def} folded />` goes after the days and before "Past sessions".

- `minutesLabel` is removed from `program-text.ts`, with its import in `ProgramCard` and its line in the existing `'words minutes, verdicts, levels and domains'` test (renamed `'words verdicts, levels and domains'`; every other line stays).

- [ ] **Step 1: Tests.** No new unit test: these are thin components over the words tested in Task 2, and the Task 5 walk-through checks them on screen. Make the one test edit above.
- [ ] **Step 2: Skip the failing run.** There is no new behaviour test to fail here; `tsc` in Step 4 catches any caller of `minutesLabel` left behind.
- [ ] **Step 3: Implement**, following the existing Train look (`text-xs font-mono uppercase tracking-wider text-neutral-400` headings, `text-sm font-inter` body, grey `text-neutral-400` for labels and the estimate note).
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint`. Expected: PASS; only the known tsc errors.
- [ ] **Step 5: Commit** `feat(train): each card shows the program's commitment; program pages show warm-up and short-on-time guidance`

### Task 4: The reminder on the session page

**Files:**
- Modify: `src/lib/actions/train-sessions.helpers.ts` (`TrainSessionView`), `src/lib/actions/train-sessions.actions.ts` (`getTrainSession`)
- Modify: `src/components/train/SessionScreen.tsx`
- Test: `src/lib/actions/__tests__/train-sessions.actions.test.ts`

**Interfaces:**
- Consumes: Task 1's `Guidance`, `guidanceOf`; Task 3's `BeforeAndAfter`.
- `TrainSessionView` gains `guidance: Guidance | null` — of the enrolment's own program version; `null` when the definition is unknown (as `programName` falls back today).
- `getTrainSession` reads `getProgram(enrolment.program_key, enrolment.program_version)` once and uses it for both `programName` and `guidance: def ? guidanceOf(def) : null`.
- `SessionScreen`: when the session is open (`!ended && !view.finished`) and `view.guidance` is not null, `<BeforeAndAfter guidance={view.guidance} />` sits between the heading block and the logger, whether the session is full or Rough day. A finished or corrected session does not show it.

- [ ] **Step 1: Write the failing tests** in `describe('getTrainSession')`:
  - extend `'opens an open session with its sets in the order of the plan'`: `data.guidance` deep-equals `guidanceOf(getProgram('madcow-5x5', 1)!)`, and `data.guidance!.beforeAndAfter[0]` equals `{ text: 'The first three sets of each lift are like warm-ups.', from: 'source' }`.
  - `'gives a session the guidance of its own program version'`: on the rowing fixture already used in this file (an enrolment on `pete-plan`), `data.guidance` deep-equals `guidanceOf(getProgram('pete-plan', <that enrolment's version>)!)`.
- [ ] **Step 2: Run** `npx vitest run src/lib/actions/__tests__/train-sessions.actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint`. Expected: PASS; only the known tsc errors.
- [ ] **Step 5: Commit** `feat(train): an open session reminds you to warm up and cool down`

### Task 5: Verification and release (controller steps)

- [ ] **Step 1:** `npm test`, `npm run build`, `npm run lint` are green; `npx tsc --noEmit` shows only the known errors. Note the new test count.
- [ ] **Step 2:** Dev server (`npm run dev`, port 3001). Make a temporary test account; never touch Steven's rows. Save its settings (strength, rower and running intermediate). At 820 × 1180 and 1180 × 820, screenshot:
  - the catalogue: every card shows its level and four commitment lines, with `(our estimate)` exactly where Task 2's test says (none on Couch to 5K; to see it, set running to beginner or open its page);
  - the Madcow program page: the card, then "Warm-up and cool-down" (line with `(our estimate)`, three tips with labels), then "Short on time" (opening line, five tips, then the waits tip), above the session list;
  - the NHS Couch to 5K program page: no `(our estimate)` anywhere in the guidance;
  - start Madcow on the temporary account and open session A: the reminder sits above the sets; tap Rough day on another session and open it: the reminder is there too; finish a session: the finished view has no reminder;
  - the temporary account's Madcow enrolment page: the folded "Warm-up, cool-down and short on time" opens and closes.
  Then delete the temporary account and everything it made, by id.
- [ ] **Step 3:** `/simplify` over the changed files, then a whole-branch review by a fresh reviewer against this plan's Review Focus.
- [ ] **Step 4:** Show Steven the screenshots. On his yes: merge `feat/catalogue-expansion` to `main`, push, and check the production deployment is READY and the catalogue loads.
- [ ] **Step 5:** Docs:
  - `CLAUDE.md`, Train section, one line: "Every definition carries its time facts (`time`: warm-up, work, cool-down, session minutes, hours a week), which of them are `estimated` by us, and its `beforeAndAfter` and `shortOnTime` tips, each marked source / ours / app. Metadata only: adding them needs no new version. The coach's minutes reason reads `time.session[1]`." Update the test count.
  - The spec's "Order of work", step 1b: add "Shipped <date> without plain names, which wait with the filters (Steven, 2026-12-20)."
  - At the top of `docs/superpowers/plans/2026-12-19-catalogue-filters.md`: "1b (Task 1 and the card and page parts of Task 4) is superseded by `2026-12-20-program-facts-and-guidance.md`. The filter work waits for step 5 and must be re-planned against the real catalogue."

---

## Self-review

1. **Spec coverage:**
   - Commitment on each card (days, minutes a session with warm-up and cool-down, hours a week, length): Tasks 1-3.
   - "A fact the source does not state is marked 'our estimate'": `estimated` (Task 1), `commitment` and `warmUpLine` (Task 2), shown in Task 3.
   - Warm-up, activation and cool-down counted in every session's time: `time.session` includes them (Task 1). Activation is part of our warm-up tips (Madcow: "wake up your hips, back and shoulders"). Routines wait, as the spec says.
   - Reminder on the program and session pages: Tasks 3 and 4.
   - "Short on time" opening "These programs work best followed as written", tips marked source / ours / app: Tasks 1-3.
   - Rough day stays, unchanged, and its tips are checked against the engine: Task 1.
   - Names, filters and age: out of 1b by Steven's decision; nothing here blocks them.
2. **Stale plan, what changed:** `levels[]`, plain names, `author` removal and the credit line are dropped. Madcow and Pete Plan values were re-checked against the sources (Appendix): Madcow's hours become 2.5-4 (three sessions of 55-80 minutes), not 3-4; Pete's warm-up becomes up to 15 minutes (the source's 2 to 3 km), its session time 30-80 and v2's hours 4-7. The total is stored (`session`), not summed from the parts, because the longest work (a steady row) has no warm-up. The card shows four plain lines, and the warm-up and cool-down minutes move to the program page.
3. **Type and name consistency:** `Span`, `Tip`, `TipSource`, `Fact`, `ProgramTime`, `Guidance`, `guidanceOf`, `tipSchema`, `factSchema`, `FIXTURE_FACTS` (Task 1); `spanText`, `minutesText`, `timeIsEstimate`, `CommitmentLine`, `commitment`, `warmUpLine`, `ESTIMATE_NOTE`, `TIP_FROM`, `FOLLOW_AS_WRITTEN`, `WAITS_TIP`, `shortOnTimeTips` (Task 2); `TipList`, `BeforeAndAfter`, `ShortOnTime`, `ProgramGuidance` (Task 3); `TrainSessionView.guidance` (Task 4).
4. **Review Focus has tests:** 1 → Tasks 1, 2; 2 → Task 1 (allowed edits listed); 3 → Task 1; 4 → Task 1; 5 → Task 4 + Task 5 walk-through; 6 → Tasks 1, 2.

---

## Appendix: research (read 2026-12-20)

All pages were read with a fetch tool that summarises and quotes; quotes are as it returned them (it shortens quotes over 125 characters, marked "…"). Where a source is silent, the tip is ours and the minutes are ours.

### A1. Madcow 5x5 — https://stronglifts.com/madcow-5x5/workout-guide/
- Warm-up: "The first three sets are like warm-ups." No separate warm-up routine (the page mentions only the app's "warmup calculator").
- Cool-down, stretching: not mentioned.
- Session length: not stated.
- Rest: "Rest as much as you need to complete all your reps on the next set." "You only need 1 to 2 minutes rest between lighter ramp sets." "For the heavier sets and top sets, you should rest 3 to 5 minutes." Back-off set on C: 2-3 minutes. "Shorter rest times are fine during the first weeks of Madcow 5×5." "The weights should be light."
- Short on time: no section. "Skipping the back off set changes the program and can cause you to plateau." "There are optional assistance exercises in each workout." "You could do Madcow 5×5 workout A and B two days in a row if needed."
- Days and length: "a 3x/week training program". "Note that Madcow 5×5 isn't a 12 week program"; some run it "20 weeks or longer"; stop "If you're stuck or bored". → **No set end, from the source.**
- Our work time: per lift 4-5 rests (three of 1-2 minutes, one of 3-5) plus five sets and plate changes, about 11-19 minutes; three lifts, 33-57 minutes; day C adds a back-off set. Steven's own first two sessions took 60 and 66 minutes in all. → work **45-60**, warm-up **5-10** and cool-down **5-10** ours; session **55-80**; week 3 × 55-80 = 165-240 minutes → **2.5-4 hours**.
- Tips: S1 ← "like warm-ups"; S-short 1 ← "Shorter rest times are fine during the first weeks"; S-short 2 ← the rest guidance; S-short 3 ← the back-off sentence. O and A as marked. App: `runner-lifting.ts` short variant keeps the first slot only and still moves the cursor ("Short session counted. Lifts you skipped keep their weight.").

### A2. The Pete Plan — https://thepeteplan.wordpress.com/the-pete-plan/ (FAQ on the same page)
- Warm-up: "Again, warm ups are largely down to personal preference." "The harder the session, the more you should warm up, though." "For the steady distance sessions there is no real need to do any warm up." "For the endurance intervals you might like to do somewhere between 1 and 2k at a steady pace," "with breaks to drink water." "For the speed intervals you might like to do between 2 and 3k, with short bursts at faster pace," "Warm up adequately, but don't row to exhaustion during the warm up!"
- Cool-down: not mentioned → ours.
- Steady distance: "approximately 8 to 15k in distance" … "if you're new to indoor rowing you might like to start out much shorter," "or if you have the time and inclination you might like to go longer."
- Core and extras: one speed and one endurance interval session a week, then "as much distance work as you have time for".
- Week: two interval sessions, three steady, one hard distance, one rest day: "Always take a complete rest day every week – it is as important as any of the sessions you do!" → 6 days, from the source (v1's 2 core days are ours → v1 marks `days`).
- Length: a "three week cycle, with sessions being repeated every three week period"; "not a plan to follow 52 weeks of the year", but no length → **No set end, from the source.**
- Level: not stated (already a gap). An easier option exists: the beginner plan https://thepeteplan.wordpress.com/beginner-training/ and the FAQ's easy / medium / hard weeks (2 s and 1 s per 500 m slower). Both matter for the later age step, not here.
- Our paces (estimates): intervals 1:50-2:05 per 500 m, steady 2:15-2:30, hard distance 2:00-2:10, warm-up rowed at steady pace.
  - Speed sessions (4 km of work): 8 × 500 m with 3:30 rests 39-41 min; pyramid (22.5 min of rest) 37-39; 4 × 1,000 m 30-32.
  - Endurance: 5 × 1,500 m 47.5-51; 4 × 2,000 m 44-48; 3k/2.5k/2k 37.5-41.
  - Hard distance 5 km and a little more: 20-26. Steady 8-15 km: 36-75.
  - Warm-up: speed 2-3 km = 9-15 min; endurance 1-2 km = 4.5-10; hard distance 1-2 km (ours) = 5-10; steady 0. Cool-down 5 (ours).
  - → work **20-75**, warm-up **0-15**, cool-down **5**; sessions run from hard distance 30 to a long steady row 80 → **30-80**.
  - v2 week (speed, steady, endurance, steady, hard, steady): low 44 + 47 + 30 + 3 × 41 = 244 min, high 61 + 66 + 41 + 3 × 80 = 408 → **4-7 hours**.
  - v1 week: low the two interval sessions 44 + 47 = 91; high those plus four steady rows of 80 = 447 → **1.5-7.5 hours**.
- App: `runner-rower.ts` short variant = 15 easy minutes, and the session stays next. A short steady row still counts (v2 gap, `advanceRower` distance path).

### A3. Concept2 2k, 12 weeks — https://www.concept2.com/training/plans/2k-erg-test-12-week
- Warm-up: "The warm up should consist of 5 to 10 minutes of rowing that begins easily, builds to moderate intensity, and includes a few short bursts of higher intensity near the end." → **warm-up 5-10, from the source.**
- Cool-down: not mentioned → ours, 5.
- Session length: not stated.
- Short on time, missed sessions: not mentioned. Day 4: "an optional 4th workout for those wishing to row 4 times per week." "Each week includes 3 rowing workouts." "Off days should include optional cross-training exercise."
- Length: "For a 12 week plan, follow Cycle 1 once and then Cycle 2 twice." → **12 weeks, from the source.**
- Rest: "Rest" is "very easy, zero intensity rowing". Rate "between 24 and 34". Level: not stated.
- Work from the definition (timed pieces are exact; rests count): 4 × 4 r2 22; 6 × 2 r1 17; 3 × 6 r3 24; 5 × 4 r2 28; 8 × 2 r1 23; 6 × 4 r2 34; 4 × 6 r3 33; 10 × 2 r1 29; 6 × 3 r2 28; 4 × 5 r3 29; 12 × 1 r1 23; 6 × 2 r2 22; 4 × 4 r3 25. Ours: 2,000 m test 7-9 min; steady 5-10 km at 2:15-2:30 = 22.5-50 min. → work **7-50** (estimate, as the test and steady rows depend on pace); session 5 + 7 + 5 = 17 up to 10 + 50 + 5 = 65 → **17-65**.
- Week: lightest (week 1, three days) 7 + 22 + 17 + 3 × 10 = 76 min; heaviest (weeks 5, 6, 9, 10 with day 4) 34 + 33 + 29 + 40 + 4 × 15 = 196 → **1-3.5 hours**.
- App: `runner-cardio.ts` short variant = 15 easy minutes (no sport), session stays next.

### A4. NHS Couch to 5K — https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/
- Warm-up: "each run begins with a 5-minute warm-up walk." "Before you start your run, take a few moments to do some stretches."
- Cool-down: "Each run ends with a 5-minute cool-down walk." "Stretching after your cool-down walk helps your muscles recover and may stop them feeling too tight the next day."
- Session length, stated per run: week 1 "Total time: 28 minutes 30 seconds (excluding stretches)"; week 2 29; week 3 25; week 4 31:30; week 5 31, 31, 30; week 6 34, 33, 35; week 7 35; week 8 38; week 9 40. The totals include both walks. → session **25-40**, warm-up **5**, cool-down **5**, work (running and walking between the walks) **15-30**, all from the source. Stretching is not counted, as the source says.
- Repeat and come back: "if you need to repeat any of the runs or weeks, that's totally okay." (week 5); "it's totally okay to repeat a week." (week 7); "you can always slow down or take a quick walk." (week 7, run 2); "You can always come back to the plan at any time."
- Short on time: not mentioned. Missed runs: not mentioned.
- Days and length: "you'll run 3 times a week"; "aim to have a rest day between each run"; "Over the next 9 weeks" → **9 weeks, from the source.**
- Week: 3 × 25 = 75 min to 3 × 40 = 120 → **1-2 hours** (rounding only).
- Not read in full: the hub page https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/ , which the plan page links for its "Before run" and "After run" stretches (`#warming-up-your-body`, `#cooling-down`). The fetch found no warm-up or cool-down text there; the stretches seem to be videos. No tip rests on that page.
- App: short variant of a run/walk session = 15 minutes of brisk walking, run stays next; "Repeat this week" exists (`repeatWeek`).

### A5. Hal Higdon Intermediate 5K — https://www.halhigdon.com/training-programs/5k-training/intermediate-5k/
- Warm-up, 400 m days: "Before starting this workout, warm-up by jogging a mile or two, stretching, and doing a few sprints of 100 meters." Cool-down: "Cool down afterwards with a short jog."
- Tempo: "This is a continuous run with an easy beginning, a buildup in the middle to near 10K race pace," "A typical tempo run would begin with 5-10 minutes easy running, continue with 10-15 faster running," "and finish with 5-10 minutes cooling down." The schedule's 30, 35 and 40 minutes include them.
- Easy runs: "When the schedule says "run," that suggests that you run at an easy pace." "Don't worry about how fast you run; just cover the distance suggested–or approximately the distance." Long runs: "Run 5 to 7 miles at a comfortable pace, not worrying about speed or distance." "Don't be afraid to stop to walk, or stop to drink." No warm-up for easy, fast or long runs → ours.
- Stretching: "An important addendum to any training program is stretching." Strength and stretching: "you can schedule these workouts on any day that is convenient for your schedule."
- Short on time, missed runs: not mentioned. Rest: "two designated days for rest: Mondays and Fridays"; 5 runs a week. Length 8 weeks; "designed for experienced runners, who have run 5K races before"; the Novice program is the easier option (not in the catalogue; for the later age step).
- Our paces (estimates), for someone who has raced a 5K in 25-30 minutes: easy and long 6:00-7:00 per km, fast 5:30-6:30, 5K 5:00-6:00, a hard 400 m 1:50-2:10, a 400 m jog or walk 2:30-3:30.
  - Easy 4.8 km 29-34 min, 3.2 km 19-22; long 8.1 km 49-57, 11.3 km 68-79; repeats 5 × 400 m 19-25, 8 × 400 m 32-42; tempo 30-40 (warm-up and cool-down inside); 5K 25-30.
  - Warm-up: repeats 1.6-3.2 km jog, stretch, sprints = 15-25 min; test and race 10-15 (ours); easy runs 0. Cool-down: 5 min walk and stretch after easy and long runs (ours), 5-10 after repeats and the 5K (ours).
  - → work **19-79**, warm-up **0-25**, cool-down **5-10**; session from the 3.2 km easy run (24) to the 11.3 km long run (84) → **25-85**.
  - Week: lightest week 8 (easy 34, tempo 30, easy 24, race 40) = 128 min; heaviest week 7 (easy 39, 8 × 400 m 77, easy 39, fast 8.1 km 58, long 84) = 297 → **2-5 hours**.
- App: short variant of a run = 15 easy minutes of running, run stays next.
