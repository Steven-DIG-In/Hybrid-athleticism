# Future releases

Ideas Steven asked to keep. Nothing here is designed or approved.

## What was playing during a session (2026-12-17)
His words: "how to we track playlist or what I was streaming at the time ?"

Idea: each finished session shows what played between its first and last logged set, next to how it felt.
A session already has those times, so the missing part is a listening history with a time on each track.

Looked up 2026-12-17 (search results only, pages not read in full; check again before designing):
- **Spotify**: has a "recently played" list with the time of each track. No podcasts. Access rules changed in 2026;
  check what a personal app may use. https://developer.spotify.com/documentation/web-api/reference/get-recently-played
- **Last.fm**: can record what is played on a connected Spotify account, and its history can be asked for by time.
  https://www.last.fm/api/show/user.getRecentTracks
- **Apple Music**: has a recent tracks list; found no sign that it gives the time of play.
- **YouTube Music**: not found.

He uses Spotify and SoundCloud (2026-12-19). SoundCloud not looked up yet.
Open: whether he means music only or also podcasts and video.
Likely needs the tracks read soon after the session, because a "recent" list is short.

## Garmin next to Train sessions (2026-12-17)
He records his workouts on Garmin. His Garmin Personal API key (read-only, official, in /access as
`GARMIN_PERSONAL_API_KEY`) works: on 2026-12-17 it returned his Madcow A session as a strength activity starting
2 minutes after the first logged set, with time, heart rate, calories, training load, and sets and reps by Garmin's count.
**Shipped 2026-12-20** (readiness, the week's activities, Garmin next to finished sessions; see CLAUDE.md). Still open: pushing workouts to the watch (Garmin Training API, own project), VO2 max, and a line saying when the watch last synced (Garmin has no row for today until it does).

## Benchmarks (Steven, 2026-12-21) — next sprint
Replaces the "7:30 2k goal on the Concept2 2k plan" idea: he stays on Pete Plan v2 (it has no end; a three-week cycle
that repeats) and wants progress measured outside any one program. Agreed shape:
- A Benchmarks area in Train with standard tests: 2k row, 5k row, 30-minute row first; 5K run next; lift maxes later.
- **He tests when he chooses** (his pick, 2026-12-21). The app never schedules or suggests a test: that would plan
  across programs. The page may show "last 2k: 6 weeks ago".
- Tests inside programs (Concept2 2k test, Higdon 5K race) count automatically, so nothing is entered twice.
- An optional goal per benchmark (first: 2k 7:30 = 1:52.5 /500 m); shows best, latest, gap to goal, history.
- For looking at only, like Garmin and How it felt: nothing in `src/lib/train` programs reads a benchmark.

## Volume and load (Steven, 2026-12-23)
After a 12 km steady row that was harder than expected: "I would look at the performance in dashboards but it will start to be considered in my total load. Like the Garmin load dashboard. I haven't figured out yet, but it will be good to see volume and load at some point."
- Not designed. He has not decided what the screen shows; ask him before sketching anything.
- The data is already kept: distance, time and pace of every row and run in `cardio_logs`; Garmin training load, heart rate zones and aerobic effect on each activity in `garmin_activities` (matched to its session, including sessions logged afterwards since 2026-12-24; unmatched activities still carry their load).
- Ideas to put to him: weekly volume by kind of training, Garmin load over time, a steady row's pace against its "no faster than" ceiling and against the last one.
- **Trap for any load total:** every row is on Garmin twice (Concept2 monitor and watch, about a minute apart), each with a full training load (2026-12-23: 155.0 and 153.8 for one 12 km row). Count one per workout (`onePerWorkout` in `src/lib/garmin/match.ts` has the rule) or the load doubles.
- Look-only, like Benchmarks: no program reads it.

## Rowing: results from the Concept2 Logbook, sessions into ErgZone (Steven, 2026-12-21)
He rows live with ErgZone (and ErgData). His ask: push Pete Plan sessions into the app on the monitor, then pull the
result back on completion. Its own sprint, after the planned order (his call, 2026-12-21).
- **Pull: works.** ErgData and ErgZone upload finished rows to the Concept2 Logbook; its official API reads them
  (`results:read`; read-only apps may use production; personal long-lived token under Edit Profile > Applications;
  webhooks `result-added`). Match the row to the day's session by time, like Garmin, and fill in the result.
  Check in the build: whether a fetched result carries per-interval splits (Pete interval days need them).
- **Push to ErgData: no route found.** The Logbook API records finished workouts only; ErgData keeps favourites in the
  app. Workaround: save Pete's few session shapes as favourites once.
- **Push to ErgZone: indirect.** ErgZone reads planned workouts from an Intervals.icu calendar (beta behind ErgZone+,
  Feb 2026; current status unconfirmed) and sends them to the PM5. Path: our app → Intervals.icu → ErgZone → PM5.
  Not checked: whether Intervals.icu's API lets another app add planned workouts.
- Research: `docs/superpowers/research/2026-12-21-concept2-logbook-ergzone.md`.

## Timers and a short-on-time button (Steven, 2026-12-19)
- A "Short on time" button next to Rough day that builds a shorter session. Changes how a session is prescribed,
  so it needs its own design.
- Rest timers that follow each program's own rest (Madcow: 1-2 min light sets, 3 min, 5 min before the top set;
  research in `docs/superpowers/research/2026-12-17-catalogue-expansion.md`).
- A tempo timer, when a program with a prescribed tempo joins the catalogue.

## Warm-up, activation and cool-down routines (Steven, 2026-12-19)
Step 1 only counts them in session time and shows a reminder. What to do in each comes later, from the source where
it states one.

## Public release (Steven, 2026-12-19)
He uses the app on an iPad for now; phone layouts are checked for the public release. Before that release, a lawyer
checks program names and source credits.
