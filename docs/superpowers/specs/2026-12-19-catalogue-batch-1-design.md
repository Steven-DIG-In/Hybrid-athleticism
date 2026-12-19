# Catalogue batch 1: plans that end, sessions by time, running — design

Status: approach A approved by Steven 2026-12-19; builder check done. This document awaits his approval.
Research: `docs/superpowers/research/2026-12-17-catalogue-expansion.md` (rower plans),
`docs/superpowers/research/2026-12-19-catalogue-expansion-domains.md` (running, bike, licences); full program tables
in the local working notes `.superpowers/sdd/2026-12-17-catalogue/research-rower.md` and
`.superpowers/sdd/2026-12-19-catalogue-expansion/research-{running,bike}.md`. Re-check every table against the live
page when its definition is written (several pages came through a summarising fetch).

## Why

Steven wants a catalogue of plans that run a set length and that he can later filter by kind of training, an upcoming
event and the kit he has (Steven, 2026-12-19). The filters wait until the catalogue is a decent size. This batch adds
what unlocks the most programs at once: plans that end, sessions set by time, and running as a new kind of training.

## Goals

- Four new programs, each run exactly as its source designs it:

| Program | Kind | Weeks | Core days + optional | Licence |
|---|---|---|---|---|
| NHS Couch to 5K | run | 9 | 3 | open (OGL v3, attribution, no NHS endorsement) |
| Concept2 2k, 4 weeks | rower | 4 | 3 + 1 | personal use only |
| Concept2 2k, 12 weeks (weeks 9-12 repeat 5-8) | rower | 12 | 3 + 1 | personal use only |
| Pete Plan beginner | rower | 24 | 3 + 2 | not checked |

- Plans can end. Finishing the last core session finishes the program: the app says so, and it joins his finished
  programs.
- Sessions can be set by time: pieces by time (4 min), intervals by time with rests, and run/walk blocks.
- Running is a kind of training with its own shelf, coach line, days, level and logging, like the rower.
- Each definition records its licence, so a public release can keep only cleared programs.

## Non-goals

- Filters, program renaming, commitment on cards (later steps).
- Pushing sessions to Garmin or ErgZone, and timers in the app (their own projects; Steven, 2026-12-19). In this batch
  the watch or the erg monitor does the timing; the app shows the session and logs the result.
- Swimming (comes from Garmin; Steven), ruck, bodyweight, kettlebell, StrongLifts (later batches).
- Bike. Steven, 2026-12-19: drop the Concept2 BikeErg plan (he has an assault bike, not a BikeErg) and look for a plan
  written for an air bike. None qualified in the research (the maker publishes none), so bike waits for that search.
- Concept2 5k plan (sessions set by stroke rate and effort words; later).

## Anti-goals

- Changing a program to suit the app: no merged weeks, no dropped optional days, no invented paces where the source
  gives a rule. Where the source is silent, our rule is written in the program's `gaps`.
- Changing how Madcow, Pete Plan v1 or Pete Plan v2 behave. Their versions keep running as they do.
- A second engine. Everything runs through the existing queue (approach A).

## Constraints

- Programs are versioned definition files; the engine in `src/lib/train/` stays pure (CLAUDE.md).
- A missed session rolls to the next picked day; weeks are places in the queue, never dates. A plan that ends simply
  takes longer if sessions are missed.
- Saves go through `train_enrol`, `train_start_session`, `train_save_result`. Any change to them is a migration (033),
  applied through the Supabase MCP after Steven's yes, with types regenerated.
- Steven trains every day on live data: no destructive tests; checks run with a temporary account, deleted after.
- He uses an iPad: check layouts at 820 × 1180 and 1180 × 820.

## Approaches

- **A. Extend the queue engine (chosen by Steven, 2026-12-19).** A program stays a fixed sequence of sessions. Add: a
  last session after which the plan is finished; slots set by time; optional sessions that belong to a week; pace
  memory by workout shape; running and bike as kinds using the rower logic generalised to cardio. Existing programs are
  untouched.
- **B. A second engine for fixed-week plans** with week tables as their own model. Rejected: two sets of rules for
  missed days, moves, logging and the calendar, which every later feature (Garmin, device push, filters) would have to
  handle twice.

## How it works (decided)

### Weeks and the end
- A definition may set `weeks`: the number of weeks, and `coreDaysPerWeek` places per week. The queue holds every core
  session of every week in order (Concept2 12-week writes weeks 9-12 out in full). The session's week is its place in
  the queue divided by core days per week.
- A plan with `weeks` does not wrap. When the last core session is finished, the enrolment's status becomes
  `finished` with `ended_at` set, in the same save (`train_save_result` learns this; migration 033). The finished
  screen says "That was the last session of <program>. Program finished." and the program moves to finished.
- A correction of the final session stays possible after the program has finished (his final test or race must be
  fixable). Only the newest finished session can be corrected, as today. **Our call:** such a correction changes the
  numbers but never undoes the finish; "not finished" is not offered when correcting the session that finished the
  program.
- Programs without `weeks` (Madcow, Pete Plan v1/v2) behave exactly as now.

### Optional sessions by week
- Concept2 and Pete Plan beginner have optional days that change with the week (Concept2 day 4; Pete beginner days 4
  and 5). An optional session names the week it belongs to. Doing it never moves the queue.
