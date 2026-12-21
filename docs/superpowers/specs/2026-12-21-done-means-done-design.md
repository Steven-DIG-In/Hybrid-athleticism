---
lifecycle: closed
closed_as: shipped
evidence: 7a94859
updated: '2026-12-21'
---
# Done means done, and a clear "all reps?" question (short design, 2026-12-21)

**Status: shipped 2026-12-21.** Approved by Steven 2026-12-21 ("Yes to all three"). Small change; no builder check. Final review also fixed: Correct on a stopped last session (locked only for a test or race), and the program rules text for Concept2 2k, Higdon and Couch to 5K.

## Why
On 21 Dec he rowed the whole Pete Plan 8 x 500 m and the app saved it as not finished: the whole-width
"Finished every rep ... Yes" switch looked like something to tap, and tapping it turned Yes into No. The session then
stayed next and the dashboard showed it as open. His words: "Finishing the workout but not all sets is still working
out. Not optimal but done. We shouldn't show done sessions as open if the Rx wasn't met." And "we should flag that to
be more clear. I was wondering why it was saying incomplete?"

## Goals
- A session he rowed or ran counts as **done** everywhere: the plan moves on, the calendar and dashboard tick it, and
  "Today's training is N% done" counts it.
- Stopping early only decides the target: **all reps** → the target comes from this session's pace, as today;
  **stopped early** → the target for that workout stays where it was (a short session's pace is not a fair target).
- The question cannot be misread: two answers side by side, naming the reps.
- The session page says plainly what was saved and how to change it.

## Non-goals
- No change to pace rules, targets for finished sessions, lifting (a missed lift already repeats its weight while the
  session moves on), optional sessions (they never move the plan), program numbers or versions.
- No change to saved history: no saved session is marked not finished today (checked live 2026-12-21).

## The rule
| Logged | Plan | Target | Shown |
|---|---|---|---|
| All reps / every piece / the whole piece | moves on | from this pace (as today) | done |
| Stopped early, intervals or timed pieces (Pete v1/v2, Concept2, Couch to 5K, Higdon) | **moves on** (was: stays next) | **unchanged** | **done** (was: open) |
| Stopped early, a **test or race** | stays next (as today) | unchanged; no test time is recorded | not finished, as today |

- **Tests and races stay the exception (Claude's call):** the time is the point of a test and sets later targets, so a
  stopped test has nothing to give and stays next. The plan's final race not finished still does not end the program.
- A stopped-early session that is a plan's last session finishes the program, like any other last session.
- Couch to 5K keeps "Repeat this week" for a week he could not complete; that is the source's own answer.
- Pete Plan v1/v2 are live: this changes how the app handles a short session, not the program's numbers, so no new
  version (Claude's call; the version rule covers numbers).

## The question (RowForm)
```
Did you row all 8 reps?
[  Yes, all 8  ]  [  No, I stopped early  ]      selected = white fill, like the level and day buttons
```
- Wording by session: intervals "Did you row all N reps?" / "Yes, all N"; timed pieces "Did you finish every piece?"
  / "Yes, every piece"; run/walk "Did you finish the whole session?"; a single piece "Did you finish the whole piece?"
  (run: "the whole run"); a test "Did you finish the 2,000 m test?" (its label). The no answer is always
  "No, I stopped early". Runs say "run" where rows say "row".
- Defaults to Yes, as today. Same answer is sent; only the control changes. 44 px targets, iPad sizes.

## What the session page says
- Stopped early (not a test): "Done. You stopped early, so your target stays at 2:00.5." (no target: "Done. You stopped
  early."), then "Rowed them all? Tap Correct to change it." Summary line: "Stopped early" instead of "Did not finish
  every rep".
- A stopped test: as today ("Not finished, so this session is still next."), plus "Finished it? Tap Correct to change it."

## Left to the builder
Where "completed" is read (`completedFrom`, the calendar's `notFinished`, the percent-done count) must tell a stopped
test from a stopped session; the prescription knows which is a test. Exact copy for runs and timed pieces follows the
table above.
