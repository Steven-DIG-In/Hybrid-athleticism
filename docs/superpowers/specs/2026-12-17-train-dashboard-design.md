# Train on the dashboard — Design

Approved by Steven on 17 December 2026 (in conversation).

## Why
Starting training from the dashboard only led to the old AI planner, and the dashboard never showed the programs he picked from the catalogue. He wants one place that shows what to do today and what is coming.

## Starting (no block and no program)
Two cards, with his exact wording. Blank session stays below them.

| Title | Line | Button | Goes to |
|---|---|---|---|
| Proven Programs | A catalogue of ready made plans for you to choose from | Browse Programs | `/train/catalogue` |
| AI Programming | A coaching plan written for you by AI agents | Start generating | `/data/blocks/new` (unchanged) |

Starting a program ends on the dashboard, not on the Train tab.

## Dashboard with programs
```
LOAD   [ lifting and rowing bars, Mon to Sun ]
TODAY                         DECEMBER 2026
Madcow: A, medium   [Start]   Mon    Tue    Wed    Thu    Fri ...
Pete Plan: Week 1             MC B   PP     –      MC C   PP
  speed             [Start]
UPCOMING WEEK
Fri  Pete Plan: Steady
Sat  Madcow: B, light
```
- **Left panel:** Today, then Upcoming week (the next seven days after today, all programs in date order). **Right:** the load bar above a month calendar. On a phone they stack, Today first.
- Today's sessions start from here. An open session shows Resume and blocks the other starts, as on the Train tab.
- Finished sessions stay on the calendar on the day they were done, with a tick.
- Only each program's next session shows weights or paces; later ones open to their exercises, sets and reps, or pieces and rests, without numbers, because their numbers depend on results. Each opens in the Upcoming week list, or in a panel when he chooses it in the calendar (added 17 December at his request).
- Programs with no days picked sit below the list with a `Pick days` link.
- An active AI block keeps its own dashboard, below the programs. Neither changes the other.
- `Add a program` leads to the catalogue.

## How sessions get their dates
Dates are worked out each time, never stored. Nothing is marked missed.
1. The days picked for a kind of training (`train_days`) give that program's dates, from today on. A day on which it was already trained today is used up.
2. The program's queue fills those dates in order. A session not done is still first in the queue, so it moves to the next date and the ones behind it shift along. No other program is affected.
3. **Extra days.** The Pete Plan has two interval sessions a week; other rowing is steady or hard distance. A program may name an optional session for its extra days (Pete Plan: steady). Which weekdays are core and which are extra follows from the picked days alone: going Monday to Sunday, take the first day, then each next day at least two days after the last core day, until the core count is reached; take a closer day only when too few days are left. Tue Wed Fri Sat Sun gives intervals on Tue and Fri. A core session not done moves to the next core day. An extra not done just drops off. On the day he can swap steady for hard distance. Madcow names no extra session, so every picked day takes the next one in its queue.
4. **Moves.** He can drag a session to another day: from today on, after the same program's previous session and before its next one. So the order never changes. Only that session moves. On a phone or by keyboard: choose the session, then the day.

A move is stored as "this date's session is on that date instead" (`from_date`, `to_date`) per kind of training. Moving it back removes the row. Changing the picked days or starting another program for that kind of training clears its moves.

The Train tab uses the same dates, so both always agree.

## Load bar
The existing bar and scoring. It counts finished and planned Train sessions; a planned session and the same session finished score the same. It shows load and gives no advice across programs.

## Data
Migration 031: one table `train_day_moves (user_id, domain, from_date, to_date)`, primary key `(user_id, domain, from_date)`, owner-only like `train_days`.

## Approaches considered
1. **Work out the dates from days, queue and moves (chosen).** Rolling over and keeping the order come for free, and there is nothing to keep in step.
2. Write dated sessions into the old calendar tables: needs rewriting after every miss, result and change of days, and would mix Train with the AI planner's rows.

## Rules that stay
Programs are never coordinated with each other. Days and moves change no program, queue, target or time-off rule. A failed read of days or moves never blocks training.

## Not now
Event planning, calendar sync, blank sessions on this calendar, moving sessions between programs.
