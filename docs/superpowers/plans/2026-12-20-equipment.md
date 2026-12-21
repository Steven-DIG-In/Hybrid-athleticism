---
lifecycle: closed
closed_as: shipped
evidence: bfa5c21
updated: '2026-12-21'
---
# Equipment — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Equipment section in Train settings (kit list, bars, plates, bar per lift), and every prescribed barbell weight shown as the nearest total his plates make on that lift's bar, ties to the heavier, with the plates a side.

**Architecture:** `src/lib/train/loading.ts` grows a second kind of `Loading` (plates) beside today's step loading; every rounding call passes the lift key. `train_settings.equipment` (migration 035) holds the inventory; `loadingFrom(settings)` returns plate loading when it is set. The Equipment section lives in the Train settings form and also writes `profiles.equipment_list`.

**Tech Stack:** Next.js 16, React 19, TypeScript, Supabase (migration 035 via MCP), Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-20-equipment-design.md`

## Global Constraints

- Stored weights stay exact; only shown and pre-filled weights are rounded. No program definition or version changes.
- Without saved equipment (`train_settings.equipment` null) every weight, test and screen behaves exactly as today (step loading, ties down, 20 kg bar).
- A stored prescription with the old `loading: { step, min }` still rounds the old way; a session keeps the loading it was prescribed with.
- Plate loading: nearest loadable total, **ties to the heavier**; never below the bar; above the heaviest total → the heaviest.
- A plate is used in pairs: `floor(count / 2)` a side; an odd one is ignored.
- Copy (exact): `20 + 10 + 1.25 a side`, `Empty bar`, `Your plates stop at 155 kg.` (number = his max), `The heaviest you can load: 155 kg on the 20 kg bar.`, `One plate is spare: plates go on in pairs.` (shown when any count is odd), `Your kit list was not saved. Try again.`
- `src/lib/train` stays pure (no Supabase, Next, AI imports).
- Tests mock Supabase; nothing touches his rows. iPad sizes; Train style; 44 px targets.

## Review Focus

1. A session opened before the release (old `{step, min}` loading) is finished after it → saved and advanced with the old rounding, no crash (Task 2 test `advance — an old prescription`).
2. His inventory on the 20 kg bar: 77.5 → 80, 72.5 → 72.5, 156 → 155, 18 → 20 (Task 1 tests).
3. The heavy-day "one jump above" with plates where the next total is 5 kg up (Task 2 test).
4. Removing a bar that a lift uses → that lift moves to the heaviest bar left (Task 3 test).
5. Saving settings without touching equipment keeps the saved equipment (Task 3 test).

---

### Task 1: Loading from plates (pure)

**Files:** Modify `src/lib/train/loading.ts`; Test `src/lib/train/__tests__/loading.test.ts` (extend).

**Interfaces (produced):**
- `type StepLoading = { step: number; min: number }` (today's shape, unchanged).
- `type PlateLoading = { kind: 'plates'; plates: { kg: number; perSide: number }[]; bars: Record<string, number>; defaultBar: number }` (`bars` by lift key; a lift not listed uses `defaultBar`).
- `type Loading = StepLoading | PlateLoading`; `isPlates(l: Loading): l is PlateLoading`.
- `loadableTotals(loading: PlateLoading, lift: string): number[]` — ascending, unique: bar + 2 × every subset-sum of the per-side plates.
- `roundToLoadable(weight: number, loading: Loading, lift?: string): number` — step loading: unchanged (ties down, never under `min`); plate loading: nearest total, ties to the heavier, never under the bar, capped at the heaviest.
- `nextLoadable(weight: number, loading: Loading, lift?: string): number` — the smallest loadable total strictly above `weight` (step: `roundToLoadable(weight) + step`); at the top, the heaviest.
- `maxLoadable(loading: PlateLoading, lift: string): number`.
- `platesText(total: number, loading: Loading, lift?: string): string | null` — step loading → `null`; plates: the per-side plates (fewest plates, largest first) as `20 + 10 + 1.25 a side`; the bar alone → `Empty bar`; a total that cannot be made → `null`.
- `inputStep(loading: Loading): number` — step loading: `step`; plates: 2 × the smallest plate with `perSide ≥ 1`, else 2.5.

- [ ] **Step 1: Failing tests** with his inventory `plates: [{kg:1.25,perSide:2},{kg:5,perSide:1},{kg:10,perSide:1},{kg:15,perSide:2},{kg:20,perSide:1}]`, `bars: {}`, `defaultBar: 20`: `roundToLoadable(77.5)` → 80; `72.5` → 72.5; `156` → 155; `18` → 20; `76` → 75; on a 15 kg bar (`bars: { press: 15 }`, lift `press`) `77.5` → 77.5; `maxLoadable` 155; `loadableTotals` (20 kg bar) contains 22.5, 25, 30 and 72.5 and not 26.25, 27.5 or 77.5; `nextLoadable(80)` → 82.5; `platesText(77.5, …, 'press')` → `'20 + 10 + 1.25 a side'`; `platesText(20)` → `'Empty bar'`; `platesText(80)` → `'20 + 10 a side'`; step loading cases unchanged (existing tests stay green; `platesText` → null; `nextLoadable(80, {step:2.5,min:20})` → 82.5); `inputStep` 2.5 for his plates.
- [ ] **Step 2: Run** `npx vitest run src/lib/train/__tests__/loading.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Subset sums: the per-side multiset is small (≤ 7 kinds × ≤ 10 each); build the set of sums iteratively (rounded to 0.01 kg to avoid float noise).
- [ ] **Step 4: Run** the test — PASS; `npx tsc --noEmit` shows only the 8 known files (some callers may now error on `loading.step` — fix those minimally by narrowing with `isPlates`, or leave them to Task 2 only if tsc stays clean).
- [ ] **Step 5: Commit** `feat(train): loading worked out from plates and bars`

