# Concept2 Logbook and ErgZone: pushing sessions, pulling results (research, 2026-12-21)

Steven asked whether Pete Plan sessions can be pushed into ErgZone or ErgData and the result pulled back on
completion. Not designed yet: its own sprint (future-releases.md).

| Claim | Verdict | Source (read 2026-12-21) |
|---|---|---|
| The Concept2 Logbook API reads a user's results | true | log.concept2.com/developers/documentation: `GET /api/users/{user}/results` (paginated, max 250; filters `from`, `to`, `type`, `updated_after`); per result `?include=strokes,metadata`; strokes endpoint; export csv/fit/tcx [primary] |
| OAuth2 with scopes `user:read`, `user:write`, `results:read`, `results:write` | true | same page; token 7 days, refresh 1 year; personal long-lived token under Edit Profile > Applications [primary] |
| Read-only apps may use production; write apps start on log-dev.concept2.com and need approval | true | same page [primary] |
| Webhooks tell us when a result is added | true (from a summary of the page, not verbatim) | same page: `result-added`, `result-updated`, `result-deleted`, registered in the developer portal [primary, summarised] |
| A fetched result includes per-interval splits | unconfirmed | splits/intervals documented on create; no GET example shown [primary] |
| The API can create planned workouts or favourites ErgData picks up | false (not found) | results endpoints record completed workouts only; `targets` belongs to a completed result [primary] |
| ErgData and ErgZone upload finished rows to the Logbook | true | App Store listings for both apps [secondary] |
| ErgZone can take planned workouts from an Intervals.icu calendar and send them to the PM5 | true as of Feb 2026, beta | forum.intervals.icu thread 121833: ErgZone+ feature flag, syncs every 8 h, results uploaded to Intervals.icu as FIT [secondary, dated] |
| Intervals.icu's API lets another app add planned workouts | not checked | — |
| ErgZone has a public API or link import for custom workouts | not found | App Store and Play listings; support@erg.zone [secondary] |
