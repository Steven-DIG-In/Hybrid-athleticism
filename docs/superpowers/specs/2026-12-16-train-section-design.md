# Train: a catalogue of programs, run by rules — Design

**Status:** Approved by Steven 2026-12-16. Nothing is built yet.
**Research:** `docs/superpowers/research/2026-12-16-program-catalogue.md`
**Needs Steven's say-so separately:** applying the migration to the live database, merging to `main` (deploys to prod), committing.

## Intent

Steven wants to train from established programs, across domains, without an AI inventing them. He picks
a program a coach recommends; code fills in his numbers, gives him the next session, records what he did
and works out what comes next from the program's own rules.

Today one AI call writes a whole week for every modality. It produced Wendler on four lifts in one week
and ignored a hypertrophy choice. Prompt fixes treat symptoms. This design removes AI from
prescription altogether.

**Success for this version:** Steven opens Train, sees which programs suit him and why, starts one
strength and one rower program, and for three weeks every session he is shown matches the published
rules given what he logged. Adding a third program needs a new definition file and no new screens.

## Goals

- One standard program format that runs both a lifting and a rowing program.
- Recommendations with reasons, including why a program does *not* suit.
- Next session always computed, always explainable, never AI-written.
- Missed days never break a program or create a debt.
- The existing app keeps working untouched beside it.

## Non-goals (this version)

AI chat or AI-written text; Garmin import; streaks; automatic rough-day detection; an in-app program
builder; kettlebell, swim, bike or run programs; progress reports; movement video; migrating or
deleting the old planner.

## Anti-goals

- "Improving" a published program. Where the app must fill a gap the source leaves, the gap is listed
  in the definition and shown to the athlete as ours.
- Two permanent planners. The old one is retired once Steven trusts this one.
- Rules hidden in screens or prompts. All of them live in the definition or the engine.

## Decisions

| # | Decision | Whose |
| --- | --- | --- |
| 1 | New section in the existing app; shares login, history and exercise names | Steven |
| 2 | Catalogue first; Garmin and the rest follow | Steven |
| 3 | Programs are off the shelf, run by formulas; variables are kept separate from programs | Steven |
| 4 | Each domain is developed independently, with its own coach and shelf | Steven |
| 5 | First domains: strength (straight-line) and rower. Level: intermediate | Steven |
| 6 | Every program is always available; coaches only recommend | Steven |
| 7 | Rough-day button. Shortened session is the default, with "I feel fine, give me the full one" | Steven |
| 8 | First entries: Madcow 5×5 (linear) and the Pete Plan | Claude, proposed |
| 9 | A program is a queue of sessions, not a calendar | Claude, proposed |
| 10 | Definitions are versioned files in the repo, not database rows | Claude, proposed |

**On 9:** Steven's example was "missed 50% of the week: move to week 2, keep the same weights". A queue
gets the same protection more simply. A missed session stays next in line, and a weight rises only after
the set that earns it, so missing days can never raise a weight. A cycle just takes longer.

## Approaches considered

- **A. New section with its own engine, inside the app (picked by Steven).** Clean start, shared history,
  no interruption. Cost: two planners side by side until the old one is retired.
- **B. Keep the AI planner with stricter rules.** Quickest, but keeps the part that fails.
- **C. A new app.** Cleanest code, but login, logging and history are rebuilt before anything is gained.

## How it fits together

```
You: goal, level, days, minutes, kit, history
        ↓
Coach (per domain): fits? why? → Steven picks → Enrolment (program + version + state)
                                                   ↓
Week planner: which program's session is next? → Runner: prescribe(state) → Session
                                                   ↑                           ↓
                                        advance(state, result) ←── what was logged
```

