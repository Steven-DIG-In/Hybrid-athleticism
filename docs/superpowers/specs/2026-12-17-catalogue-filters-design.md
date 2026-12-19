---
lifecycle: spec
updated: '2026-12-19'
---
# Catalogue expansion and filters: design

Status: build order approved by Steven 2026-12-17; equipment split into its own stage 2026-12-19. Nothing is built yet.
Research: `docs/superpowers/research/2026-12-17-catalogue-expansion.md`.

## Why
Two programs is not a catalogue. Steven wants more to choose from, and to narrow it by age, experience, time and
equipment. Programs stay published and unchanged, and stay independent of each other.

## First batch: six programs
| Program | Kind | Level | Days | Minutes | Length |
|---|---|---|---|---|---|
| Concept2 5k | Rower | Intermediate | 3-4 | 30-60 | 8 or 12 weeks |
| Concept2 2k | Rower | Intermediate | 3-4 | 25-60 | 8 or 12 weeks |
| Concept2 2k, short | Rower | Beginner | 3-4 | 20-40 | 4 weeks |
| Pete Plan beginner | Rower | Beginner to intermediate | 3-5 | 30-70 | 24 weeks |
| Prep Strong! | Kettlebell | Intermediate | 3 | 20-30 | 4 or 6 weeks |
| StrongLifts 5x5 | Strength | Beginner | 2-3 | 45-65 | Open |

Second batch, later: Simple & Sinister, StrengthLog kettlebell, the bodyweight routine (with the tempo timer).

## What the app has to learn
1. Programs with a fixed run of weeks that end. Finishing the last session finishes the program and says so.
   A session not done still rolls to the next day; weeks are places in the queue, not dates.
2. Rowing pieces by time, and a target pace taken from a named earlier session.
3. Lifting where every set must be made before the weight goes up.
4. Kettlebell as its own kind of training: own shelf, level and days. Weights are his bells, not plates.
   A program can repeat one weight, and end on a set of as many reps as possible.
5. Versions of one program chosen at the start (8 or 12 weeks; plan A or B).
6. Rest from the source, shown by the timer. Madcow gets its rest times at the same time.

## Filters
At the top of the catalogue, filled in from his settings. Changing one here does not change his settings.

| Filter | Choices | How a program matches |
|---|---|---|
| Kind | Strength, Rower, Kettlebell | Any of the ticked ones |
| Goal | Strength, Muscle, Fitness, Endurance | It shares at least one ticked goal (Steven, 2026-12-19: in step 1) |
| Experience | Beginner, Intermediate, Advanced | The program covers that level; it can cover two |
| Time per session | A range: from (any, 30, 45, 60) to (30, 45, 60, 90, any) minutes | Its time range overlaps yours (Steven, 2026-12-19, replacing "its longest core session fits") |
| Days a week | 1 to 7 | Its fewest days fit |
| Equipment | On: only what I have kit for | Step 2, the equipment stage |

- A program whose sessions can run past the top of his range still matches, and says so: "Some sessions run to 70
  minutes, past your 60." Each program page has **Short on time**: how to shorten its sessions and what to keep, from
  the source where it says, marked as ours where it does not. The Rough day button stays as it is.
- Rowing targets (2k, 5k) join the goals when the Concept2 plans arrive (step 4).
- Why the changes: `docs/superpowers/research/2026-12-19-catalogue-filters-personas.md`. No source states session
  minutes, so a cut on the longest session rested on our own estimates and left two of six personas with nothing.
- Programs that do not match are never silently hidden. They sit in a folded list, "Not a match (3)", each with its
  reason: "Sessions run to 70 minutes, and you picked 60."
- Each card shows level, days, minutes and length. A fact the source does not state is marked "our estimate".

## Age
Age never hides or ranks a program, because no source we found sets rules by age. It does one thing: from 40, the
program page opens with the source's easier option suggested, where there is one, and says why. The number 40 is ours.
He can pick the other option in one tick. Where a source has no easier option, age changes nothing.

Anyone can choose "I'm not recovering well right now" on that page, whatever their age, and get the same suggestion.
That is what the sources themselves go by.

## Not included
No scores across programs, no limits on running several, no changes to programs he is already on, no AI.

## Corrections from his first session (2026-12-17)
His words: "Need a how did it feel after each movement and at the end of the workout. With notes as well." and
"I don't have 5kgs jump available - can go I have 4 x 1.25kgs then straight to 2 x5kgs".

1. **Weights his plates can make.** Steven, 2026-12-19: equipment is a stage of its own, because it changes
   onboarding as well as which programs are offered. His plates (2026-12-19): four 1.25, two 5, two 10, four 15 and
   two 20 kg; bars of 15 and 20 kg; no 2.5 kg plates.
   - What those make: each side takes 0, 1.25 or 2.5 kg of small plates on top of any multiple of 5 kg up to 65.
     On the 20 kg bar, 27.5, 37.5 … 77.5, 87.5 cannot be loaded; on the 15 kg bar, 22.5, 32.5 … 72.5, 82.5 cannot.
     Between the two bars every 2.5 kg step can be made, up to 150 kg on the 15 kg bar and 155 kg on the 20 kg bar.
     So the question is not only the plates but which bar he will use for a lift, and whether he will swap bars.
   - Settings hold the bars and the plates he owns, and which bar each lift uses; the app offers only weights those can
     make, and the next jump is the next weight that can be made. The exact target is still stored, so small steps
     still add up.
   - Why it matters: a top set below the target counts as neither made nor missed, so a target he cannot load would
     hold that lift at the same weight. A heavier top set counts as made at the weight lifted.
   - 2026-12-17 squat: saved as 77.5, he lifted 80 (20 kg bar, which cannot make 77.5).
2. **How did it feel**, after each lift and at the end of the session, each with room for a note. Optional, quick to
   tap, editable afterwards, and shown in the session's history. It never changes the program's weights or sets.
   Needs somewhere to be saved, so a database change he has to approve.

## Order of work
0. How did it feel, with notes. Live 2026-12-17 (`5612d13`, migration 032).
1. Filters and the new facts, on the two programs there are now: kind, experience, time, days. No equipment yet.
2. Equipment, a stage of its own (Steven, 2026-12-19): kit in onboarding and settings (bars, plates, which bar per lift,
   and the kit programs need), weights his plates can make (correction 1), and the equipment filter.
3. Garmin next to sessions: match each Garmin activity to its Train session by time and show time, heart rate,
   calories and training load with it (Steven, 2026-12-17: after the filters). Logged sets stay the truth; Garmin's
   set count can differ. See `docs/superpowers/future-releases.md`.
4. Weeks with an end and timed pieces, then the four rowing plans.
5. StrongLifts.
6. Kettlebell shelf and Prep Strong!.

Each step is tested, reviewed and released on its own, after his yes.

## Approaches considered
- **Filters first, then programs in small releases (chosen):** each step is usable and easy to undo.
- **All programs, then filters:** more choice sooner, but every program's facts would be entered twice.
- **Let a filter hide programs:** shorter lists, but a program could vanish without him knowing why.
