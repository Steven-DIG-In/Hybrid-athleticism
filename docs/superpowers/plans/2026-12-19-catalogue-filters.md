# Catalogue filters, commitment and names (step 1) Implementation Plan

> **Superseded in part (2026-12-20):** 1b (Task 1 and the card and page parts of Task 4) is superseded by `2026-12-20-program-facts-and-guidance.md`. The filter work waits for step 5 and must be re-planned against the real catalogue.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three filters at the top of the Train catalogue in priority order, Goal → Kind → Experience, each offering only what the catalogue has; non-matching programs in a folded "Not a match (n)" list with reasons; each card showing the program's commitment (days, minutes a session with warm-up and cool-down, hours a week, length); each program page showing warm-up and cool-down, "Short on time" and a quiet source credit; plain program names.

**Architecture:** Definitions gain the facts (`levels`, `time`, `weeks`, `estimated`), the guidance (`beforeAndAfter`, `shortOnTime`) and plain names. The coach (`recommend` in `src/lib/train/coaches.ts`) stays the one judge of match, now on goal, kind, level and kit only; days and time no longer decide anything. A pure `filterChoices` gives each filter's choices from the catalogue and the picks above it. `getCatalogue` returns the raw material once; the screen works out shelves and the folded list. No database change, no write.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, zod, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-17-catalogue-filters-design.md` (sections "Filters (revised…)", "Followed as designed", "Names", "Age"). **Research:** `docs/superpowers/research/2026-12-19-catalogue-filters-personas.md`. **Runs after:** `docs/superpowers/plans/2026-12-19-pete-plan-v2.md` (needs `petePlanV2`).

## Global Constraints

- Programs are off the shelf: few filters, choices only from what the catalogue has, no free ranges (Steven, 2026-12-19).
- Filter priority: Goal, then Kind, then Experience. Equipment joins in step 2. Days and time are shown, never filtered.
- "Changing one here does not change his settings": filters never call a server action and are not saved.
- "Programs that do not match are never silently hidden. They sit in a folded list, 'Not a match (3)', each with its reason."
- "A fact the source does not state is marked 'our estimate'."
- Programs run as designed. Facts, guidance and names are metadata: adding them to a published version changes no numbers, so no new version (CLAUDE.md).
- No trademarks or authors' names in program names or credits. Credit line: "Adapted from a public write-up" linking `sourceUrl`. Keys (`madcow-5x5`, `pete-plan`) do not change. Past workouts keep the names they were saved with.
- Age changes nothing for these programs: neither has an easier option in its source (spec, "Age").
- Steven uses an iPad: check layouts at 820 × 1180 and 1180 × 820. Phone layouts wait for the public release.
- Plain British English, short sentences.
- Suite green: `npm test`, `npm run build`, `npm run lint`.

## Review Focus

1. **His own programs at his settings** (goals strength + fitness from `hybrid_fitness`, both kinds intermediate): both on their shelves, Madcow still "You are on this". Test in Task 3.
2. **No goal ticked**, or no kind left: every program in the folded list with its reason; the screen says "Tick a goal to see programs." or "Tick a kind of training to see programs." Tests in Tasks 2 and 3.
3. **A goal that removes a ticked kind** (tick only Strength: no rower program serves it): Kind shows only Strength, and the rower programs sit in the folded list with the goal reason. Test in Task 2.
4. **His level with no program in that kind** (beginner rower): Experience still shows his level, marked "none yet", and the kind's programs go to the folded list with the level reason. Test in Task 2.
5. **Program page after filters changed** judges against his settings (the defaults). Test in Task 3.

---

### Task 1: Facts, guidance and plain names in the definitions

**Files:**
- Modify: `src/lib/train/format.ts` (`programSchema`)
- Modify: `src/lib/train/catalogue/madcow-5x5.ts`, `src/lib/train/catalogue/pete-plan.ts` (v1 and v2)
- Modify: `src/lib/train/__tests__/fixtures/kettlebell-program.ts`
- Modify: `src/components/train/ProgramRules.tsx` (credit line), `src/components/train/program-text.ts` (`PROGRAM_SHORT`), and the two doc comments naming Madcow in `train-home.state.ts` and `dashboard.state.ts`
- Test: `src/lib/train/__tests__/catalogue.test.ts`