| Unit | Location | Job | Touches DB |
| --- | --- | --- | --- |
| Format | `src/lib/train/format.ts` | Zod schema and types for a program definition | No |
| Catalogue | `src/lib/train/catalogue/*.ts` | One file per program; validated by test | No |
| Runner | `src/lib/train/runner.ts` | `start`, `prescribe`, `advance`, `resumeAfterGap` | No |
| Coaches | `src/lib/train/coaches.ts` | `recommend(domain, athlete, catalogue)` | No |
| Week planner | `src/lib/train/planner.ts` | `suggestNext(enrolments, recentSessions, daysPerWeek)` | No |
| Actions | `src/lib/actions/train.actions.ts` | Auth, load, call the pure units, save | Yes |
| Screens | `src/app/train/**`, `src/components/train/**` | Show and log | Via actions |

The pure units are the product. They are deterministic: the same state and log always give the same session.

## The program format

A definition contains:

- **Card:** key, version, name, domain, author, source URL, level, goals served, days a week (core and
  with optional sessions), typical minutes, kit needed, one-paragraph description in our own words.
- **Inputs:** what it needs to start (for example a 5-rep best per lift, or a recent rowed distance and time).
- **Cycle:** an ordered list of sessions. Each has a key, a name, `core` or `optional`, `hard` or `easy`,
  and its slots.
- **Rules:** progression, what a miss does, and what time off does.
- **Gaps:** rules the source does not give, with what we do instead.

A slot is one of a small closed set. New kinds are added only when a program needs one.

| Slot | Describes | Used by |
| --- | --- | --- |
| `ramp` | Sets of given reps at fractions of a lift's top weight, optionally above it (+1 step) | Madcow |
| `intervals` | Reps of given distances and rests, paced from this session's last average | Pete Plan |
| `distance` | One continuous piece with a range, effort note and pace limit | Pete Plan |

**State** belongs to the enrolment, not the definition: top weight and miss count per lift; last average
pace per interval session; position in the cycle; date of last session.

**Units and rounding.** Weights are kept exactly and shown rounded to the nearest weight the bar can hold,
ties going down. That rule reproduces the source's tables. The athlete's smallest jump is a setting (default
2.5 kg total), so a published step of 1.25 kg shows as a rise every second success. Completing the weight
shown counts as completing the exact one. The runner takes the rounding step as a parameter and is otherwise
unit-free, so tests can use pounds; the app uses kilograms. Paces are seconds per 500 m, to 0.1.

## The first two programs

### Madcow 5×5, linear version

Intermediate. Three core sessions, barbell only. Sources: the Stronglifts Madcow guide (read 2026-12-16),
which documents the original program, and StrengthLog. The creator's own page is gone, so these are
secondary sources.

| Session | Squat | Second | Third |
| --- | --- | --- | --- |
| **A** medium | 5 ramp sets of 5, to the top weight | Bench, same pattern | Row, same pattern |
| **B** light | A's first three sets, third set twice | Overhead press, 4 ramp sets of 5 | Deadlift, 4 ramp sets of 5 |
| **C** heavy | A's first four sets, then 3 reps one step above A's top, then 8 reps at A's third weight | Bench, same | Row, same |

- **Ramp:** each set is 12.5% of the top weight below the next (50, 62.5, 75, 87.5, 100%). Four-set ramps start at 62.5%.
- **Overhead press** is the published alternative to incline bench.
- **Step:** 2.5 kg for squat and deadlift; 1.25 kg for bench, row and press.
- **Success:** top set of 5 completed in A (or B for press and deadlift) → one step up next time.
- **Miss:** repeat the same weight until it is completed.
- **A different weight on the bar:** 5 or more reps at a heavier weight counts, and the next step is taken from
  that weight. A lighter top set is neither a success nor a miss: the target stays.
- **Names in history:** Back Squat, Bench Press, Overhead Press, Deadlift, Barbell Row. Starting weights also
  read "Overhead Press (Barbell)" and "Bent-Over Barbell Row". Warm-up, FSL and BBB entries are ignored.
