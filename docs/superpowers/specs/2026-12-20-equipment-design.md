---
lifecycle: closed
closed_as: shipped
evidence: bfa5c21
updated: '2026-12-21'
---
# Equipment: what he has, and weights he can actually load (design, 2026-12-20)

**Status: shipped 2026-12-20** (plan `docs/superpowers/plans/2026-12-20-equipment.md`). After the final review, a settings save sends equipment only once it is saved or the Equipment section was touched, so a plain save never turns plate loading on.

Steven, 2026-12-19: "equipment loading should be a session on its own. It impacts the onboarding and filter for
offering programs." 2026-12-20: scope B (an Equipment section in Train settings), all Madcow lifts on the 20 kg bar.
No research needed (Step 0: nothing external).

## Why

The app shows every lifting weight rounded to one global step (2.5 kg) on an assumed 20 kg bar. His plates cannot
make every 2.5 kg step: with four 1.25s, each side carries at most 2.5 kg of small plates, so a total that needs
3.75 kg a side (77.5 kg on the 20 kg bar) cannot be built. On 17 Dec the app asked for 77.5; he squatted 80.
He also has a 15 kg bar. And the kit list that drives the catalogue's recommendations (`profiles.equipment_list`,
written once by onboarding) has no screen in Train.

## Goals

- **One Equipment section in Train settings**: the kit he has (the onboarding list, editable here), his bars, his
  plates, and the bar for each lift.
- **Every prescribed barbell weight is one he can build**: the nearest total his plates make on that lift's bar,
  with the plates a side shown.
- The kit list stays the single source the catalogue recommendations, onboarding and the AI coaches read.

## Non-goals

- Programs keep their own numbers: stored weights stay exact; only what is shown (and pre-filled to log) is rounded.
  No new program versions.
- No kettlebell or dumbbell sizes (they come with kettlebell programs). No collars, no microplate purchases advice.
- No catalogue filters yet (step 5); this only gives them their data.
- No change to onboarding's screens: it keeps writing the same kit keys.

## Anti-goals

- A weight shown that he cannot load with what he entered.
- A plate list that silently assumes plates he does not have.
- Breaking a session that was prescribed before this change (old stored prescriptions carry `loading: {step, min}`).

## Approaches

| | Trade-off | Decision |
|---|---|---|
| **Work out loadable totals from the plates** (each bar + two of every plate combination a side) | Exact; handles gaps (3.75 a side) and two bars | **Chosen** (the only way that fixes the 77.5 case) |
| A bigger or per-bar step | Simple, but cannot say "77.5 works on one bar and not the other" | Rejected |
| Scope A: barbell only, kit list left in onboarding | Less UI | Rejected by Steven: **B**, one Equipment section |

## Design

### Data

- `train_settings.equipment jsonb` (migration 035), nullable:
  `{ bars: number[] (kg), plates: { kg: number; count: number }[] (count = how many plates in total), liftBars: Record<liftKey, number> }`.
- `null` means "not set": loading behaves exactly as today (global `weight_step_kg`, 20 kg bar). Nothing changes for
  anyone until they save equipment. `weight_step_kg` stays (the fallback).
- A plate is usable in pairs: `floor(count / 2)` a side. An odd one out is ignored (and the screen says so).
- The kit list stays in `profiles.equipment_list` (same keys as onboarding's `EQUIPMENT_OPTIONS`); the Equipment
  section edits it there.

### Loading

- `Loading` becomes per lift: the sorted list of totals the plates make on that lift's bar (bar + 2 × every
  subset-sum of the per-side plates). His inventory on the 20 kg bar: every total from 20 to 155 kg that does not
  need 3.75 kg of small plates a side.
- Rounding: nearest loadable total, **ties to the heavier** (Steven, 2026-12-20: 77.5 on the 20 kg bar shows as 80, what he lifted); never below the bar; above the heaviest total → the heaviest,
  with a note `Your plates stop at 155 kg.` (the number is his max).
- "One loadable jump above" (the heavy-day rule in `runner-lifting.ts`) becomes "the next loadable total above".
- The 5-rep-best estimate at enrolment floors to a loadable total.
- Old prescriptions: a stored `loading` of the old shape `{ step, min }` keeps working with the old rounding (a session
  opened before the change finishes as it was prescribed). New prescriptions store the new shape.
- Pure functions in `src/lib/train/loading.ts`; the engine stays free of Supabase and Next.

### Plates a side

- Shown under each set's weight in the lifting session and on the program page's next weights, e.g.
  `20 + 10 + 1.25 a side`; the bar alone → `Empty bar`.
- When several combinations make the same total, the one with the fewest plates (largest first).

### The Equipment section (Train settings, iPad)

```
EQUIPMENT
What you have   [x] Barbell + Rack  [x] Kettlebells  [x] Pull-up Bar  [x] Rower ...   (onboarding's list)
BARBELL
Bars            [ ] 10 kg  [x] 15 kg  [x] 20 kg
Plates          1.25 kg  [- 4 +]   2.5 kg [- 0 +]   5 kg [- 2 +]   10 kg [- 2 +]
                15 kg    [- 4 +]   20 kg  [- 2 +]   25 kg [- 0 +]
Bar for each lift   Back Squat [20 kg ▾]  Bench Press [20 kg ▾]  Barbell Row [20 kg ▾] ...
                The heaviest you can load: 155 kg on the 20 kg bar.
                                                              [Save]
```

- Bars offered: 10, 15, 20 kg; plates offered: 1.25, 2.5, 5, 10, 15, 20, 25 kg (counts 0–20).
- Lifts listed: every lift of every lifting program in the catalogue (today Madcow's five); default bar 20 kg if
  he has it, else his heaviest bar.
- Saving equipment changes no program, queue or stored weight; it changes what is shown from the next screen on.
  An open session keeps the loading it was prescribed with.
- Steven's own values (his list: 4×1.25, 2×5, 2×10, 4×15, 2×20; bars 15 and 20; every lift on 20) are entered at
  release, through the same save path.

## Constraints

- As in `CLAUDE.md`: migration via MCP (next is 035), Vitest with mocked clients, no destructive tests on his rows,
  revision-checked writes for Train settings as the existing settings save does.
- iPad sizes; existing Train style; touch targets 44 px.

## Settled after the builder check (Claude's calls unless marked, 2026-12-20)

- **Tie direction** (Steven): the heavier. This applies only with saved equipment; the old step rounding keeps ties
  going down.
- **A lift is the exercise key across programs** (`squat`, `bench`, …): one bar per exercise; the screen lists the
  union of lift keys of the catalogue's lifting programs.
- **What a prescription stores:** a compact snapshot per lift (the bar and the per-side plate counts), from which the
  totals are worked out on read; a session keeps the snapshot it was prescribed with. The old `{ step, min }` shape
  stays readable. Everything that rounds (`prescribe`, the program page's next weights, corrections, drop offers)
  looks up the lift's own loading.
- **Small program steps stay as today:** bench and press rise 1.25 kg a week on paper and show a new weight when the
  next loadable total is reached; the heavy-day rule becomes "the next loadable total above".
- **The old Step control is hidden** once equipment is saved (`weight_step_kg` stays as the fallback for anyone without
  equipment).
- **Saving:** at least one bar; plates may be empty (bar only); counts 0–20; removing a bar moves its lifts to the
  heaviest bar left. `train_settings` saves first (revision-checked, as today), then the kit list on `profiles`; if
  the second fails the screen says the kit list was not saved.

## Left to the builder

- Column and type names, the exact control widgets within the sketch, where the plates line sits in the set row.