**Interfaces:**
- Produces, on `ProgramDefinition` (each `[lo, hi]` is a pair of positive numbers with `lo <= hi`, zero allowed for warm-up):
  - `levels: Level[]` (min 1) — replaces `level`.
  - `time: { warmUp: [number, number]; work: [number, number]; coolDown: [number, number]; weeklyHours: [number, number] }` — minutes, except `weeklyHours`. Replaces `typicalMinutes`.
  - `weeks: number | null` — `null` = no set end.
  - `estimated: Fact[]`, `export type Fact = 'levels' | 'days' | 'time' | 'weeks'` (schema `factSchema`).
  - `beforeAndAfter: Tip[]` and `shortOnTime: Tip[]`, `export type Tip = { text: string; from: 'source' | 'ours' | 'app' }` (non-empty text).
  - `author` is removed (schema, definitions, display).

Values:

| | name | levels | time (warm-up / work / cool-down / hours a week) | weeks | estimated |
|---|---|---|---|---|---|
| `madcow-5x5` v1 | Three-Day Ramp 5×5 | intermediate | 5-10 / 45-60 / 5-10 / 3-4 | null | `['time']` |
| `pete-plan` v1 | Rower Three-Week Cycle | intermediate | 0-10 / 20-75 / 5-5 / 1.5-6 | null | `['levels', 'days', 'time']` |
| `pete-plan` v2 | Rower Three-Week Cycle | intermediate | 0-10 / 20-75 / 5-5 / 4-6.5 | null | `['levels', 'time']` |
| kettlebell fixture | (unchanged) | intermediate | 5-5 / 30-40 / 5-5 / 2-2.5 | null | `[]` |

Madcow work time is from his two sessions (66 and 60 minutes with setup); Pete Plan work runs from a 5 km hard row to a 15 km steady row at 2:15-2:30 per 500 m. `PROGRAM_SHORT`: `'madcow-5x5': 'TR'`, `'pete-plan': 'RC'`.

`beforeAndAfter`, exact text:
- Three-Day Ramp 5×5: source "The ramp sets are your warm-up for each lift: do every one." · ours "Before the first lift, take 5 to 10 minutes to warm up and wake up the hips, back and shoulders." · ours "Finish with 5 to 10 minutes of easy movement and stretching."
- Rower Three-Week Cycle (v1 and v2): source "Warm up as you like before intervals and hard rows. Steady rows need no real warm-up." · ours "Allow 5 to 10 minutes of easy rowing to warm up before intervals and hard rows." · ours "Row easy for 5 minutes to cool down."

`shortOnTime`, exact text (first line of the section on screen is "These programs work best followed as written."; it is screen copy, not a tip):
- Three-Day Ramp 5×5: source "Shorter rests are fine in the first weeks, while the weights are still light." · source "Rest 1 to 2 minutes after the light ramp sets. Keep the long rest for before the top set." · ours "If you must cut sets, keep each lift's top set: it is the one that moves your weights. Drop a light ramp set first." · app "No time at all? Rough day does the first lift only, and the other lifts keep their weights."
- Rower Three-Week Cycle (v1 and v2): source "The interval sessions are the core of each week; the rest is as much distance as you have time for. On a short day, shorten a steady row first." · source "A steady row can be as short as about 8 km." · ours "Keep the full rest between interval pieces. Your pace targets assume it." · app "No time at all? Rough day rows 15 easy minutes and keeps the session next in line."

Credit line in `ProgramRules`: `Adapted from a public write-up.` followed by the existing "Read the source" link.

