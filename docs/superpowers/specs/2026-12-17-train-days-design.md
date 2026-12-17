# Train: pick your days — Design

Approved by Steven on 17 December 2026 (in conversation).

## Why
He runs several kinds of training at once and wants to see which one is for today. Later a coach may plan for an event such as Hyrox; that is a separate design.

## What it does
- **Days belong to the kind of training** (strength, rower, and whatever comes next), not to one program. Swapping Madcow for another strength program keeps the lifting days.
- He picks them when he starts a program and can change them on the program's page. Two kinds may share a day. He may pick more or fewer days than the program is made for, or none. Nothing stops him and nothing warns him: the program's own advice on rest is shown next to the picker.
- **Days are reminders only.** They never change a program, its queue, its targets or its time-off rules. Nothing is ever missed: a session not done waits.
- Nothing looks at one kind of training to advise on another.

## What he sees on `/train`
```
THIS WEEK
Mon    Tue    Wed    Thu    Fri    Sat    Sun
Lift ✓ Row ✓  Lift   Row    Lift   –      –
              today
TODAY
[ Madcow 5x5 card, with Start ]
ANOTHER DAY
[ The Pete Plan card, with Start ]
```
- The strip shows the days picked for his active programs, and a tick on every day a Train session was finished, planned or not.
- **Today:** active programs planned for today and not yet finished today. If there are none: `Nothing planned for today.` (or `Today's training is done.` when something was finished today).
- **Another day:** the other active programs, each with `Next: Thu`, or `No days picked` with a way to pick them. They can be started as before.
- With no days picked for any active program, the page looks as it did, plus one line: `Want to see your week? Pick days for each program.` with links to the program pages.

## Data
Migration 030: one table, `train_days (user_id, domain, days smallint[], updated_at)`, primary key `(user_id, domain)`, days are 1 (Monday) to 7 (Sunday), owner-only like the other Train tables. A row with an empty list means none picked.

## Approaches considered
1. **Table per kind of training (chosen).** Survives a program swap and takes new kinds of training without change.
2. A column on the enrolment: lost on every swap and restart.
3. Calendar entries with dates: would need moving when he misses one, which is the thing he asked to get away from.

## Not now
Calendar sync, reminders, dated sessions, advice across programs, event planning.
