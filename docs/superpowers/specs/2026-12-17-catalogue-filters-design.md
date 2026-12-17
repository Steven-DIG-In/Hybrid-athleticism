# Catalogue expansion and filters: design

Status: proposed 2026-12-17, waiting for Steven. Nothing is built.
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

## Order of work
1. Filters and the new facts, on the two programs there are now.
2. Weeks with an end and timed pieces, then the four rowing plans.
3. StrongLifts.
4. Kettlebell shelf and Prep Strong!.

Each step is tested, reviewed and released on its own, after his yes.

## Approaches considered
- **Filters first, then programs in small releases (chosen):** each step is usable and easy to undo.
- **All programs, then filters:** more choice sooner, but every program's facts would be entered twice.
- **Let a filter hide programs:** shorter lists, but a program could vanish without him knowing why.