- [ ] **Step 1: Write the failing tests** in `catalogue.test.ts`:
  - `carries the facts, and which are ours` — `{ name, levels, time, weeks, estimated }` of `getProgram('madcow-5x5')` and `getProgram('pete-plan')` (v2) and `getProgram('pete-plan', 1)` equal the table rows.
  - `names no author or trademark` — for every version in `ALL_VERSIONS` (export it for tests), `JSON.stringify` of `name` and `description` matches none of `/madcow|pete|stronglifts|concept2|strongfirst/i`, and the definition has no `author` key.
  - `marks whose advice each tip is` — Madcow `shortOnTime.map(t => t.from)` is `['source', 'source', 'ours', 'app']`; `beforeAndAfter.map(t => t.from)` is `['source', 'ours', 'ours']`.
  - `rejects bad facts` — `levels: []`, `time.work: [60, 45]`, `weeks: 0`, `estimated: ['colour']`, a tip with empty text, a tip `from: 'someone'`.
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/catalogue.test.ts` — FAIL.
- [ ] **Step 3: Implement** the schema, values, credit line and short names. Fix the compile errors the removals raise in `coaches.ts` minimally (`p.levels.includes(level)`); Task 2 rewrites those checks.
- [ ] **Step 4: Run** `npx vitest run src/lib/train` and `npx tsc --noEmit` — catalogue tests pass; coach tests may fail only where Task 2 changes them.
- [ ] **Step 5: Commit** `feat(train): programs carry their commitment, warm-up and short-on-time guidance, under plain names`

### Task 2: The coach judges on goal, kind and level; choices come from the catalogue

**Files:**
- Modify: `src/lib/train/coaches.ts`
- Test: `src/lib/train/__tests__/coaches.test.ts`, `src/lib/train/__tests__/third-program.test.ts`

**Interfaces:**
- Consumes: Task 1's `levels`.
- Produces (in `coaches.ts`; export `goalSchema` from `format.ts`):
  - `export type CatalogueFilters = { goals: Goal[]; kinds: Domain[]; levels: Record<Domain, Level> }`.
  - `export type Athlete = CatalogueFilters & { kit: string[]; history: { programKey: string; status: 'finished' | 'stopped' }[] }` (drops `daysPerWeek`, `sessionMinutes`).
  - `export function defaultFilters(settings: { levels: Record<Domain, Level> }, archetype: string | null): CatalogueFilters` — goals `goalsFromProfile(archetype)`, kinds = every domain, levels from settings.
  - `export type FilterChoices = { goals: Goal[]; kinds: Domain[]; levels: Record<Domain, { level: Level; available: boolean }[]> }`.
  - `export function filterChoices(catalogue: ProgramDefinition[], f: CatalogueFilters): FilterChoices` — goals: every goal some program has, in `goalSchema.options` order; kinds: domains with a program sharing a ticked goal, in `domainSchema.options` order; levels per kind in that list: every level a program of that kind with a ticked goal covers (`available: true`), plus his own level for the kind if missing (`available: false`), in `levelSchema.options` order.
  - `export function tidyFilters(catalogue, f): CatalogueFilters` — removes ticked kinds no longer in `filterChoices(...).kinds`. Called by the screen after every change.
  - `recommend(domain, athlete, catalogue)`: passes when the kind is ticked, the program shares a ticked goal, its `levels` include his level for the domain, and the kit check passes (unchanged). Failed checks first. Days and time give no reason and no score. Score keeps goals (+2 each shared) and history (+1 finished, −2 stopped).

Exact reason strings:
- Goal ok `"Fits your goals: strength."` (unchanged); miss `"Built for fitness and endurance, and you picked strength."`
- Kind miss `"A rower program, and you did not tick Rower."` (label maps live in `coaches.ts`).
- Level ok `"Built for intermediates."`; two `"Built for beginners and intermediates."`; miss `"Built for intermediates, and you are set to beginner."`
- Kit unchanged.

- [ ] **Step 1: Write the failing tests** (`steven = { ...defaultFilters({ levels: { strength: 'intermediate', rower: 'intermediate' } }, 'hybrid_fitness'), kit: KIT, history: [] }`):
  - `recommends both programs at his settings with exact reasons` — Madcow: `['Built for intermediates.', 'You have the kit: barbell and rack.', 'Fits your goals: strength.']`; Pete Plan: `['Built for intermediates.', 'You have the kit: rower.', 'Fits your goals: fitness.']`; both `'recommended'`.
  - `misses on goal, kind and level with what was picked` — goals `['strength']` on rower → first reason is the goal miss; kinds `['strength']` on rower → the kind miss; strength level `'beginner'` → `'Built for intermediates, and you are set to beginner.'`.
  - `matches a program built for two levels on either`.
  - `offers only what the catalogue has` — `filterChoices(CATALOGUE, steven)` equals `{ goals: ['strength', 'muscle', 'fitness', 'endurance'], kinds: ['strength', 'rower'], levels: { strength: [{ level: 'intermediate', available: true }], rower: [{ level: 'intermediate', available: true }] } }`.
  - `a goal narrows the kinds` — with goals `['strength']`, `kinds` is `['strength']` and `tidyFilters` drops `'rower'` from a filter that ticked it.
  - `keeps his own level on offer when no program has it` — rower level `'beginner'` → rower levels `[{ level: 'beginner', available: false }, { level: 'intermediate', available: true }]`.
  Update the existing coach and third-program tests to the new shape rather than deleting them.
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/coaches.test.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/lib/train` — PASS.
- [ ] **Step 5: Commit** `feat(train): goal, kind and level decide a match, with choices from the catalogue`

