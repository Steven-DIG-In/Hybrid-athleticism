# Garmin Personal API: what it gives and where it can run (research, 2026-12-20)

Step 0 checkpoint for "Garmin activities and general dashboard". Steven chose Research. No lenses: his own
data, single user, not public (Garmin's terms are flagged for any public release below).

## Changes the design

| Claim | Verdict | Sources (checked 2026-12-20) | Changes the design? |
|---|---|---|---|
| The token endpoint works from cloud servers (Vercel Dublin = AWS eu-west-1) | **false today** (reported) | Garmin forum bug CIQQA-4964, status "Acknowledged", no fix as of ~18 Dec: valid keys get HTTP 500 from Vercel/AWS eu-west-1 since 3-4 Dec; also eu-west-2 since 17 Dec, Supabase Edge (FRA, CDG, LHR) and Render FRA. Residential, Cloudflare Worker and GitHub Codespaces get 200 [secondary — verify]. Not probed from Vercel ourselves. | **Yes**: the pull cannot be a Vercel cron today. |
| The token endpoint works from Steven's Mac (home connection) | **true** | Live probe 2026-12-20: `POST /personalapitoken-service/personal-api/personal-api-key/token`, `Authorization: ApiKey …` → 200; the token comes back as **plain text** (1,182 chars), not JSON [primary: live API] | Yes: a Mac job works now. |
| The key reads daily wellness, not only activities | **true** | Live probe, 13-19 Dec, all 200 [primary: live API]: `/usersummary-service/v2/dailysummaries` (resting HR, body battery min/max/latest, stress, steps, intensity minutes, respiration, pulse ox), `/sleep-service/sleep/dailySleepSummariesByDate` (stages, `sleepScores`, sleep need), `/hrv-service/hrv/daily/{start}/{end}` (last-night avg, weekly avg, baseline, status), `/wellness-service/wellness/bodyBattery/reports/daily` (charged, drained), `/usersummary-service/stats/steps/daily/{start}/{end}`, `/wellness-service/wellness/dailyHeartRate?date=` (resting HR + 7-day avg), `/metrics-service/metrics/maxmet/daily/{start}/{end}` (VO2 max; empty this week). Paths from Garmin's own `garmin/connect-personal-api-python` client [secondary — verify, Garmin's GitHub]. | Yes: the dashboard can be built on this key. |
| Training readiness / training status are available | **unclear, likely not** | Guessed paths `/metrics-service/metrics/trainingreadiness/{date}` and `.../trainingstatus/aggregated/{date}` → 404; not in Garmin's Python client; Swagger page not machine-readable [primary: live API for the 404s] | Yes: readiness is built from sleep, HRV, body battery and resting HR, not Garmin's own readiness score. |
| Activities can be searched by date range | **true** | `/activitylist-service/activities/search/activities?start&limit&startDate&endDate` → 200, 3 strength activities 16-19 Dec with start time, duration, average HR, training load, aerobic/anaerobic effect, HR zones, calories, active sets [primary: live API] | Yes: matching to Train sessions by time works. |

## Everything else

| Claim | Verdict | Sources | Changes the design? |
|---|---|---|---|
| Access tokens last 24 h; no refresh tokens; the key lasts up to 1 year | true | Garmin Personal API FAQ, developer.garmin.com/gc-developer-program/personal/personal-faq/ [primary] | No: fetch a token per run. Key expires ~2027-12-16 (in /access). |
| Rate limits exist; numbers are not published | true | Same FAQ: "Personal API has rate limits… Applications should be designed to handle rate-limit responses" [primary] | Small: pull once or twice a day, back off on 429. |
| Commercial use is prohibited; data is for personal, non-commercial use | true | Same FAQ [primary] | Not for Steven alone. **Flag before any public release** (same list as the program licences). |
| Scheduled pulls from your own machine are allowed | unclear | Not addressed on Garmin's site; "Pull only" delivery implies programmatic pulls [model — verify] | No for now (personal use). |
| Data has gaps on nights the watch is off | true | Probe: sleep 3 of 7 nights, HRV 3 of 7 [primary: live API] | Yes: show "no reading", never zero or a guess. |

## Open

- Re-test the token endpoint from Vercel once Garmin closes CIQQA-4964; if it works, the same puller can move to the
  existing `/api/cron/garmin-sync` slot.