- **Start:** 5-rep best minus three steps, so the old best returns in week 4.
- **Gaps we fill:**
  - Missing C's triple changes nothing; only A's top set moves squat, bench and row.
  - If A's top set was missed, C's triple uses that same weight, not one step above it.
  - C's triple is always at least one loadable jump above the weight shown in A, so that small steps
    do not round away.
  - After three misses in a row on one lift, offer to lower that lift by 20%. The source gives 20% for
    having started too heavy; using it after three misses is ours.

Assistance exercises are optional in the source and are left out of this version.

### The Pete Plan

Continuous three-week cycle. Source: the author's own page (read 2026-12-16). He also publishes a separate
beginner plan; the "intermediate" tag on this one is ours.

| Week | Speed (core, hard) | Endurance intervals (core, hard) | Optional |
| --- | --- | --- | --- |
| 1 | 8 × 500 m, 3:30 rest | 5 × 1,500 m, 5:00 rest | Hard distance 5 km+; steady 8–15 km |
| 2 | 250/500/750/1k/750/500/250 m, 1:30 rest per 250 m just rowed | 4 × 2,000 m, 5:00 rest | Same |
| 3 | 4 × 1,000 m, 5:00 rest | 3k / 2.5k / 2k, 5:00 rest | Same |

- **First time at a session:** hold a pace you know you can do, from the nearest distance you have
  rowed; last rep as fast as you can. To start, Steven enters one to three rowed distances with times, at
  least one of them 5 km or longer. The app uses the pace of the shortest one that is at least as long as
  the session's total work, or the longest one entered if none is. The target can be edited before starting.
- **After that:** all but the last rep at last time's average; last rep as fast as you can. The new
  average becomes the next target, whether faster or slower.
- **Steady:** 22–25 strokes a minute, at least 10 seconds per 500 m slower than the endurance intervals.
- **Time off:** 1 second per 500 m slower for each full week away.
- **Hard distance:** faster than steady, with no set target.
- **Optional sessions** are offered under "or do instead" at any time and never move the queue. They do count
  as training days, as a session for time off, and (hard distance) as a hard day.
- The author builds each week from one speed session, one endurance session, and as much distance as you
  have time for. That is why only two are core.
- These sessions can run over an hour with warm-up. The card says so.

## Coaches

One coach per domain, strength and rower. Rules, not AI. Each scores its whole shelf and returns every
program as **recommended** (at most three), **also fits**, or **not a fit right now**, with reasons.

- **Hard checks:** kit, level, minimum days. Failing one means "not a fit", never hidden. Steven can still start it.
- **Then ranked by:** goal match, days match, session length, and whether he finished or dropped it before.
- **Reasons** are sentences built from the checks: "Barbell only, which you have", "Built for intermediates",
  "Sessions can run past your 60 minutes".

With one program on each shelf the ranking has little to do in this version. It is tested against made-up
programs so that it is ready when the shelves fill.

Train has its own settings: days a week, level per domain, smallest weight jump. They are asked once on first
use and editable from `/train`. Days is pre-filled from the profile; level defaults to intermediate for both.
(The old profile says "advanced" for rowing; Steven said intermediate.) They are kept apart from the profile
because changing it would alter the old planner. Kit and session minutes are read from the profile.

## Running more than one program

`suggestNext` returns one suggested session for today, plus the other program's next session as a switch.
Steven can always pick the other one.

Revised 2026-12-16 during the build: the first version let three lifting days run together and put hard
rowing after the heavy day every week. The Madcow guide asks for a rest day between sessions.

1. **Rest first.** Suggest rest when the days-a-week number is reached in the last seven days, or after six
   training days in a row.
2. **Published frequency.** A program is not suggested beyond its own core sessions a week: three for Madcow,
   two for the Pete Plan. Extra days get an optional easy row, or rest.
3. **Never two hard rower sessions on consecutive days.**
4. **Good placing.** Avoid a lifting day straight after a lifting day, and hard rowing the day before or after
   Madcow C. If nothing is well placed and the week still has a rest day to spend, suggest rest. At four
   training days a week or fewer, rest between them all.
5. **Share.** Among well-placed sessions, suggest the program furthest behind its share of the last seven days.
6. If no rest day is left, suggest the one furthest behind and say what was bent.

