---
lifecycle: closed
closed_as: shipped
evidence: 7a94859
updated: '2026-12-21'
---
# Done means done — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A rowed or run session he stopped early counts as done and moves the plan on, keeping its target; the "all reps?" question becomes two clear answers.

**Architecture:** The two pure runners (`runner-rower.ts` for the Pete Plan, `runner-cardio.ts` for the newer plans) change their "not finished" branch; the reads that tick sessions (`completedFrom`) treat only a stopped test as not done. The row form swaps its whole-width switch for two buttons, and the session page adds a "Tap Correct" line.

**Tech Stack:** Next.js 16, React 19, TypeScript, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-21-done-means-done-design.md`

## Global Constraints

- Nothing in `src/lib/train` may import Supabase, Next or `src/lib/ai`.
- Stopped early, not a test: plan moves on (`cursor += 1` for core sessions), target unchanged (no pace stored, `paces`/`shapes` untouched), shown as done.
- Stopped test or race: as today: stays next, no `lastTest`, shown not finished. An unfinished final race does not end the program.
- Lifting, optional-session queue behaviour (never moves the plan) and pace rules for finished sessions are unchanged.
- Copy is exact (below). UK English, no long dashes. Touch targets 44 px (`min-h-11`); iPad sizes.
- Gates: `npm test`; `npx tsc --noEmit` shows only the 8 known error files; eslint clean on changed files.

## Review Focus

1. A 2,000 m test stopped early stays next, is not ticked on the calendar or week strip, and records no test time (Task 1 test `a stopped test stays next`).
2. Stopped early on the plan's last core session (not a race) finishes the program, like any last session (Task 1 test `stopped early on the last session finishes the program`).
3. Correcting a stopped-early session to "all reps" moves the plan on once, not twice, and stores the pace (Task 1 test `correcting stopped early to all reps moves on once`).
4. Tapping the already-selected "Yes" answer leaves it Yes (the bug of 21 Dec) (Task 2 test `tapping the chosen answer keeps it`).
5. A Pete Plan session stopped early on its first time (no stored pace) moves on and stores nothing (Task 1 test).

---

### Task 1: The rule — stopped early is done

**Files:**
- Modify: `src/lib/train/runner-rower.ts` (the `!result.finished` branch, ~line 164)
- Modify: `src/lib/train/runner-cardio.ts` (the `!result.finished` branch, ~line 178)
- Modify: `src/lib/actions/train-session-reads.helpers.ts` (`completedFrom`, `loadFinished`)
- Test: `src/lib/train/__tests__/runner-rower.test.ts`, `src/lib/train/__tests__/runner-cardio.test.ts`, `src/lib/actions/__tests__/train-sessions.helpers.test.ts` (or a new `train-session-reads.helpers.test.ts`), plus whichever correction test covers `correctSession` re-advancing from `state_before`

**Interfaces:**
- Produces: `export function completedFrom(outcome: unknown, prescription: unknown): boolean` in `train-session-reads.helpers.ts`: true unless `outcome.finished === false` **and** the prescription has an item of `kind: 'test'`. `loadFinished` selects `prescription` and passes it.
- Reason copy the session page shows (Task 2 relies on nothing else):
  - Stopped early, with a target: `Done. You stopped early, so your target stays at ${formatPace(target)}.`
  - Stopped early, no target (runs, run/walk): `Done. You stopped early.`
  - Optional session stopped early: the line above followed by ` It does not move your program.` in the same string (as finished optional sessions do today).
  - Stopped test: unchanged, `Not finished, so this session is still next.`

- [ ] **Step 1: Rewrite the four existing "not finished" tests to the new rule, and add the new ones (RED)**

```ts
// runner-rower.test.ts
it('stopped early: moves on, paces unchanged, date updated', () => {
  const st = withPaces({ 'w1-speed': 118.2 })
  const out = advance(pete(), st, rx(st), done(130, false), '2026-12-17')
  expect(out.state.cursor).toBe(1)
  expect(out.state.paces).toEqual({ 'w1-speed': 118.2 })
  expect(out.state.lastSessionOn).toBe('2026-12-17')
  expect(out.reasons).toEqual(['Done. You stopped early, so your target stays at 1:58.2.'])
})
it('stopped early on a first time moves on and stores nothing', () => {
  const st = fresh()
  const out = advance(pete(), st, rx(st), done(null, false), '2026-12-17')
  expect(out.state.paces).toEqual({})
  expect(out.state.cursor).toBe(1)
  expect(out.reasons).toEqual(['Done. You stopped early, so your target stays at 1:59.0.'])
})
// runner-cardio.test.ts
it('stopped early moves on and keeps the target', () => {
  const st = run(fresh(), 'w1-a', rowed(110)).state
  const out = run(st, 'w1-a', notDone)
  expect(out.state.cursor).toBe(st.cursor + 1)
  expect(out.state.shapes).toEqual(st.shapes)
  expect(out.reasons).toEqual(['Done. You stopped early, so your target stays at 1:50.0.'])
})
it('a stopped run/walk moves on', () => {
  const out = rrun(rfresh(), 'w1-a', notDone)
  expect(out.state.cursor).toBe(1)
  expect(out.reasons).toEqual(['Done. You stopped early.'])
})
it('a stopped test stays next', () => { /* the fixture's 2,000 m test, finished: false: cursor unchanged, no lastTest, reasons ['Not finished, so this session is still next.'] */ })
it('stopped early on the last session finishes the program', () => { /* advance a weeks-plan to its last core non-test session, stop early: state.finished === true, reasons end with "That was the last session of <name>. Program finished." */ })
it('a stopped optional session says it does not move the program', () => { /* optional, finished: false: cursor unchanged, reasons [`Done. You stopped early, so your target stays at …. It does not move your program.`] (or without the target clause) */ })
// reads helpers
it('completedFrom: a stopped session is done, a stopped test is not', () => {
  const intervals = { items: [{ kind: 'intervals' }] }, test = { items: [{ kind: 'test' }] }
  expect(completedFrom({ kind: 'intervals', finished: false }, intervals)).toBe(true)
  expect(completedFrom({ kind: 'cardio', finished: false }, test)).toBe(false)
  expect(completedFrom({ kind: 'cardio', finished: true }, test)).toBe(true)
  expect(completedFrom(null, intervals)).toBe(true)
})
// correction
it('correcting stopped early to all reps moves on once', () => { /* save stopped early, then correct with finished: true: cursor is state_before.cursor + 1, the pace is stored */ })
```

- [ ] **Step 2: Run them and see the new ones fail**

Run: `npx vitest run src/lib/train/__tests__/runner-rower.test.ts src/lib/train/__tests__/runner-cardio.test.ts src/lib/actions/__tests__`
Expected: the rewritten and new tests FAIL (cursor 0; old reason text; `completedFrom` takes one argument).

- [ ] **Step 3: Implement**

`runner-rower.ts`: in the not-finished branch, `next.cursor += 1` and return the stopped-early reason with the target; paces and `slowed` untouched. `runner-cardio.ts`: a not-finished `test` returns as today; any other not-finished result builds the stopped-early reason, then falls through to the existing optional / `cursor += 1` / last-session logic without touching `shapes` or `lastTest`. `completedFrom` and `loadFinished` as in Interfaces. Update dashboard and week-strip tests whose fixtures relied on "not finished = not done" so they use a stopped **test** for the not-finished case.

- [ ] **Step 4: Run the suite**

Run: `npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/train src/lib/actions src/components/train/__tests__
git commit -m "feat(train): a session stopped early is done: the plan moves on and the target stays"
```

### Task 2: The question and the page

**Files:**
- Modify: `src/components/train/row-log.state.ts` (`finishedLabel`, `notFinished`, `rowLogLines`)
- Modify: `src/components/train/RowForm.tsx` (the `role="switch"` button, ~line 110)
- Modify: `src/components/train/FinishedSession.tsx` (under `<SessionResult>`)
- Test: `src/components/train/__tests__/row-log.state.test.ts`

**Interfaces:**
- Consumes: Task 1's reasons (shown as they are).
- Produces, in `row-log.state.ts`:
  - `finishedQuestion(rx: Prescription): string`: intervals `Did you row all ${n} reps?` (`n` = the item's reps); timed rower pieces `Did you finish every piece?`; run/walk `Did you finish the whole session?`; a single piece `Did you finish the whole piece?` (run: `Did you finish the whole run?`); a test `Did you finish the ${label}?` (e.g. `the 2,000 m test`: use the test's label as `finishedLabel` does today).
  - `finishedYes(rx: Prescription): string`: intervals `Yes, all ${n}`; timed `Yes, every piece`; run/walk `Yes, the whole session`; single piece `Yes, the whole piece` (run: `Yes, the whole run`); test `Yes`.
  - `FINISHED_NO = 'No, I stopped early'`.
  - `correctHint(rx: Prescription, row: RowInput): string | null`: null when `row.finished`; `Rowed them all? Tap Correct to change it.` for row intervals or timed row pieces; otherwise `Finished it? Tap Correct to change it.`
  - `rowLogLines`: the stopped line reads `Stopped early` for every kind (was "Did not finish every rep" / `notFinished(rx)`); finished lines unchanged.

- [ ] **Step 1: Write the failing tests**

```ts
it('asks about the reps by number', () => {
  expect(finishedQuestion(petesEightBy500)).toBe('Did you row all 8 reps?')
  expect(finishedYes(petesEightBy500)).toBe('Yes, all 8')
})
it('asks about a test by its label', () => expect(finishedQuestion(twoKTest)).toBe('Did you finish the 2,000 m test?'))
it('says stopped early in the log', () => expect(rowLogLines(petesEightBy500, stopped)).toContain('Stopped early'))
it('offers Correct only when stopped', () => {
  expect(correctHint(petesEightBy500, stopped)).toBe('Rowed them all? Tap Correct to change it.')
  expect(correctHint(twoKTest, stoppedTest)).toBe('Finished it? Tap Correct to change it.')
  expect(correctHint(petesEightBy500, allDone)).toBeNull()
})
it('tapping the chosen answer keeps it', () => { /* render RowForm (or test its state helper): Yes is chosen by default; clicking Yes leaves finished true; clicking "No, I stopped early" sets false; clicking Yes again sets true */ })
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run src/components/train/__tests__/row-log.state.test.ts`
Expected: FAIL (functions not exported).

- [ ] **Step 3: Implement**

RowForm: replace the switch with a fieldset: legend `finishedQuestion(rx)`, then two buttons in a two-column grid: `finishedYes(rx)` and `FINISHED_NO`. Each has `aria-pressed`, sets `finished` to its own value (never toggles), and is styled like the level buttons in `SettingsForm` (chosen = white fill, black text; other = bordered). Hidden as today when `finishedLocked`. FinishedSession: under `<SessionResult>`, when `correctable && cardio`, show `correctHint(rx, cardio)` as a small line if not null.

- [ ] **Step 4: Run the suite, tsc and eslint**

Run: `npm test && npx tsc --noEmit; npx eslint src/components/train/RowForm.tsx src/components/train/FinishedSession.tsx src/components/train/row-log.state.ts`
Expected: tests pass; tsc only the 8 known files; eslint clean.

- [ ] **Step 5: Commit**

```bash
git add src/components/train
git commit -m "feat(train): ask 'did you row all 8 reps?' with two clear answers, and say how to correct a stopped session"
```

### Task 3: Release (controller)

- [ ] Final whole-branch review and /simplify, one fix wave and a re-review.
- [ ] iPad walk on a temporary account (portrait and landscape): start the Pete Plan v2, open the 8 x 500 m, see the question and the two answers; save "No, I stopped early"; check the page says "Done. You stopped early, so your target stays at …" and "Rowed them all? Tap Correct to change it."; the dashboard ticks it and the next session is the following one; Correct to "Yes, all 8" moves on once. Delete the account and check 0 rows.
- [ ] Gates, merge to main, push, deploy success; CLAUDE.md line on the rule and the test count; spec status shipped.
