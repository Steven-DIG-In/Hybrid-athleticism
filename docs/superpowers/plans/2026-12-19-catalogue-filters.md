# Catalogue filters (step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filters at the top of the Train catalogue (kind, goal, experience, a time range, days a week), filled in from his settings and profile, with non-matching programs in a folded "Not a match (n)" list that gives each one's reason, and cards that show level, days, minutes and length, with "our estimate" where the source is silent; each program page gains "Short on time" guidance.

**Architecture:** Program definitions gain the facts the filters need (`levels`, `minutes`, `weeks`, `estimated`) and their `shortOnTime` tips. The existing coach (`recommend` in `src/lib/train/coaches.ts`) stays the one place that decides match or not; its hard checks now follow the filter values instead of the saved settings, and gain kind, goal and a time range. `getCatalogue` returns the raw material once; the client works out shelves and the folded list with a pure function every time a filter changes. No database change, no write: filters live in the screen's state only.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, zod, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-17-catalogue-filters-design.md` (sections "Filters", "Age", "Order of work" step 1). **Research:** `docs/superpowers/research/2026-12-19-catalogue-filters-personas.md`.

## Global Constraints

- Programs stay published and unchanged: no change to sessions, sets, weights, steps or progression. Adding facts to version 1 definitions is allowed because they change no numbers (CLAUDE.md: "Change a live program's numbers = a new version").
- `src/lib/train/` stays pure: no imports from `src/lib/ai/`, Supabase or Next.
- "Changing one here does not change his settings": filters never call a server action and are not saved.
- "Programs that do not match are never silently hidden. They sit in a folded list, 'Not a match (3)', each with its reason."
- Time is a range and matches on overlap (Steven, 2026-12-19). A program that can run past the top of his range still matches and says: "Some sessions run to 70 minutes, past your 60."
- Goal is a filter in this step (Steven, 2026-12-19), using the app's existing goals: strength, muscle, fitness, endurance.
- "Each card shows level, days, minutes and length. A fact the source does not state is marked 'our estimate'."
- Equipment is NOT a filter in this step (step 2 of the spec's order). The existing kit check against `profiles.equipment_list` stays as it is today.
- Age: neither Madcow nor the Pete Plan has an easier option in its source, and the spec says "Where a source has no easier option, age changes nothing." Nothing is built for age in this step; it arrives with the first program that has an easier option (StrongLifts, step 5).
- UI copy is plain British English, short sentences, no jargon (Steven's preference throughout Train).
- Days choices are 1 to 7 (spec updated 2026-12-19).
- "Short on time" tips never change a program: they are text. The Rough day button is unchanged.
- Suite baseline: 2,036 passing + 1 todo. `npm test`, `npm run build`, `npm run lint` all green before release.

## Review Focus

1. **His own programs at his settings** (60-minute profile, Madcow 50-70, Pete Plan 40-65): both match, each with the "past your 60" reason, and still carry "You are on this". Test in Task 3.
2. **No kind or no goal ticked.** Every program goes to the folded list with its reason; the screen says "Tick a kind of training to see programs." (no kind) or "Tick a goal to see programs." (no goal) instead of empty shelves. Tests in Tasks 2 and 3.
3. **Profile minutes missing, odd or long** (null, 20, 50, 90, 120). Default range is from Any to: null → Any, 20 → 30, 50 → 60, 90 → 90, 120 → Any (the smallest "to" choice not below his minutes). Test in Task 2.
4. **A "from" not below the "to"** (from 60, to 45). The bar never lets this happen: picking a "from" at or above "to" moves "to" to Any; picking a "to" at or below "from" moves "from" to Any. Test in Task 4 (pure helper).
5. **A ticked kind whose shelf ends up empty** shows its coach and "Nothing here fits your filters." Test in Task 3.
6. **Program page after the filters changed** judges against his settings (the defaults). Test in Task 3.

---

### Task 1: Program facts in the definition

**Files:**
- Modify: `src/lib/train/format.ts` (`programSchema`, around lines 70-95)
- Modify: `src/lib/train/catalogue/madcow-5x5.ts`, `src/lib/train/catalogue/pete-plan.ts`
- Modify: `src/lib/train/__tests__/fixtures/kettlebell-program.ts`
- Test: `src/lib/train/__tests__/catalogue.test.ts`

**Interfaces:**
- Produces, on `ProgramDefinition`:
  - `levels: Level[]` (min 1) — replaces `level`.
  - `minutes: { min: number; max: number }` — replaces `typicalMinutes`. `max` is the longest core session including warm-up. Schema rejects `min > max`.
  - `weeks: number | null` — positive int; `null` means no set end.
  - `estimated: Fact[]` where `export type Fact = 'levels' | 'days' | 'minutes' | 'weeks'` (exported from `format.ts`, schema `factSchema`).
  - `shortOnTime: { text: string; from: 'source' | 'ours' | 'app' }[]` (may be empty) — how to shorten a session; `from` says whose advice it is.

Values (decided here; do not look them up again):

| Program | levels | minutes | weeks | estimated |
|---|---|---|---|---|
| Madcow 5x5 | `['intermediate']` | `{ min: 50, max: 70 }` | `null` | `['minutes']` |
| Pete Plan | `['intermediate']` | `{ min: 40, max: 65 }` | `null` | `['levels', 'days', 'minutes']` |
| kettlebell fixture | `['intermediate']` | `{ min: 30, max: 40 }` | `null` | `[]` |

Madcow minutes come from his two sessions (66 and 60 minutes) plus a margin; its level and open length are in its write-ups ("for intermediate lifters"; "isn't a 12 week program"). Pete Plan minutes use 2:05-2:30 per 500 m plus warm-up. Pete Plan level is ours, and so are its 2 fewest days: the source prescribes 6 sessions a week. Its open length is the source's.

`shortOnTime`, exact text (sources in the research brief):

Madcow 5x5:
1. source: "Shorter rests are fine in the first weeks, while the weights are still light."
2. source: "Rest 1 to 2 minutes after the light ramp sets. Keep the long rest for before the top set."
3. ours: "If you must cut sets, keep each lift's top set: it is the one that moves your weights. Drop a light ramp set first."
4. app: "No time at all? Rough day does the first lift only, and the other lifts keep their weights."

The Pete Plan:
1. source: "The week is built on the two interval sessions. On a short week do those, and cut the steady and hard distance."
2. source: "A steady row can be as short as about 8 km."
3. ours: "Keep the full rest between pieces. Your pace targets assume it."
4. app: "No time at all? Rough day rows 15 easy minutes and keeps the session next in line."

The kettlebell fixture gets `shortOnTime: []`.

- [ ] **Step 1: Write the failing tests** in `catalogue.test.ts`:

```ts
it('carries the facts the filters use, and which are ours', () => {
  const pick = (k: string) => {
    const p = getProgram(k)!
    return { levels: p.levels, minutes: p.minutes, weeks: p.weeks, estimated: p.estimated }
  }
  expect(pick('madcow-5x5')).toEqual({ levels: ['intermediate'], minutes: { min: 50, max: 70 }, weeks: null, estimated: ['minutes'] })
  expect(pick('pete-plan')).toEqual({ levels: ['intermediate'], minutes: { min: 40, max: 65 }, weeks: null, estimated: ['levels', 'days', 'minutes'] })
})
it('gives each live program four short-on-time tips, whose advice each one is', () => {
  expect(getProgram('madcow-5x5')!.shortOnTime.map((t) => t.from)).toEqual(['source', 'source', 'ours', 'app'])
  expect(getProgram('pete-plan')!.shortOnTime.map((t) => t.from)).toEqual(['source', 'source', 'ours', 'app'])
  expect(getProgram('madcow-5x5')!.shortOnTime[2].text).toBe(
    "If you must cut sets, keep each lift's top set: it is the one that moves your weights. Drop a light ramp set first.")
})
it('rejects no level, minutes the wrong way round, and a fact it does not know', () => {
  rejects({ ...clone(), levels: [] })
  rejects({ ...clone(), minutes: { min: 70, max: 50 } })
  rejects({ ...clone(), weeks: 0 })
  rejects({ ...clone(), estimated: ['colour'] })
  rejects({ ...clone(), shortOnTime: [{ text: '', from: 'ours' }] })
  rejects({ ...clone(), shortOnTime: [{ text: 'x', from: 'someone' }] })
})
```

- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/catalogue.test.ts` — expect FAIL (properties undefined).
- [ ] **Step 3: Change the schema and the three definitions** as in the table. Remove `level` and `typicalMinutes` entirely; fix every compile error the removal raises in `src/lib/train/coaches.ts` minimally (`p.levels.includes(level)`, `p.minutes.max`) — Task 2 rewrites those checks properly.
- [ ] **Step 4: Run** `npx vitest run src/lib/train` and `npx tsc --noEmit` — catalogue tests PASS; coach tests may fail only where Task 2 will change wording.
- [ ] **Step 5: Commit** `feat(train): programs state levels, minutes, length, which facts are ours, and how to shorten a session`

### Task 2: The coach judges against the filters

**Files:**
- Modify: `src/lib/train/coaches.ts`
- Test: `src/lib/train/__tests__/coaches.test.ts`, `src/lib/train/__tests__/third-program.test.ts`

**Interfaces:**
- Consumes: Task 1's `levels`, `minutes`, `estimated`.
- Produces (all in `coaches.ts`):
  - `export type CatalogueFilters = { kinds: Domain[]; goals: Goal[]; levels: Record<Domain, Level>; daysPerWeek: number; minutesFrom: number | null; minutesTo: number | null }` — `null` means "any" at that end.
  - `export type Athlete = CatalogueFilters & { kit: string[]; history: { programKey: string; status: 'finished' | 'stopped' }[] }` (`goals`, `daysPerWeek`, `levels` keep their names; `sessionMinutes` is replaced by the two ends).
  - `export const FROM_CHOICES = [30, 45, 60] as const`, `export const TO_CHOICES = [30, 45, 60, 90] as const`, `export const DAY_CHOICES = [1, 2, 3, 4, 5, 6, 7] as const`, `export const GOALS = goalSchema.options` (export `goalSchema` from `format.ts`).
  - `export function defaultFilters(settings: { daysPerWeek: number; levels: Record<Domain, Level> }, profile: { minutes: number | null; archetype: string | null }): CatalogueFilters` — kinds = all of `domainSchema.options`; goals = `goalsFromProfile(archetype)`; `minutesFrom = null`; `minutesTo` = the smallest `TO_CHOICES` value not below his minutes, or `null` when minutes is null or above 90.
  - `recommend(domain, athlete, catalogue)` keeps its signature and verdicts. A program passes when: kind ticked; shares a ticked goal; its `levels` include the filter level for its domain; kit check passes (unchanged); `coreDaysPerWeek <= daysPerWeek`; and its minutes overlap the range: `(minutesTo === null || p.minutes.min <= minutesTo) && (minutesFrom === null || p.minutes.max >= minutesFrom)`. Failed checks come first in `reasons`, as today. The goals score (+2 per shared goal) stays.

Exact reason strings (pinned by tests). "Your range" reads `"45 to 60"`, `"up to 60"` (no from), `"60 or more"` (no to); with neither end there is no time reason.
- Kind miss: `"A rower program, and you did not tick Rower."` (put the label maps the coach needs in `coaches.ts`, not imported from components).
- Goal ok: `"Fits your goals: strength."` (unchanged wording); miss: `"Built for fitness and endurance, and you picked strength."`
- Level ok: `"Built for intermediates."`; two levels: `"Built for beginners and intermediates."`; miss: `"Built for intermediates, and you picked beginner."`
- Days ok: `"Needs 3 days a week; you have 5."` (unchanged); miss: `"Needs 3 days a week, and you picked 2."`
- Time ok and inside: `"Sessions take 50 to 70 minutes, inside your range."`; ok but past the top: `"Some sessions run to 70 minutes, past your 60."`; miss: `"Sessions take 20 to 30 minutes, and you picked 45 to 60."` (min equal to max reads `"about 30 minutes"`).
- Kit: unchanged.

- [ ] **Step 1: Write the failing tests** in `coaches.test.ts` (`steven` becomes `{ ...defaultFilters({ daysPerWeek: 5, levels }, { minutes: 60, archetype: 'hybrid_fitness' }), kit: KIT, history: [] }`):

```ts
it('fills the filters from his settings and profile', () => {
  expect(steven).toMatchObject({ kinds: ['strength', 'rower'], goals: ['strength', 'fitness'], daysPerWeek: 5, minutesFrom: null, minutesTo: 60 })
  const to = (m: number | null) => defaultFilters({ daysPerWeek: 5, levels }, { minutes: m, archetype: null }).minutesTo
  expect([null, 20, 45, 50, 60, 90, 120].map(to)).toEqual([null, 30, 45, 60, 60, 90, null])
})
it('keeps Madcow for him at 60 minutes and says sessions can run past', () => {
  const [rec] = recommend('strength', steven, CATALOGUE)
  expect(rec.verdict).toBe('recommended')
  expect(rec.reasons).toContain('Some sessions run to 70 minutes, past your 60.')
})
it('misses a program whose sessions are all below the range', () => {
  const short = { ...madcow, key: 'short', name: 'short', minutes: { min: 20, max: 30 } }
  const [rec] = recommend('strength', { ...steven, minutesFrom: 45, minutesTo: 60 }, [short])
  expect([rec.verdict, rec.reasons[0]]).toEqual(['not-now', 'Sessions take 20 to 30 minutes, and you picked 45 to 60.'])
})
it('misses on goal, kind, level and days with the picked values', () => {
  expect(recommend('rower', { ...steven, goals: ['strength'] }, CATALOGUE)[0].reasons[0]).toBe('Built for fitness and endurance, and you picked strength.')
  expect(recommend('rower', { ...steven, kinds: ['strength'] }, CATALOGUE)[0].reasons[0]).toBe('A rower program, and you did not tick Rower.')
  const picky = { ...steven, daysPerWeek: 2, levels: { ...steven.levels, strength: 'beginner' as const } }
  expect(recommend('strength', picky, CATALOGUE)[0].reasons.slice(0, 2)).toEqual([
    'Built for intermediates, and you picked beginner.', 'Needs 3 days a week, and you picked 2.',
  ])
})
it('matches a program built for two levels on either', () => {
  const two = { ...madcow, key: 'two', name: 'two', levels: ['beginner', 'intermediate'] as Level[] }
  const rec = recommend('strength', { ...steven, levels: { ...steven.levels, strength: 'beginner' as const } }, [two])[0]
  expect(rec.verdict).toBe('recommended')
  expect(rec.reasons[0]).toBe('Built for beginners and intermediates.')
})
it('gives no time reason when the range is any to any', () => {
  const [rec] = recommend('strength', { ...steven, minutesTo: null }, CATALOGUE)
  expect(rec.reasons.some((r) => /minutes/.test(r))).toBe(false)
})
```

Update the existing Madcow and Pete Plan "exact reasons" tests to the new outcomes rather than deleting them, and `third-program.test.ts`'s athlete to the new shape and its expected reasons.

- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/coaches.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** in `coaches.ts` per the Interfaces block. Level and goal wording for two or more uses the existing `joinList`.
- [ ] **Step 4: Run** `npx vitest run src/lib/train` — PASS.
- [ ] **Step 5: Commit** `feat(train): the coach judges programs against the filters: kind, goal, level, days and a time range`

### Task 3: Catalogue data once, the view worked out on the phone

**Files:**
- Modify: `src/lib/actions/train-programs.actions.ts` (`getCatalogue`, `CatalogueItem`, `CatalogueSection` at lines 162-206)
- Create: `src/components/train/catalogue.state.ts`
- Modify: `src/components/train/ProgramScreen.tsx`
- Test: `src/components/train/__tests__/catalogue.state.test.ts`, `src/lib/actions/__tests__/train-programs.actions.test.ts`

**Interfaces:**
- Consumes: Task 2's `CatalogueFilters`, `Athlete`, `defaultFilters`, `recommend`, `COACHES`.
- Produces:
  - `getCatalogue(): Promise<ActionResult<CatalogueData>>` with
    `export type CatalogueData = { settingsSaved: boolean; defaults: CatalogueFilters; athlete: Pick<Athlete, 'kit' | 'history'>; programs: { def: ProgramDefinition; active: { enrolmentId: string } | null }[] }` — type exported from `train-programs.helpers.ts` (a `'use server'` file cannot export types). `defaults = defaultFilters(settings, { minutes: profile.session_duration_minutes ?? null, archetype: profile.goal_archetype ?? null })`. `programs` is every `CATALOGUE` entry with the same newest-live-enrolment rule as today.
  - In `catalogue.state.ts`:
    `export type CatalogueItem = { def: ProgramDefinition; rec: Recommendation; active: { enrolmentId: string } | null }`
    `export type CatalogueView = { shelves: { domain: Domain; coach: { name: string; intro: string }; items: CatalogueItem[] }[]; misses: CatalogueItem[] }`
    `export function catalogueView(data: CatalogueData, filters: CatalogueFilters): CatalogueView` — runs `recommend` per domain with `{ ...data.athlete, ...filters }`; shelves only for ticked kinds, in `domainSchema.options` order, holding `recommended` and `fits`; `misses` holds every `not-now` item from all domains, sorted by program name.
    `export function findItem(view: CatalogueView, key: string): CatalogueItem | null`
- `ProgramScreen` uses `findItem(catalogueView(data, data.defaults), def.key)` (Review Focus 6).

- [ ] **Step 1: Write the failing tests** in `catalogue.state.test.ts`, building `CatalogueData` by hand from `CATALOGUE` with Steven's kit and Madcow active as `en-1`:
  - `at his settings both programs are on their shelves, Madcow still active` → `shelves.map(s => [s.domain, s.items.map(i => i.def.key)])` equals `[['strength', ['madcow-5x5']], ['rower', ['pete-plan']]]`; Madcow's `active.enrolmentId` is `'en-1'`; `misses` is empty.
  - `a range of 90 or more sends both to misses, sorted by name` → `misses.map(i => i.def.key)` equals `['madcow-5x5', 'pete-plan']` ("Madcow 5x5" < "The Pete Plan"), Madcow still carrying `'en-1'`. Use `minutesFrom: 90, minutesTo: null` (Madcow tops out at 70, the Pete Plan at 65).
  - `ticking only Strength as goal moves the Pete Plan to misses with the goal reason first`.
  - `unticking Rower drops its shelf and moves the Pete Plan to misses with the kind reason first`.
  - `with no kind ticked there are no shelves and every program is a miss`.
  - `findItem finds a program on a shelf or in misses, and null for an unknown key`.
  In `train-programs.actions.test.ts`, replace the existing `getCatalogue` shape assertions with: `defaults` from saved settings + profile minutes, `athlete.kit` from `equipment_list`, `programs` keys `['madcow-5x5', 'pete-plan']`, `active` set for a live enrolment; keep the signed-out test.
- [ ] **Step 2: Run** `npx vitest run src/components/train/__tests__/catalogue.state.test.ts src/lib/actions/__tests__/train-programs.actions.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `getCatalogue`, `catalogue.state.ts`, and the `ProgramScreen` change.
- [ ] **Step 4: Run** both test files and `npx tsc --noEmit` — PASS (CatalogueScreen may still fail to compile; Task 4 rewrites it — if so, run tsc after Task 4 and note it).
- [ ] **Step 5: Commit** `feat(train): the catalogue sends its programs once and the screen sorts them by the filters`

### Task 4: Filters, folded list and facts on the screen

**Files:**
- Create: `src/components/train/CatalogueFilterBar.tsx`, `src/components/train/ShortOnTime.tsx`, `src/components/train/catalogue-filters.state.ts`
- Modify: `src/components/train/CatalogueScreen.tsx`, `src/components/train/ProgramCard.tsx`, `src/components/train/program-text.ts`
- Test: `src/components/train/__tests__/program-text.test.ts`

**Interfaces:**
- Consumes: Task 2's `FROM_CHOICES`, `TO_CHOICES`, `DAY_CHOICES`, `GOALS`, `CatalogueFilters`; Task 3's `catalogueView`, `CatalogueData`.
- Produces in `program-text.ts`:
  - `export function factsLine(def: ProgramDefinition): string` — joins with `" · "`: levels (`LEVEL_LABELS`, two joined with " to ": "Beginner to intermediate"), `daysLabel(def)`, minutes (`"50 to 70 minutes"`, or `"About 60 minutes"` when min equals max), weeks (`"8 weeks"` / `"1 week"`, or `"No set end"` when null). Each fact listed in `def.estimated` gets `" (our estimate)"` appended.
  - `VERDICT_LABELS['not-now']` becomes `'Not a match'`.
  - Remove `minutesLabel` if nothing else uses it.
- In a new `src/components/train/catalogue-filters.state.ts`: `export function pickFrom(f: CatalogueFilters, from: number | null): CatalogueFilters` and `export function pickTo(f: CatalogueFilters, to: number | null): CatalogueFilters` — set that end; if the result has `from >= to` (both non-null), the other end becomes `null` (Review Focus 4). `export function sameFilters(a, b): boolean` (order of ticked kinds and goals does not matter).
- `CatalogueFilterBar({ value, defaults, onChange }: { value: CatalogueFilters; defaults: CatalogueFilters; onChange: (f: CatalogueFilters) => void })` — labelled rows of toggle chips, each at least 44 px tall: Kind (multi-select, `DOMAIN_LABELS`), Goal (multi-select, "Strength", "Muscle", "Fitness", "Endurance"), Experience (one row of three chips per ticked kind, labelled with the kind), Time as two rows, "From" ("Any", "30", "45", "60") and "To" ("30", "45", "60", "90", "Any"), and Days ("1" to "7", label "Days a week"). A "Back to my settings" text button appears only when `!sameFilters(value, defaults)` and resets to them. No server calls.
- `ShortOnTime({ def }: { def: ProgramDefinition })` in `src/components/train/ShortOnTime.tsx`: heading "Short on time", one line per tip with a small label after it: "from the source", "our advice", "in the app". Renders nothing when `def.shortOnTime` is empty. `ProgramScreen` shows it after `ProgramRules`.
- `CatalogueScreen`: keeps the settings-first branch unchanged; holds `useState<CatalogueFilters>` seeded from `data.defaults`; renders the bar, then each shelf (coach header as today; when a shelf has no items, the line "Nothing here fits your filters."), then, only when misses exist, a `<details>` whose summary reads `Not a match (${misses.length})`, closed by default, listing each as a `ProgramCard`. With no kind ticked: the line "Tick a kind of training to see programs." in place of shelves; with kinds but no goal: "Tick a goal to see programs."
- `ProgramCard` shows `factsLine(def)` where it showed days, minutes and level.

- [ ] **Step 1: Write the failing tests** in `program-text.test.ts`:

```ts
it('writes the facts line with our estimates marked', () => {
  expect(factsLine(getProgram('madcow-5x5')!)).toBe(
    'Intermediate · 3 days a week · 50 to 70 minutes (our estimate) · No set end (our estimate)')
  expect(factsLine(getProgram('pete-plan')!)).toBe(
    'Intermediate (our estimate) · 2 to 6 days a week · 40 to 65 minutes (our estimate) · No set end')
})
it('writes two levels, equal minutes and a fixed length', () => {
  const p = { ...getProgram('madcow-5x5')!, levels: ['beginner', 'intermediate'], minutes: { min: 30, max: 30 }, weeks: 8, estimated: [] }
  expect(factsLine(p as ProgramDefinition)).toBe('Beginner to intermediate · 3 days a week · About 30 minutes · 8 weeks')
})
it('calls a program that misses the filters not a match', () => {
  expect(verdictLabel('not-now')).toBe('Not a match')
})
```

and in `src/components/train/__tests__/catalogue-filters.state.test.ts`:

```ts
it('never leaves from at or above to', () => {
  const f = { ...base, minutesFrom: null, minutesTo: 45 }
  expect(pickFrom(f, 60)).toMatchObject({ minutesFrom: 60, minutesTo: null })
  expect(pickTo({ ...f, minutesFrom: 45 }, 30)).toMatchObject({ minutesFrom: null, minutesTo: 30 })
  expect(pickFrom(f, 30)).toMatchObject({ minutesFrom: 30, minutesTo: 45 })
})
it('treats the same ticks in another order as the same filters', () => {
  expect(sameFilters({ ...base, kinds: ['rower', 'strength'] }, { ...base, kinds: ['strength', 'rower'] })).toBe(true)
  expect(sameFilters({ ...base, daysPerWeek: 4 }, base)).toBe(false)
})
```

- [ ] **Step 2: Run** `npx vitest run src/components/train/__tests__/program-text.test.ts src/components/train/__tests__/catalogue-filters.state.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `factsLine`, the label, `catalogue-filters.state.ts`, `CatalogueFilterBar`, `ShortOnTime`, and the `CatalogueScreen`, `ProgramCard` and `ProgramScreen` changes. Follow the existing chip/button styling in `SettingsForm.tsx` and `DaysPicker.tsx`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint` — all green; test count above 2,036.
- [ ] **Step 5: Commit** `feat(train): catalogue filters, a folded not-a-match list, each program's facts, and short on time`

### Task 5: See it work, then release on his yes

- [ ] **Step 1:** `npm run build` — succeeds.
- [ ] **Step 2:** Run the app (`npm run dev`, port 3001) signed in as a temporary test account (create, then delete afterwards, as in earlier Train releases; never touch Steven's rows). With settings 5 days / intermediate, profile 60 minutes and hybrid goals: screenshot the catalogue on a phone-sized viewport (390 × 844) showing the filter bar and both programs on their shelves with "past your 60"; set From to 90 and screenshot empty shelves with "Nothing here fits your filters." and "Not a match (2)" opened; untick both kinds and screenshot the "Tick a kind" line; open the Madcow page and screenshot the facts line and "Short on time".
- [ ] **Step 3:** Whole-branch review (fresh reviewer), then `/simplify` over the changed files.
- [ ] **Step 4:** Show Steven the screenshots. On his yes: merge `feat/catalogue-expansion` into `main`, push (Vercel deploys), check the production deployment is READY and the catalogue loads for him.
- [ ] **Step 5:** Update `CLAUDE.md` test count and a one-line note under Train: "Catalogue filters live only in the screen; the coach (`recommend`) is the one judge of match, against the filters. Time is a range matched on overlap."