Five days a week with both programs settles into: A, row, B, rest, C, rest, row.

Any completed workout counts as a training day, whichever part of the app logged it. One session a day is
suggested. These rules shape suggestions only: Steven can start any session on any day.

## Rough day, misses and time off

- **Rough day** appears on today's session. Pressing it shows the short version, with "I feel fine, give me
  the full one" to go back.
  - *Lifting:* the first lift only. The session counts as done. Lifts not performed keep their weight.
  - *Rower:* 15 minutes easy. The planned session stays next in line.
- **Stopping early** in lifting works the same way: each lift moves on its own result, untouched lifts hold.
  An interval session that was not finished keeps its old target and stays next.
- **Missed days:** nothing happens. The next session is still next.
- **Three weeks or more without a session in a program:** the app says so when opened and offers to start
  the program over at 90% of the last weights (recommended) or carry on. A program's own time-off rule
  wins where it has one, so the rower uses Pete Plan's. The 90% is ours.
- The app sends no messages in this version. It only speaks when opened.

## Screens

```
TRAIN
┌──────────────────────────────────────┐
│ TODAY                                │
│ Madcow 5×5 · Session A · cycle 2     │
│ Squat   5 sets of 5, up to 77.5 kg   │
│   ↑ 2.5 kg: you got all 5 last time  │
│ Bench   5 sets of 5, up to 62.5 kg   │
│ Row     5 sets of 5, up to 60 kg     │
│ [ Start ]        [ Rough day ]       │
│ or do instead: Rower, 8 × 500 m      │
├──────────────────────────────────────┤
│ MY PROGRAMS   Madcow 5×5 · Pete Plan │
│ CATALOGUE     Strength · Rower       │
└──────────────────────────────────────┘
```

| Screen | Shows |
| --- | --- |
| `/train` | Today, my programs, link to the catalogue |
| `/train/catalogue` | Shelves by domain; recommended first, with reasons |
| `/train/catalogue/[key]` | Card, every session in the cycle, rules in plain words, gaps we filled, source link, Start |
| `/train/catalogue/[key]/start` | Starting numbers, pre-filled from history and editable, with the first session previewed |
| `/train/session/[workoutId]` | Log it. On finishing: what changes next time and why |
| `/train/programs/[enrolmentId]` | Past sessions, best lifts or paces, current numbers, pause, start over, stop |
| `/train/settings` | Days a week, levels, smallest weight jump |

- A **Train** tab is added to the bottom navigation.
- **Pre-filled starting weights** use the best estimated 5-rep weight logged in the last 28 days. Older
  bests are shown with their date but not filled in. An empty field must be filled before starting.
- **Pre-filled rower pace** is typed by hand in this version (distance and time), as rows are not yet imported.
- **Lifting log:** weight and reps pre-filled from the plan, one tap to confirm a set, existing rest timer.
- **Rower log:** average pace for the whole session (`m:ss.t`) is required for intervals. Heart rate and
  effort are optional.
- Must work one-handed on a phone.

## Data — new migration

- **`train_settings`**: one row per user, as above.
- **`program_enrolments`**: user, program key, version, status (`active`, `paused`, `finished`, `stopped`),
  inputs, state (JSON), started and ended dates. At most one active per user per domain.
- **`program_sessions`**: enrolment, workout, session key, cycle number, variant (`full`, `short`),
  prescription, outcome, state before, state after, reasons. One per workout.
- **`workouts.source`** gains `'train'`. Such a row has no microcycle and no session inventory link, the same
  guarantee blank sessions have, so it can never touch block progress.
- Lifting writes `exercise_sets` with targets set on insert, so migration 026's write-once rule holds.
  Rowing writes `cardio_logs`.
- All three new tables have owner-only row security.

**Saving rules**

- Looking at today's session saves nothing. **Start** creates the workout, its sets and the
  `program_sessions` row.