### Task 2: The engine and every rounding call use the lift's loading

**Files:** Modify `src/lib/train/runner-lifting.ts`, `src/lib/train/format.ts` (Prescription.loading type), `src/components/train/train-home.state.ts`, `src/components/train/start-form.state.ts`, `src/components/train/LiftingCorrection.tsx`, `src/lib/actions/train-sessions.actions.ts` (drop offers), `src/lib/actions/train-programs.helpers.ts` (`bestFiveRep` floors to a loadable total: the largest total ≤ the estimate, never under the bar). Tests: `src/lib/train/__tests__/runner-lifting*.test.ts` or the existing lifting runner tests, `train-home.state` tests, `train-programs.helpers.test.ts`.

**Interfaces:** Consumes Task 1. `setWeight` rounds with the slot's lift key; the heavy-day floor is `nextLoadable(round(current × fraction))`; `whyLift`'s rise compares `roundToLoadable(next)` and `roundToLoadable(current)` for that lift; `advance`'s `shownNext` uses the lift. Everything else keeps its signature.

- [ ] **Step 1: Failing tests:** `advance — an old prescription` (a stored rx with `loading: { step: 2.5, min: 20 }` advances exactly as before); Madcow heavy day with his plates where `current` rounds to 80 and next would round to 80 → the try is 82.5; the program page's next weight for squat at an exact 77.5 shows `80 kg`; `bestFiveRep` estimate 78.9 with his plates on the 20 kg bar → 75 (77.5 is not loadable there).
- [ ] **Step 2: Run** them — FAIL.
- [ ] **Step 3: Implement**; `LiftingCorrection` uses `inputStep(rx.loading)`.
- [ ] **Step 4: Run** `npm test` — all green (every existing lifting test passes unchanged with step loading); tsc clean.
- [ ] **Step 5: Commit** `feat(train): every barbell weight rounds on its own lift's bar`

### Task 3: Saved equipment