### Task 3: Catalogue data once, the view worked out on the screen

**Files:**
- Modify: `src/lib/actions/train-programs.actions.ts` (`getCatalogue`), `src/lib/actions/train-programs.helpers.ts` (types)
- Create: `src/components/train/catalogue.state.ts`
- Modify: `src/components/train/ProgramScreen.tsx`
- Test: `src/components/train/__tests__/catalogue.state.test.ts`, `src/lib/actions/__tests__/train-programs.actions.test.ts`

**Interfaces:**
- Consumes: Task 2's `CatalogueFilters`, `Athlete`, `defaultFilters`, `recommend`, `COACHES`.
- Produces:
  - `export type CatalogueData = { settingsSaved: boolean; defaults: CatalogueFilters; athlete: Pick<Athlete, 'kit' | 'history'>; programs: { def: ProgramDefinition; active: { enrolmentId: string } | null }[] }` in `train-programs.helpers.ts`; `getCatalogue(): Promise<ActionResult<CatalogueData>>`. `defaults = defaultFilters(settings, profile.goal_archetype ?? null)`; `programs` = every `CATALOGUE` entry with today's newest-live-enrolment rule. The profile read drops `session_duration_minutes`.
  - `catalogue.state.ts`: `CatalogueItem = { def; rec; active }`, `CatalogueView = { shelves: { domain; coach; items: CatalogueItem[] }[]; misses: CatalogueItem[] }`, `catalogueView(data, filters): CatalogueView` (shelves only for ticked kinds, in `domainSchema.options` order, holding `recommended` and `fits`; `misses` = every `not-now` from all domains, by name), `findItem(view, key): CatalogueItem | null`.
  - `ProgramScreen` uses `findItem(catalogueView(data, data.defaults), def.key)`.

