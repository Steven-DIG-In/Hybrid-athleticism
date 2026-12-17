# Catalogue expansion: research brief

Checked 2026-12-17. Design and proposed first batch: `docs/superpowers/specs/2026-12-17-catalogue-filters-design.md`.

**[original]** = I read the author's or publisher's own page text. **[secondary]** = someone else's write-up.
**[estimate]** = ours. Estimates of rowing time use 2:05 to 2:30 per 500 m plus a 5-10 min warm-up.

## To consider for every program when it is loaded

Steven asked for these to be noted on 2026-12-17. Nothing is built yet.

### Rest between sets
- Record the rest the source gives, per set where it differs, and say when a source gives none.
- The timer should follow the program and say what is next ("Rest 5:00, heaviest set next").
  Where the source gives none, keep the general rule and label it as ours.
- Today lifting programs have no rest field. The timer uses `suggestRestSeconds` (target reps only):
  3:00 for 5 reps or fewer, 2:00 for a set of 8. Rowing intervals already carry their rest (`restSec`).
- **Madcow 5x5**, missed when it was first loaded. Source: https://stronglifts.com/madcow-5x5/workout-guide/ (read 2026-12-17)
  - 1-2 min after easy sets, like the first two ramp sets.
  - 3 min before heavier sets (ramp sets 4-5) and before the set of 8 in workout C. The same page also
    says 2-3 min before that set of 8.
  - 5 min before the heaviest set of the day, especially if it is expected to be hard.
  - Rest as long as needed to complete the next set; shorter is fine in the first weeks.
  - Open: adding rest to a live program. Decide whether it needs a new version, since it changes no weights, sets or progress.
- **StrongLifts 5x5**: 1-2 min after easy sets, 3 min after most work sets, 5 min after hard ones.
  Source: https://stronglifts.com/stronglifts-5x5/workout-program/ (read 2026-12-17)

### Tempo
- Record a tempo only if the source prescribes one. Never make one up.
- Build a tempo timer only when a program with a prescribed tempo joins the catalogue.
- **Madcow 5x5**: none in either source (StrongLifts guide, https://www.strengthlog.com/madcow-5x5/).
  StrengthLog only says to lower the bar with control.
- **r/bodyweightfitness Recommended Routine**: yes, "10X0" as an ideal: 1 second down, no pause, up as fast as
  possible, no pause. [secondary: wiki mirror] Adding it would call for the tempo timer.
- **StrongLifts 5x5**: no counts, only "under control but not slow", with 1-2 seconds between reps if wanted.

## Programs checked

| Program | Level | Days | Minutes | Length | Kit | Read from |
|---|---|---|---|---|---|---|
| Concept2 5k | not stated; intermediate [estimate] | 3 + 1 optional | 30-60 [estimate] | 8 or 12 weeks | rower | original |
| Concept2 2k | not stated; intermediate [estimate] | 3 + 1 optional | 25-45 core, optional row up to 60 [estimate] | 8 or 12 weeks | rower | original |
| Concept2 2k, short | not stated; beginner [estimate] | 3 + 1 optional | 20-40 [estimate] | 4 weeks | rower | original |
| Pete Plan beginner | "beginner to intermediate" (source) | 3 + 2 optional | 30-70, longer as weeks pass [estimate] | 24 weeks | rower | original |
| Prep Strong! (Neupert) | not stated; needs a pair he can press 5 times | 3 | 20-30 [estimate] | 4 weeks, or 6 if recovery is slow | pair of kettlebells | original |
| StrongLifts 5x5 | new or returning lifters (source) | 3; 2 allowed (source) | 45-65 [estimate] | open | barbell, rack, bench | original |
| Simple & Sinister | not stated | 5-6 [secondary] | 16 + warm-up | open | 1 kettlebell | session original; days and progress secondary |
| r/Fitness Basic Beginner Routine | complete beginner (source) | 3 | 45-55 [estimate] | 3 months at most | barbell, rack, bench, pull-up bar | original |
| StrengthLog kettlebell beginner | beginner (source) | 3 | 30-40 (source) | 8 weeks | 1 kettlebell | original |
| r/bodyweightfitness Recommended Routine | beginner | 3 | about 60 (source) | open | pull-up bar, dip bars | secondary |

Week-by-week tables are in the working notes; check each against its source again when its definition file is written.

### What each one needs the app to do
1. **A fixed run of weeks with an end, plus rowing pieces by time**: all four rowing plans. Prep Strong! needs the
   weeks, sets with no weight change, a last set of as many reps as possible, and a kettlebell shelf.
2. **"Every set must be made"**: StrongLifts. It adds weight only after all sets are made, repeats otherwise.
3. **Work against a clock**: Simple & Sinister.
4. **Reps that rise, per side, and carries**: StrengthLog kettlebell.
5. **Exercise ladders, paired sets, holds, tempo**: the bodyweight routine.

### Held back
- **5/3/1 (all versions)**. Wendler's site says no part of his material may be reproduced on websites or apps without
  written permission, and his name may not be used to promote an app. "5/3/1" is a registered trademark. [original,
  read 2026-12-17] His free beginner page gives no set percentages; those came from r/Fitness's wiki. The two also differ
  on the training max: 80-85% of your max (Wendler) against 90% of an estimated max (wiki). Ask him before adding it.
  The older AI planner already has a 5/3/1 skill; this note is about the catalogue, that use has not been reviewed.
- **GZCLP**: one secondary page only; needs a pulldown and dumbbells, and he has neither.
- **Texas Method**: the source gives no weight steps and no rule for a miss.
- **10,000 Swing Workout**: one bell and 20 workouts, but its sessions mix swings and a lift inside each round.
- **Concept2 half marathon and marathon, British Rowing plans**: usable, but need pace by "5k pace plus seconds" or stroke rate. Later batch.
- Other rejections and reasons: `.superpowers/sdd/2026-12-17-catalogue/research-*.md` (local working notes).

### Findings that shape the filters
- **Age**: none of the shortlisted sources gives rules by age. What they do give is an easier option for slow recovery
  (Prep Strong! plan B, StrongLifts twice a week or weight added every 2-3 sessions). The 2026-12-16 brief rated the age
  evidence unclear: it may nudge spacing, it does not pick a different program.
- **Level**: most sources do not state one, and one states a range. A single level per program is too narrow.
- **Minutes**: almost never stated, and long plans grow. Pete Plan beginner goes from about 30 to about 70 minutes.
- No rowing source gives a rule for a missed session or pace, beyond "match last time".
- **Gap**: no second intermediate barbell program passed. Madcow stays the only one unless 5/3/1 is cleared.
