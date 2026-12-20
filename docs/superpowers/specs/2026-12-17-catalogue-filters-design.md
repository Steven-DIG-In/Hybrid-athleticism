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

## Filters (revised by Steven, 2026-12-19)

Programs are off the shelf, so the filters stay few and the choices come from the catalogue, never free ranges.

- **Three filters, in priority order: Goal → Kind → Experience.** Each offers only what the catalogue has, given the
  picks above it: pick Fitness and Kind shows only kinds with a fitness program, then Experience only the levels those
  programs cover. Equipment joins in step 2.
- Filled in from his profile and settings; changing one here does not change them.
- **Days and time are not filters.** A program's days and minutes are fixed by its design ("run at least 45 minutes,
  three times a week"), so each card shows the commitment for him to plan around: days a week, minutes a session
  including warm-up, activation and cool-down, hours a week, and length in weeks.
- Programs that do not match are never silently hidden. They sit in a folded list, "Not a match (3)", each with its
  reason.
- A fact the source does not state is marked "our estimate".

## Followed as designed (Steven, 2026-12-19)

- Programs run as their source designs them: every session the source prescribes, in its order. Nothing we make
  optional that the source does not. The Pete Plan's own page prescribes six sessions a week; version 1 made four of
  them optional, so it gets a version 2 that runs all six.
- **Warm-up, activation and cool-down** count in every session's time and are shown as a reminder on the program and
  session pages. From the source where it states them, ours otherwise. Routines (what to do) come later.
- **Short on time** on each program page opens with "These programs work best followed as written", then the tips,
  each marked as the source's, ours, or the app's. The Rough day button stays.

## Names (Steven, 2026-12-19)

Programs get plain descriptive names; no trademarks or authors' names in titles. The program's rules page keeps one
quiet line, "Adapted from a public write-up", with the link. A lawyer checks this before any public release. Internal
keys (`madcow-5x5`, `pete-plan`) stay, so history and enrolments are untouched.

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

## Order of work (reordered by Steven, 2026-12-19: the catalogue grows before the filters)

Update 2026-12-19, later: 1a is live (Pete Plan v2, his enrolment moved, rowing days Mon-Sat). Steven: "Hit the
category expansion"; program names and the 1b card work wait until the catalogue is a decent size (the app is not
public yet). So step 3 runs next, starting with research on running, swimming, bike, ruck and no-equipment
calisthenics (working notes in `.superpowers/sdd/2026-12-19-catalogue-expansion/`).

0. How did it feel, with notes. Live 2026-12-17 (`5612d13`, migration 032).
1. a. The Pete Plan as designed: version 2, six sessions a week in the page's order, and his enrolment moved
      straight to it (plan `docs/superpowers/plans/2026-12-19-pete-plan-v2.md`).
   b. Program facts, commitment on each card, warm-up and short-on-time guidance, plain names. No filters
      (Tasks 1 and the card and page parts of 4 in `docs/superpowers/plans/2026-12-19-catalogue-filters.md`).
      Shipped 2026-12-20 without plain names, which wait with the filters (Steven, 2026-12-20).
2. Garmin next to sessions: match each Garmin activity to its Train session by time and show time, heart rate,
   calories and training load with it. Logged sets stay the truth. See `docs/superpowers/future-releases.md`.
3. Expand the catalogue across the domains Steven named: strength (barbell), rower, kettlebell and bodyweight,
   running, bike, swim, ruck, and full-body calisthenics or gymnastics with no equipment. The last two groups need
   research first. The engine additions they need (weeks with an end, timed pieces, every set made, new kinds of
   training) come with the programs that need them.
4. Equipment, a stage of its own: kit in onboarding and settings (bars, plates, which bar per lift, the kit programs
   need), weights his plates can make (correction 1).
5. Filters Goal → Kind → Experience (+ equipment), designed against the real catalogue, with the personas run again.

Each step is tested, reviewed and released on its own, after his yes.

## Approaches considered
- **Filters first, then programs in small releases (chosen):** each step is usable and easy to undo.
- **All programs, then filters:** more choice sooner, but every program's facts would be entered twice.
- **Let a filter hide programs:** shorter lists, but a program could vanish without him knowing why.