- [ ] **Step 1: Write the failing tests** (`CatalogueData` built by hand from `CATALOGUE`, Steven's kit, Madcow active as `en-1`):
  - `at his settings both programs are on their shelves` — `shelves.map(s => [s.domain, s.items.map(i => i.def.key)])` equals `[['strength', ['madcow-5x5']], ['rower', ['pete-plan']]]`, Madcow's `active.enrolmentId` is `'en-1'`, `misses` empty.
  - `ticking only Strength as goal sends the rower program to misses with the goal reason first`.
  - `with no goal ticked every program is a miss, sorted by name` — `misses.map(i => i.def.key)` equals `['pete-plan', 'madcow-5x5']` ("Rower Three-Week Cycle" < "Three-Day Ramp 5×5").
  - `findItem finds a program on a shelf or in misses, and null for an unknown key`.
  - In the action test: `defaults` from saved levels + archetype, `athlete.kit` from `equipment_list`, `programs` keys `['madcow-5x5', 'pete-plan']`, `active` set for a live enrolment; the signed-out test stays.
- [ ] **Step 2: Run** both files — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both files and `npx tsc --noEmit` (CatalogueScreen may not compile until Task 4; note it).
- [ ] **Step 5: Commit** `feat(train): the catalogue sends its programs once and the screen sorts them by the filters`

### Task 4: Filter bar, folded list, commitment and guidance on screen

**Files:**
- Create: `src/components/train/CatalogueFilterBar.tsx`, `src/components/train/ProgramGuidance.tsx`
- Modify: `src/components/train/CatalogueScreen.tsx`, `src/components/train/ProgramCard.tsx`, `src/components/train/ProgramScreen.tsx`, `src/components/train/program-text.ts`
- Test: `src/components/train/__tests__/program-text.test.ts`

**Interfaces:**
- Consumes: Tasks 1-3.
- Produces in `program-text.ts`:
  - `export function commitmentLines(def: ProgramDefinition): string[]` — exactly three lines:
    1. days: `daysLabel(def)` plus `" (our estimate)"` when `estimated` has `'days'`;
    2. session: `"55 to 80 minutes a session: warm-up 5 to 10, training 45 to 60, cool-down 5 to 10"` (total = sum of the ends; a pair with equal ends reads as one number, `0 to 10` reads `"up to 10"`), plus `" (our estimate)"` when `'time'` is estimated;
    3. week and length: `"About 3 to 4 hours a week · no set end"` / `"· 12 weeks"`, with `" (our estimate)"` after the hours when `'time'` is estimated and after the length when `'weeks'` is.
  - `export function levelsLabel(def): string` — `"Intermediate"`, `"Beginner to intermediate"`, plus `" (our estimate)"` when `'levels'` is estimated.
  - `VERDICT_LABELS['not-now']` becomes `'Not a match'`; `minutesLabel` removed.
- `CatalogueFilterBar({ value, choices, defaults, onChange })` — three labelled rows of toggle chips (at least 44 px), top to bottom Goal, Kind, Experience; each shows only `choices`; Experience has one row per ticked kind, with unavailable levels shown disabled and marked "none yet". Every change goes through `tidyFilters`. "Back to my settings" appears when `value` differs from `defaults` (ticks compared regardless of order).
- `ProgramGuidance({ def })` — two sections: "Warm-up and cool-down" (`beforeAndAfter`) and "Short on time" (opens with "These programs work best followed as written.", then `shortOnTime`); each tip followed by a small label "from the source", "our advice" or "in the app". `ProgramScreen` shows it after `SessionList`, before `ProgramRules`.
- `CatalogueScreen` keeps the settings-first branch; holds the filters in state seeded from `data.defaults`; renders the bar, the shelves (an empty ticked shelf says "Nothing here fits your filters."), and, when misses exist, a closed `<details>` "Not a match (n)" of `ProgramCard`s. No goal: "Tick a goal to see programs."; goals but no kind: "Tick a kind of training to see programs."
- `ProgramCard` shows `levelsLabel` and `commitmentLines` instead of today's days · minutes · level line. On iPad widths the shelves lay cards two to a row.

- [ ] **Step 1: Write the failing tests** in `program-text.test.ts`:

```ts
it('writes the commitment of each live program', () => {
  expect(commitmentLines(getProgram('madcow-5x5')!)).toEqual([
    '3 days a week',
    '55 to 80 minutes a session: warm-up 5 to 10, training 45 to 60, cool-down 5 to 10 (our estimate)',
    'About 3 to 4 hours a week (our estimate) · no set end',
  ])
  expect(commitmentLines(getProgram('pete-plan')!)).toEqual([
    '6 days a week',
    '25 to 90 minutes a session: warm-up up to 10, training 20 to 75, cool-down 5 (our estimate)',
    'About 4 to 6.5 hours a week (our estimate) · no set end',
  ])
})
it('labels levels with our estimate', () => {
  expect(levelsLabel(getProgram('pete-plan')!)).toBe('Intermediate (our estimate)')
  expect(levelsLabel({ ...getProgram('madcow-5x5')!, levels: ['beginner', 'intermediate'] })).toBe('Beginner to intermediate')
})
it('calls a program that misses the filters not a match', () => {
  expect(verdictLabel('not-now')).toBe('Not a match')
})
```

- [ ] **Step 2: Run** `npx vitest run src/components/train/__tests__/program-text.test.ts` — FAIL.
- [ ] **Step 3: Implement** the helpers and components, following the chip styling of `SettingsForm.tsx` and `DaysPicker.tsx`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint` — green.
- [ ] **Step 5: Commit** `feat(train): catalogue filters by goal, kind and level; each program's commitment and guidance`

### Task 5: See it, then release on his yes

- [ ] **Step 1:** `npm run build` succeeds.
- [ ] **Step 2:** Dev server (port 3001), temporary test account (delete it afterwards; never touch Steven's rows), settings intermediate, archetype `hybrid_fitness`. At 820 × 1180 and 1180 × 820, screenshot: the catalogue with both programs and their commitment; Goal set to Strength only (Kind narrows, the rower program in "Not a match (1)", opened); no goal ticked; the Three-Day Ramp 5×5 page with "Warm-up and cool-down", "Short on time" and the credit line.
- [ ] **Step 3:** Whole-branch review (fresh reviewer), then `/simplify` over the changed files.
- [ ] **Step 4:** Show Steven the screenshots. On his yes: merge to `main`, push, check the production deployment is READY and the catalogue loads for him.
- [ ] **Step 5:** `CLAUDE.md`: test count, and under Train: "The catalogue filters by goal, kind and level only, choices from the catalogue (`filterChoices`); days and time are shown as the program's commitment, never filtered. Program names are plain; keys never change."
