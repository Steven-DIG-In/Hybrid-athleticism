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
The live app does not use the key yet (the old in-app connection, sleep and steps only, was never connected).
Now in the build order, after the filters. Idea: match the Garmin activity to a Train session by time, and show heart rate, calories, duration and training load
with it. Garmin counts sets from the watch, so its count can differ from what was logged.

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