- **Which week is current for optional sessions (our call):** the week of the most recently finished core session; before
  the first core session, week 1. So once day 3 is done, that week's day 4 is offered until the next week's day 1 is
  done. Offered as today: "or do instead", and on picked days beyond the core days.
- **The last week (our call):** a finished program offers nothing more, so the final week's optional sessions are
  offered while that week is still running, before its last core session.
- Pete Plan beginner's week-1 easier start (halve the first pass: 2500 m, 3 × 500 m) is the source's easier option:
  offered on its first sessions as the program's own text, not as a separate version.

### Sessions by time
- New slot kinds alongside the existing ones:
  - **pieces by time**: one or more work pieces of a set duration with rests between (4 × 4 min / 2 min rest;
    30 min steady). Work pieces may carry a target pace (rower, bike) or none (run).
  - **run/walk blocks**: an ordered list of blocks, each run or walk with a duration (NHS Couch to 5K), with the 5-min
    walk warm-up and cool-down shown as part of the session, as the source prescribes.
- The session screen lists the blocks in order with their times and the total. No in-app timer in this batch.
- Logging a timed session: finished or not, total time, distance (optional for runs; average pace for rower and bike
  intervals as the average of the work pieces, as Concept2 defines it), heart rate and effort as today.
- **Not finished (our call, matching today's rule for intervals):** a session of the new kinds marked not finished stays
  next in the queue and keeps its target; that is how a run is repeated. An unfinished final test or race does not end
  the program. Single continuous pieces in the new plans follow the same rule (unlike Pete Plan v2's steady rows, whose
  version stays as it is).
- **Repeat a week (Couch to 5K, as the source allows):** the program page offers "Repeat this week": the queue goes back
  to the first session of the current week. Only for programs whose source says so (a definition flag). It changes no
  target and goes through the same revision-checked write as other enrolment changes.

### Pace from the same workout
- Concept2: aim at your average from the last time you did that workout; same workout again, go faster; more reps of
  the same piece, hold the pace. Pete beginner: match your most recent comparable session or go 1-2 s per 500 m faster.
- So pace memory is keyed by **workout shape**: the piece (distance or duration) and the rest, not the number of reps
  and not the session's key. 6 × 4 min / 2 min and 5 × 4 min / 2 min share a target. Existing programs keep their
  per-session keys (their versions are not edited).
- **Single continuous pieces (our call, for Pete beginner's "most recent comparable session"):** every single steady
  piece, by distance or time, shares one memory, so 5000 m, 5500 m and 30 min are comparable. Intervals key by piece and
  rest.
- **Optional sessions and pace (our call):** in the new plans, optional sessions read and write the same shape memory
  as core ones, because both sources pace from your log ("the last time you did that workout"; "your most recent
  comparable session"). They still never move the queue.
- **Tests and races** (Concept2 2000 m test, BikeErg 1000 m time trial, the plans' final race) are sessions of their own
  kind: they record a time and set the baseline pace. First time at a shape with no memory: the pace of the latest test
  or race for that program (our rule; the sources give none for the first interval session — written in `gaps`).
  Concept2 week 1 opens with the test (the 4-week plan's "easy 2000 m, record time" is its baseline row, our reading of
  "record time"), so these plans need no starting rows. Pete Plan beginner starts like the Pete Plan: from rows he
  enters.
- Pace units: rower per 500 m as today; running shows no pace target in this batch (Couch to 5K sets none).

### Running as a kind of training
- `domainSchema` gains `run` (bike follows later the same way). Each gets: a shelf with a coach line, its own picked days, a level in Train
  settings (default intermediate, as for the others), short labels (calendar, week strip), load scoring, the
  cardio logger, and history. One active program per kind, as now; programs of different kinds never coordinate.
- Kit: Couch to 5K needs none beyond a watch or timer.

### Licence on every definition
- Each definition records `licence`: `open`, `personal`, `reserved`, `unclear` or `unchecked`, with a short note and
  the attribution text where one is required (NHS: OGL v3 attribution and "not endorsed by the NHS"). Shown on the
  program's rules page with the source link. Madcow and Pete Plan v1/v2 are `unchecked` until checked.

## Left to the builder

- Field names, the exact shape of week-scoped optional sessions and of the workout-shape key, as long as the rules above
  hold and existing definitions parse unchanged.
- How the session and logging screens lay out blocks, within the existing Train look and the iPad sizes.
- Load scoring for runs, matching how rower sessions score today.
- Splitting the work into releases (suggested: engine + Concept2 rower plans; then run + Couch to 5K; then Pete Plan
  beginner), each tested, reviewed and released on Steven's yes.

## Steven's answers to the builder check (2026-12-19)

- BikeErg plan: swapped out; bike waits for an air-bike plan (see Non-goals).

## Calls made in the design (check these)

1. Optional sessions belong to the week of the most recently finished core session; the final week's optional sessions
   are offered before its last core session.
2. A new-kind session marked not finished stays next; an unfinished final test or race does not end the program.
3. "Repeat this week" for Couch to 5K, as the NHS allows.
4. All single steady pieces share one pace memory (Pete beginner's "comparable session"); intervals key by piece + rest.
5. Optional sessions read and write pace memory in the new plans; they never move the queue.
6. Correcting the session that finished a program changes its numbers but never reopens the program.
7. The Concept2 4-week plan's "easy 2000 m, record time" sets its baseline pace.
