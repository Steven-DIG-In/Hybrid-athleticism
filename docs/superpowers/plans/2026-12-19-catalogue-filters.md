# Catalogue filters (step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filters at the top of the Train catalogue (kind, experience, time per session, days a week), filled in from his settings, with non-matching programs in a folded "Not a match (n)" list that gives each one's reason, and cards that show level, days, minutes and length, with "our estimate" where the source is silent.

**Architecture:** Program definitions gain the facts the filters need (`levels`, `minutes`, `weeks`, `estimated`). The existing coach (`recommend` in `src/lib/train/coaches.ts`) stays the one place that decides match or not; its hard checks now follow the filter values instead of the saved settings, and gain kind and time. `getCatalogue` returns the raw material once; the client works out shelves and the folded list with a pure function every time a filter changes. No database change, no write: filters live in the screen's state only.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, zod, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-17-catalogue-filters-design.md` (sections "Filters", "Age", "Order of work" step 1).

## Global Constraints

- Programs stay published and unchanged: no change to sessions, sets, weights, steps or progression. Adding facts to version 1 definitions is allowed because they change no numbers (CLAUDE.md: "Change a live program's numbers = a new version").
- `src/lib/train/` stays pure: no imports from `src/lib/ai/`, Supabase or Next.
- "Changing one here does not change his settings": filters never call a server action and are not saved.
- "Programs that do not match are never silently hidden. They sit in a folded list, 'Not a match (3)', each with its reason."
- Reason wording pattern from the spec: "Sessions run to 70 minutes, and you picked 60."
- "Each card shows level, days, minutes and length. A fact the source does not state is marked 'our estimate'."
- Equipment is NOT a filter in this step (step 2 of the spec's order). The existing kit check against `profiles.equipment_list` stays as it is today.
- Age: neither Madcow nor the Pete Plan has an easier option in its source, and the spec says "Where a source has no easier option, age changes nothing." Nothing is built for age in this step; it arrives with the first program that has an easier option (StrongLifts, step 5).
- UI copy is plain British English, short sentences, no jargon (Steven's preference throughout Train).
- Days choices are 1 to 7, not the spec's 2 to 7: settings allow 1 (`validateSettings`), and a filter must never show a looser value than the settings it was filled from.
- Suite baseline: 2,036 passing + 1 todo. `npm test`, `npm run build`, `npm run lint` all green before release.

## Review Focus

1. **A program he is on that no longer matches** (Steven today: 60-minute profile, Madcow to 70, Pete Plan to 65). It must appear in the folded list with its reason and still carry "You are on this". Test in Task 3.
2. **No kind ticked.** Every program goes to the folded list with a kind reason; the screen says "Tick a kind of training to see programs." instead of empty shelves. Tests in Task 2 and Task 3.
3. **Profile minutes missing, odd or long** (null, 20, 50, 90). Defaults: null → Any, 20 → 30, 50 → 45, 90 → Any. Test in Task 2.
4. **A ticked kind whose shelf ends up empty.** The shelf still shows its coach and says "Nothing here fits your filters." so the kind does not look broken. Test in Task 3.
5. **Program page after the filters changed.** The program page always judges against his settings (the defaults), not the catalogue's last filter state. Test in Task 3.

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

Values (decided here; do not look them up again):

| Program | levels | minutes | weeks | estimated |
|---|---|---|---|---|
| Madcow 5x5 | `['intermediate']` | `{ min: 50, max: 70 }` | `null` | `['minutes', 'weeks']` |
| Pete Plan | `['intermediate']` | `{ min: 40, max: 65 }` | `null` | `['levels', 'minutes']` |
| kettlebell fixture | `['intermediate']` | `{ min: 30, max: 40 }` | `null` | `[]` |

Madcow minutes come from his two sessions (66 and 60 minutes, 2026-12-17 and 2026-12-19) plus a margin. Pete Plan minutes use the research brief's 2:05-2:30 per 500 m plus warm-up. Pete Plan level is ours (its own `gaps` already says so); its days and open length are the source's.

- [ ] **Step 1: Write the failing tests** in `catalogue.test.ts`:

```ts
it('carries the facts the filters use, and which are ours', () => {
  const pick = (k: string) => {
    const p = getProgram(k)!
    return { levels: p.levels, minutes: p.minutes, weeks: p.weeks, estimated: p.estimated }
  }
  expect(pick('madcow-5x5')).toEqual({ levels: ['intermediate'], minutes: { min: 50, max: 70 }, weeks: null, estimated: ['minutes', 'weeks'] })
  expect(pick('pete-plan')).toEqual({ levels: ['intermediate'], minutes: { min: 40, max: 65 }, weeks: null, estimated: ['levels', 'minutes'] })
})
it('rejects no level, minutes the wrong way round, and a fact it does not know', () => {
  rejects({ ...clone(), levels: [] })
  rejects({ ...clone(), minutes: { min: 70, max: 50 } })
  rejects({ ...clone(), weeks: 0 })
  rejects({ ...clone(), estimated: ['colour'] })
})
```

- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/catalogue.test.ts` — expect FAIL (properties undefined).
- [ ] **Step 3: Change the schema and the three definitions** as in the table. Remove `level` and `typicalMinutes` entirely; fix every compile error the removal raises in `src/lib/train/coaches.ts` minimally (`p.levels.includes(level)`, `p.minutes.max`) — Task 2 rewrites those checks properly.
- [ ] **Step 4: Run** `npx vitest run src/lib/train` and `npx tsc --noEmit` — catalogue tests PASS; coach tests may fail only where Task 2 will change wording.
- [ ] **Step 5: Commit** `feat(train): programs state levels, minutes, length and which facts are ours`

### Task 2: The coach judges against the filters

**Files:**
- Modify: `src/lib/train/coaches.ts`
- Test: `src/lib/train/__tests__/coaches.test.ts`, `src/lib/train/__tests__/third-program.test.ts`

**Interfaces:**
- Consumes: Task 1's `levels`, `minutes`, `estimated`.
- Produces (all in `coaches.ts`):
  - `export type CatalogueFilters = { kinds: Domain[]; levels: Record<Domain, Level>; daysPerWeek: number; sessionMinutes: number | null }` — `null` minutes means "any".
  - `export type Athlete = CatalogueFilters & { goals: Goal[]; kit: string[]; history: { programKey: string; status: 'finished' | 'stopped' }[] }` (adds `kinds`; `sessionMinutes` becomes nullable).
  - `export const MINUTE_CHOICES = [30, 45, 60] as const`, `export const DAY_CHOICES = [1, 2, 3, 4, 5, 6, 7] as const`.
  - `export function defaultFilters(settings: { daysPerWeek: number; levels: Record<Domain, Level> }, profileMinutes: number | null): CatalogueFilters` — kinds = all of `domainSchema.options`; minutes: null or above 60 → `null`; otherwise the largest choice not above it, and 30 when below 30.
  - `recommend(domain, athlete, catalogue)` keeps its signature and verdicts. A program passes when kind is ticked, its `levels` include the filter level for its domain, the kit check passes (unchanged), `coreDaysPerWeek <= daysPerWeek`, and `sessionMinutes === null || minutes.max <= sessionMinutes`. Failed checks come first in `reasons`, as today.

Exact reason strings (pinned by tests):
- Kind miss: `"A rower program, and you did not tick Rower."` (uses `DOMAIN_ACTIVITY`-style lowercase domain + capitalised label; put the two label maps the coach needs in `coaches.ts`, not imported from components).
- Level ok: `"Built for intermediates."`; two levels: `"Built for beginners and intermediates."`; miss: `"Built for intermediates, and you picked beginner."`
- Days ok: `"Needs 3 days a week; you have 5."` (unchanged); miss: `"Needs 3 days a week, and you picked 2."`
- Minutes ok: `"Fits your 60-minute sessions."`; miss: `"Sessions run to 70 minutes, and you picked 60."`; any: no minutes reason, and the +1 score applies.
- Kit: unchanged.

- [ ] **Step 1: Write the failing tests** in `coaches.test.ts` (update `steven` to `{ ...defaultFilters(...), goals, kit, history }` form):

```ts
it('fills the filters from his settings and profile minutes', () => {
  const s = { daysPerWeek: 5, levels: { strength: 'intermediate', rower: 'intermediate' } as const }
  expect(defaultFilters(s, 60)).toEqual({ kinds: ['strength', 'rower'], levels: s.levels, daysPerWeek: 5, sessionMinutes: 60 })
  expect([null, 20, 45, 50, 60, 90].map((m) => defaultFilters(s, m).sessionMinutes)).toEqual([null, 30, 45, 45, 60, null])
})
it('puts Madcow under not a match at 60 minutes, with the reason first', () => {
  const [rec] = recommend('strength', { ...steven, sessionMinutes: 60 }, CATALOGUE)
  expect(rec.verdict).toBe('not-now')
  expect(rec.reasons[0]).toBe('Sessions run to 70 minutes, and you picked 60.')
})
it('recommends Madcow when time is any, with no minutes reason', () => {
  const [rec] = recommend('strength', { ...steven, sessionMinutes: null }, CATALOGUE)
  expect(rec).toEqual({ programKey: 'madcow-5x5', verdict: 'recommended', reasons: [
    'Built for intermediates.', 'You have the kit: barbell and rack.', 'Needs 3 days a week; you have 5.', 'Fits your goals: strength.',
  ] })
})
it('misses every program of a kind that is not ticked', () => {
  const recs = recommend('rower', { ...steven, kinds: ['strength'], sessionMinutes: null }, CATALOGUE)
  expect(recs.map((r) => [r.verdict, r.reasons[0]])).toEqual([['not-now', 'A rower program, and you did not tick Rower.']])
})
it('matches a program built for two levels on either', () => {
  const two = { ...madcow, key: 'two', name: 'two', levels: ['beginner', 'intermediate'] as Level[] }
  const asBeginner = { ...steven, sessionMinutes: null, levels: { ...steven.levels, strength: 'beginner' as const } }
  const rec = recommend('strength', asBeginner, [two])[0]
  expect(rec.verdict).toBe('recommended')
  expect(rec.reasons[0]).toBe('Built for beginners and intermediates.')
})
it('says which days and level were picked when they miss', () => {
  const picky = { ...steven, sessionMinutes: null, daysPerWeek: 2, levels: { ...steven.levels, strength: 'beginner' as const } }
  expect(recommend('strength', picky, CATALOGUE)[0].reasons.slice(0, 2)).toEqual([
    'Built for intermediates, and you picked beginner.', 'Needs 3 days a week, and you picked 2.',
  ])
})
```

Update the existing Madcow and Pete Plan "exact reasons" tests to the new outcomes rather than deleting them, and `third-program.test.ts`'s athlete to include `kinds` and its expected reasons.

- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/coaches.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** in `coaches.ts` per the Interfaces block. Level wording for two or more uses the existing `joinList` over `LEVEL_PLURAL`.
- [ ] **Step 4: Run** `npx vitest run src/lib/train` — PASS.
- [ ] **Step 5: Commit** `feat(train): the coach judges programs against the filters, including kind and time`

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
    `export type CatalogueData = { settingsSaved: boolean; defaults: CatalogueFilters; athlete: Pick<Athlete, 'goals' | 'kit' | 'history'>; programs: { def: ProgramDefinition; active: { enrolmentId: string } | null }[] }` — type exported from `train-programs.helpers.ts` (a `'use server'` file cannot export types). `defaults = defaultFilters(settings, profile.session_duration_minutes ?? null)`. `programs` is every `CATALOGUE` entry with the same newest-live-enrolment rule as today.
  - In `catalogue.state.ts`:
    `export type CatalogueItem = { def: ProgramDefinition; rec: Recommendation; active: { enrolmentId: string } | null }`
    `export type CatalogueView = { shelves: { domain: Domain; coach: { name: string; intro: string }; items: CatalogueItem[] }[]; misses: CatalogueItem[] }`
    `export function catalogueView(data: CatalogueData, filters: CatalogueFilters): CatalogueView` — runs `recommend` per domain with `{ ...data.athlete, ...filters }`; shelves only for ticked kinds, in `domainSchema.options` order, holding `recommended` and `fits`; `misses` holds every `not-now` item from all domains, sorted by program name.
    `export function findItem(view: CatalogueView, key: string): CatalogueItem | null`
- `ProgramScreen` uses `findItem(catalogueView(data, data.defaults), def.key)` (Review Focus 5).

- [ ] **Step 1: Write the failing tests** in `catalogue.state.test.ts`, building `CatalogueData` by hand from `CATALOGUE` with Steven's kit and Madcow active as `en-1`:
  - `at his settings (60 min) both programs are misses, Madcow still active` → `shelves.map(s => [s.domain, s.items.length])` equals `[['strength', 0], ['rower', 0]]`; `misses.map(i => [i.def.key, i.active?.enrolmentId ?? null])` equals `[['madcow-5x5', 'en-1'], ['pete-plan', null]]` (sorted by name: "Madcow 5x5" < "The Pete Plan").
  - `with any time both are on their shelves and misses is empty`.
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
- Create: `src/components/train/CatalogueFilterBar.tsx`
- Modify: `src/components/train/CatalogueScreen.tsx`, `src/components/train/ProgramCard.tsx`, `src/components/train/program-text.ts`
- Test: `src/components/train/__tests__/program-text.test.ts`

**Interfaces:**
- Consumes: Task 2's `MINUTE_CHOICES`, `DAY_CHOICES`, `CatalogueFilters`; Task 3's `catalogueView`, `CatalogueData`.
- Produces in `program-text.ts`:
  - `export function factsLine(def: ProgramDefinition): string` — joins with `" · "`: levels (`LEVEL_LABELS`, two joined with " to ": "Beginner to intermediate"), `daysLabel(def)`, minutes (`"50 to 70 minutes"`, or `"About 60 minutes"` when min equals max), weeks (`"8 weeks"` / `"1 week"`, or `"No set end"` when null). Each fact listed in `def.estimated` gets `" (our estimate)"` appended.
  - `VERDICT_LABELS['not-now']` becomes `'Not a match'`.
  - Remove `minutesLabel` if nothing else uses it.
- `CatalogueFilterBar({ value, defaults, onChange }: { value: CatalogueFilters; defaults: CatalogueFilters; onChange: (f: CatalogueFilters) => void })` — four labelled rows of toggle chips, each at least 44 px tall: Kind (multi-select, `DOMAIN_LABELS`), Experience (one row of three chips per ticked kind, labelled with the kind), Time ("30", "45", "60 min", "Any"), Days ("1" to "7", label "Days a week"). A "Back to my settings" text button appears only when `value` differs from `defaults` and resets to them. No server calls.
- `CatalogueScreen`: keeps the settings-first branch unchanged; holds `useState<CatalogueFilters>` seeded from `data.defaults`; renders the bar, then each shelf (coach header as today; when a shelf has no items, the line "Nothing here fits your filters."), then, only when misses exist, a `<details>` whose summary reads `Not a match (${misses.length})`, closed by default, listing each as a `ProgramCard`. With no kind ticked: the line "Tick a kind of training to see programs." in place of shelves.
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

- [ ] **Step 2: Run** `npx vitest run src/components/train/__tests__/program-text.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `factsLine`, the label, `CatalogueFilterBar`, `CatalogueScreen` and `ProgramCard` changes. Follow the existing chip/button styling in `SettingsForm.tsx` and `DaysPicker.tsx`.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint` — all green; test count above 2,036.
- [ ] **Step 5: Commit** `feat(train): catalogue filters, a folded not-a-match list, and each program's facts`

### Task 5: See it work, then release on his yes

- [ ] **Step 1:** `npm run build` — succeeds.
- [ ] **Step 2:** Run the app (`npm run dev`, port 3001) signed in as a temporary test account (create, then delete afterwards, as in earlier Train releases; never touch Steven's rows). With settings 5 days / intermediate and profile 60 minutes: screenshot the catalogue on a phone-sized viewport (390 × 844) showing the filter bar, empty shelves with "Nothing here fits your filters." and "Not a match (2)"; open the fold; set Time to Any and screenshot both programs back on their shelves; untick both kinds and screenshot the "Tick a kind" line; open the Madcow page and check the facts line.
- [ ] **Step 3:** Whole-branch review (fresh reviewer), then `/simplify` over the changed files.
- [ ] **Step 4:** Show Steven the screenshots. On his yes: merge `feat/catalogue-expansion` into `main`, push (Vercel deploys), check the production deployment is READY and the catalogue loads for him.
- [ ] **Step 5:** Update `CLAUDE.md` test count and a one-line note under Train: "Catalogue filters live only in the screen; the coach (`recommend`) is the one judge of match, against the filters."
