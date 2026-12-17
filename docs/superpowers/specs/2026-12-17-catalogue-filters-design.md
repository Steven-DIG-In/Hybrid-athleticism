# Catalogue expansion and filters: design

Status: build order approved by Steven 2026-12-17. Nothing is built yet.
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
| Experience | Beginner, Intermediate, Advanced | The program covers that level; it can cover two |
| Time per session | 30, 45, 60 minutes, any | Its longest core session fits |
| Days a week | 2 to 7 | Its fewest days fit |
| Equipment | On: only what I have kit for | All required kit is there; optional kit never counts |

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

1. **Weights his plates can make.** Steven, 2026-12-17: solve this in the equipment stage, with the filters. The app assumes every 2.5 kg step can be loaded. He has four 1.25 kg plates, two
   5 kg plates and no 2.5 kg plates, so each side can add 1.25 or 2.5 kg, then nothing until 5. On a 20 kg bar, if his
   bigger plates go up in fives, 27.5, 37.5, 47.5 and so on to 77.5 cannot be loaded. He has a 15 kg and a 20 kg bar.
   Still to ask: his plates above 5 kg, and which bar he uses for which lift.
   - Settings hold the bars and the plates he owns; the app offers only weights those can make, and the next jump is the
     next weight that can be made. The exact target is still stored, so small steps still add up.
   - Why it matters: a top set below the target counts as neither made nor missed, so a target he cannot load would
     hold that lift at the same weight.
2. **How did it feel**, after each lift and at the end of the session, each with room for a note. Optional, quick to
   tap, editable afterwards, and shown in the session's history. It never changes the program's weights or sets.
   Needs somewhere to be saved, so a database change he has to approve.

## Order of work
0. How did it feel, with notes. Live 2026-12-17 (`5612d13`, migration 032).
1. Filters and the new facts, on the two programs there are now. Equipment includes his bars and plates (correction 1).
2. Garmin next to sessions: match each Garmin activity to its Train session by time and show time, heart rate,
   calories and training load with it (Steven, 2026-12-17: after the filters). Logged sets stay the truth; Garmin's
   set count can differ. See `docs/superpowers/future-releases.md`.
3. Weeks with an end and timed pieces, then the four rowing plans.
4. StrongLifts.
5. Kettlebell shelf and Prep Strong!.

Each step is tested, reviewed and released on its own, after his yes.

## Approaches considered
- **Filters first, then programs in small releases (chosen):** each step is usable and easy to undo.
- **All programs, then filters:** more choice sooner, but every program's facts would be entered twice.
- **Let a filter hide programs:** shorter lists, but a program could vanish without him knowing why.