- One open Train session at a time. Start resumes an open one. Discard deletes it and changes no state.
- Finishing saves the log, the outcome and the new state together or not at all, and is safe to tap twice.
- The latest finished session can be corrected: state is recalculated from its `state before`. Older
  sessions cannot change state.
- An enrolment keeps the version it started with. Changing a definition means a new version, and old versions
  stay in the repo while an enrolment uses them.

**Effects on the old app**

- Train sessions appear in the recent-sessions list in `/data`, and new weight bests are marked as today.
- The `/data` strength and endurance charts only work inside an active old-style block, so they will not show
  Train work. In this version each program's own page shows its history and bests. Reworking `/data` belongs
  with progress reports.
- They never change a training max, trigger AI coaching, or advance a block. Finishing does not go through
  `completeWorkout`.
- Every place that treats "not blank" as "programmed" must be checked, starting with `/workout/[id]`,
  `resolveSessionPage`, `recalibrateFromTopSet` and `data.actions.ts`.
- **The current block (decided by Steven).** "Block 7" holds 36 hand-written sessions, none logged. The
  old planner cannot see Train sessions, so running both means two plans ignoring each other. So
  starting the first Train program offers to close the old block, and nothing is deleted.

## Testing

- **Published examples:** the runner reproduces the tables in the appendix, and the Pete Plan's cycle, rests
  and pacing rule.
- **Simulation:** 12 weeks of each program with made-up logs (perfect, patchy, repeated misses, a four-week
  break, rough days). Weights never rise without a completed top set, and the queue never skips a core session.
- **Format proof:** a made-up third program in the test folder runs with no engine or screen changes.
- **Isolation:** finishing a Train session leaves blocks, inventory and training maxes untouched.
- **Never against live rows.** Mocked clients only, per the repo rule.
- **Before calling it done:** the full flow walked through on a phone-sized screen, with screenshots.

## Left to the builder

Component structure, exact wording, visual details within the app's current style, JSON shapes inside the
schemas, and how finishing is made all-or-nothing.

## Later, in order

1. More programs: kettlebell, swim, then bike and assault bike.
2. Garmin import: sessions tick themselves off, rower pace arrives on its own, rough mornings are spotted
   from sleep and stress, and daily movement gets its streak.
3. Coach conversation and journal. AI explains; it still never sets a number.
4. Progress and load reports, plateau spotting, program-change suggestions.
5. Movement coaching from video.
6. Retire the old planner.

## Appendix: published numbers for tests

Pounds, rounded to 5. From the Stronglifts Madcow workout guide.

| Squat, session A | Set 1 | Set 2 | Set 3 | Set 4 | Top set |
| --- | --- | --- | --- | --- | --- |
| Week 2 | 140 | 175 | 210 | 245 | 280 × 5 |
| Week 3, after success | 140 | 180 | 215 | 250 | 285 × 5 |
| Week 3, after only 3 reps in week 2 | 140 | 175 | 210 | 245 | 280 × 5 |

| Deadlift, session B | Set 1 | Set 2 | Set 3 | Top set |
| --- | --- | --- | --- | --- |
| Week 1 | 210 | 255 | 295 | 340 × 5 |
| Week 2 | 215 | 260 | 300 | 345 × 5 |
| Week 3 | 220 | 260 | 305 | 350 × 5 |

Session C in week 2 (A's top 280): sets 1–4 as A, then 285 × 3, then 210 × 8. Starting weight: a 5-rep best of
300 with 5 lb steps starts at 285.

The guide's week 1 squat row (135, 175, 205, 245, 275) is left out: two of its cells do not follow its own 12.5%
rule, and it gives 170 for the second set elsewhere.

## Sources

- Madcow: https://stronglifts.com/madcow-5x5/workout-guide/ · https://stronglifts.com/madcow-5x5/plateaus/ ·
  https://www.strengthlog.com/madcow-5x5/ (all secondary)
- Pete Plan: https://thepeteplan.wordpress.com/the-pete-plan/ (primary). This is the continuous plan, not the
  24-week beginner plan cited in the research brief.