**Files:** Create `supabase/migrations/035_train_equipment.sql` (`ALTER TABLE train_settings ADD COLUMN equipment jsonb;` with a comment); Modify `src/lib/types/database.types.ts` (hand-add the column), `src/lib/actions/train-programs.helpers.ts`, `src/lib/actions/train-db.helpers.ts`, `src/lib/actions/train-programs.actions.ts`; Create `src/lib/train/kit.ts` (move onboarding's `EQUIPMENT_OPTIONS` here, `{ id, label, desc }[]`, and import it in `src/app/onboarding/page.tsx`); Tests `src/lib/actions/__tests__/train-programs.helpers.test.ts`, `train-programs.actions.test.ts`.

**Interfaces (produced):**
- `type Equipment = { bars: number[]; plates: { kg: number; count: number }[]; liftBars: Record<string, number> }`; `BAR_OPTIONS = [10, 15, 20]`; `PLATE_OPTIONS = [1.25, 2.5, 5, 10, 15, 20, 25]`.
- `TrainSettings` gains `equipment: Equipment | null`.
- `settingsFromRow` reads `equipment` (a malformed value → `null`, logged).
- `validateEquipment(e: Equipment): string | null` — at least one bar (`Pick at least one bar.`); bars from `BAR_OPTIONS`; plate sizes from `PLATE_OPTIONS`, counts whole 0–20 (`Plate counts are 0 to 20.`).
- `normaliseEquipment(e: Equipment, liftKeys: string[]): Equipment` — every lift key gets a bar: kept if still ticked, else (and when missing) 20 kg if ticked, else the heaviest bar.
- `liftKeysOfCatalogue(): string[]` — the union of lift keys of the catalogue's lifting programs, in first-seen order.
- `loadingFrom(settings)` → `PlateLoading` from `equipment` (perSide = floor(count/2), defaultBar = 20 if ticked else heaviest) when set, else today's step loading.
- `saveTrainSettings(input: TrainSettings & { kit?: string[] })` — validates; upserts `train_settings` including `equipment` (unchanged when `input.equipment` is `undefined`; `null` only when explicitly cleared); then, when `kit` is given, updates `profiles.equipment_list` (only ids from `EQUIPMENT_OPTIONS`); if that second write fails → `{ success: false, error: 'Your kit list was not saved. Try again.' }` after the first has succeeded.

- [ ] **Step 1: Failing tests:** validation messages; `normaliseEquipment` moves a lift off an unticked bar (Review Focus 4); `loadingFrom` with his equipment gives `perSide` 2/1/1/2/1 and defaultBar 20; saving without `equipment` keeps the stored one (Review Focus 5); the kit write's failure gives the exact message; onboarding still renders its list (import moved, no change).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** (do not apply the migration; the controller does).
- [ ] **Step 4: Run** `npm test`, tsc — green.
- [ ] **Step 5: Commit** `feat(train): saved equipment — bars, plates, bar per lift, kit list`

### Task 4: The Equipment section and the plates on screen

**Files:** Modify `src/components/train/SettingsForm.tsx` (+ its state file `settings-form.state.ts`), `src/components/train/SetRow.tsx`, `src/components/train/LiftingLogger.tsx`, `src/components/train/train-home.state.ts` (+ the enrolment screen line that shows next weights), `src/lib/actions/train-sessions.actions.ts` / helpers only if the settings read needs the kit list; Tests: `settings-form.state` tests.

**Interfaces:** Consumes Tasks 1–3. Settings load must also return the current kit list (`profiles.equipment_list`) for the form.

- The Equipment section, as in the spec's sketch: heading `Equipment`; `What you have` (checkboxes from `EQUIPMENT_OPTIONS`); `Barbell`: `Bars` (10/15/20 kg toggles), `Plates` (a − n + stepper per size, 44 px), `Bar for each lift` (a select per lift from `liftKeysOfCatalogue()` with the lift's name from its definition, options = ticked bars); the line `The heaviest you can load: <max> kg on the <bar> kg bar.` (for the 20 kg bar if ticked, else the heaviest); `One plate is spare: plates go on in pairs.` when any count is odd. One Save for the whole form.
- When no equipment is saved yet, the section starts from: bars 20 ticked, all plate counts 0, every lift on 20; the old Step control shows until equipment is saved, and is hidden after.
- The lifting logger: under each set's weight, the `platesText` for that weight on that lift (nothing for step loading or `null`).
- The program page's next weights: a second line with `platesText` under each lift's next weight; `Your plates stop at <max> kg.` under a lift whose next weight is capped.

- [ ] **Step 1: Failing tests** for the form state: building `Equipment` from the form, odd-count note, heaviest line, Step control hidden once equipment is saved.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, tsc, eslint on changed files — green.
- [ ] **Step 5: Commit** `feat(train): the Equipment section, and the plates a side on every barbell weight`

### Task 5 (controller): release

- [ ] Apply 035 via MCP; check the column.
- [ ] `/simplify` and a whole-branch review against the Review Focus; one fix wave.
- [ ] iPad walk on a temporary account (portrait and landscape): save the Equipment section with his inventory; start Madcow; set rows show plates; program page next weights show plates; settings reload keeps everything; the kit list change shows in the catalogue reasons.
- [ ] Merge, push, deployment READY.
- [ ] Enter his equipment by SQL replicating `saveTrainSettings` (his list: 4×1.25, 2×5, 2×10, 4×15, 2×20; bars 15 and 20; every lift on 20), without touching his kit list; check his next squat shows a loadable weight.
- [ ] Docs: CLAUDE.md (equipment, migration 035, test count); spec status line.
