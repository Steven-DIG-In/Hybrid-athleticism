#!/bin/bash
# Run by launchd. Never `set -x` and never echo variables: the key must not reach the log.
REPO="/Users/steven/Vibe Projects/hybrid-athleticism"
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }

cd "$REPO" || { echo "garmin-pull $(stamp) failed no-repo"; exit 2; }
if [ ! -f .env.local ]; then
  echo "garmin-pull $(stamp) failed no-env"
  exit 2
fi
set -a
eval "$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env.local)"
set +a

GARMIN_PERSONAL_API_KEY="$(cd "/Users/steven/Vibe Projects/access-index" && npx tsx bin/access.ts get garmin-personal-api-key-2d812f5d 2>/dev/null)"
if [ -z "$GARMIN_PERSONAL_API_KEY" ]; then
  echo "garmin-pull $(stamp) failed key-unavailable"
  exit 2
fi
export GARMIN_PERSONAL_API_KEY

npx tsx scripts/garmin-pull.ts
code=$?
if [ "$code" -ne 0 ]; then
  echo "garmin-pull $(stamp) exit $code"
fi
exit "$code"
