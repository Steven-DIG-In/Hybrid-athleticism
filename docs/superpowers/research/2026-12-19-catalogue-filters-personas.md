# Catalogue filters: claims checked and personas

Checked 2026-12-19, before building step 1 of `docs/superpowers/specs/2026-12-17-catalogue-filters-design.md`.
Builds on `docs/superpowers/research/2026-12-17-catalogue-expansion.md` (programs, read from their own pages on 2026-12-17).
Engines: WebSearch and WebFetch through two research agents (Perplexity and agy were not used). Lenses: regulatory, tax
and market skipped (his own data only, no money, personal app).

## Claims

| Claim | Verdict | Sources, checked 2026-12-19 | Changes the design? |
|---|---|---|---|
| Kind, level, minutes, days (and equipment) are how people choose a program | **changed**: goal is the most used filter (5 of 8 libraries); minutes per session filters no program library (0 of 8; only single workouts at Apple, Peloton, Nike); weeks filter none; home/gym sits with equipment (4 of 8) | Boostcamp, StrengthLog, JEFIT, r/Fitness wiki, Concept2, Apple Fitness+, Peloton, Nike, each on its own site [primary] | Yes |
| Pete Plan: our fewest days (2) is the source's | **false**: the source prescribes 6 sessions a week (2 interval, 3 steady, 1 hard distance) and a rest day. "2" is our reading of the core | thepeteplan.wordpress.com/the-pete-plan [primary] | Yes (mark days ours) |
| Madcow sessions run 50-70 minutes | **unclear**: no source states minutes; his two sessions took 66 and 60 min | StrongLifts Madcow guide, StrengthLog [secondary]; this repo's `program_sessions` [primary] | Yes (time rule) |
| Pete Plan's longest core session is about 65 minutes | **unclear**: the source gives distances only (speed 4,000 m, endurance 7.5-8 km, plus rests) | thepeteplan [primary] | Yes (time rule) |
| Most sources state no level and no session length | **true** | 2026-12-17 brief (authors' pages); today's re-reads agree; Concept2 labels no plan by level [primary] | Yes |
| No source sets rules by age; some give an easier option for slow recovery | **true**, sharpened: StrongLifts has no over-40 page; its own easier versions are **Lite** ("for recovery-limited lifters", 2-3 a week) and **Mini** ("you can finish in 30min", 1-3 a week). Its Mini page says older adults "seem to need more volume" | stronglifts.com/5x5, /stronglifts-5x5/lite, /stronglifts-5x5/mini [primary] | Yes (age suggestion = Lite) |
| Madcow is intermediate and has no fixed length | **true**: "for intermediate lifters" (StrengthLog); "isn't a 12 week program", run until stuck (StrongLifts) | [secondary] x2 | No (stop marking length as ours) |
| StrongLifts 5x5 session minutes | Not stated as a total; warm-up "about 5min", a set "about 30sec" | stronglifts.com program page [primary] | No |

## Personas against the eight programs

Programs: the two live ones and the six of the first batch. Facts as in the two briefs; "ours" = our estimate.

| Program | Kind | Level | Fewest days | Minutes | Weeks |
|---|---|---|---|---|---|
| Madcow 5x5 | strength | intermediate | 3 | 50-70 ours | open |
| StrongLifts 5x5 | strength | beginner ("new or returning") | 3 (Lite 2, Mini 1) | 50-60 ours; Mini ~30 | open |
| The Pete Plan | rower | intermediate ours | 2 ours (source: 6) | 40-65 ours | open |
| Pete Plan beginner | rower | beginner | 3 | 30-65 ours | 24 |
| Concept2 2k, 4 weeks | rower | beginner-intermediate ours | 3 | 25-45 ours | 4 |
| Concept2 2k, 12 weeks | rower | intermediate ours | 3 | 40-50 ours | 12 |
| Concept2 5k | rower | intermediate ours | 3 | 35-50 ours | 12 |
| Prep Strong! | kettlebell | beginner-intermediate ours | 3 | 20-30 ours | 4 or 6 (plan B for slow recovery) |

Matches under the spec's rule today (time = the **longest** session fits):

| Persona | Filters | Matches | What goes wrong |
|---|---|---|---|
| A. Steven, hybrid | strength + rower, intermediate, 60 min, 5 days | C2 2k 4wk, C2 2k 12wk, C2 5k (+ Prep Strong! with kettlebell) | Both programs he is on fall to "Not a match" on time, on our own estimates |
| B. New lifter, gym | strength, beginner, 45 min, 3 days | **none** | StrongLifts runs to 60 (ours). Its own Mini (~30 min) would fit |
| C. Busy, home kettlebells | kettlebell, intermediate, 30 min, 3 days | Prep Strong! | Fine |
| D. New rower, home | rower, beginner, 30 min, 3 days | **none** | Both beginner plans start under 30 but grow past it |
| E. Returning lifter, 50s, slow recovery | strength, beginner, 60 min, 2 days | **none** unless StrongLifts counts its 2-day Lite | Needs the source's own easier version |
| F. Wants a faster 2k | rower, intermediate, 60 min, 4 days | C2 2k 4wk, C2 2k 12wk, C2 5k | Cannot ask for "2k": no goal filter, so the 5k plan sits beside the 2k plans |

Under the alternative rule (time = the **usual** session fits, the low end; a longer top end is shown as a reason,
"Some sessions run to 70 minutes"): A keeps Madcow and the Pete Plan, B still has none until Mini, D gets both beginner
plans, the rest are unchanged.

## What this changes

1. **Time filter**: a hard cut on the longest session rests on our own estimates (no source states minutes) and empties
   the list for two of six personas. No program library filters programs by minutes. Proposed: match on the usual
   session and show the long end as a reason. Needs Steven's call (changes the spec's "Its longest core session fits").
2. **Goal**: the most used filter elsewhere, and persona F needs it. With today's two programs it would only repeat
   Kind. Proposed: design it with the Concept2 plans (step 4), as target (2k, 5k, general) for rowing and
   strength / muscle for lifting. Needs Steven's call.
3. **Easier versions are the age and recovery answer**: StrongLifts Lite (recovery) and Mini (30 min) are the source's
   own. When StrongLifts is loaded (step 5), load them as its versions; the from-40 and "not recovering well"
   suggestion points at Lite. Prep Strong! plan B does the same for kettlebells.
4. **Equipment stage (step 2)**: offer home/gym presets (full gym, home barbell, kettlebells only, rower only) that tick
   kit, as Boostcamp does, instead of a bare list.
5. **Facts to correct in the plan**: Pete Plan days are ours; Madcow's open length is the source's.
6. **Length in weeks**: no library filters it; show it on the card only (as planned).
