#!/bin/bash
# Run by launchd. Never `set -x` and never echo variables: the key must not reach the log.
REPO="/Users/steven/Vibe Projects/hybrid-athleticism"
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }

cd "$REPO" || { echo "garmin-pull $(stamp) failed no-repo"; exit 2; }
if [ ! -f .env.local ]; then
  echo "garmin-pull $(stamp) failed no-env"
  exit 2
fi

# The script runs from this checkout, so a feature branch checked out here would run unreviewed code.
if [ "$(git -C "$REPO" rev-parse --abbrev-ref HEAD 2>/dev/null)" != "main" ]; then
  echo "garmin-pull $(stamp) failed wrong-branch"
  exit 2
fi

# After wake the network takes a moment: wait up to 60 s.
waited=0
until /sbin/route -n get default >/dev/null 2>&1; do
  if [ "$waited" -ge 60 ]; then
    echo "garmin-pull $(stamp) failed no-network"
    exit 2
  fi
  sleep 5
  waited=$((waited + 5))
done

# Output goes nowhere: a malformed line must not echo part of a secret into the log.
set -a
eval "$(grep -E '^[A-Za-z_][A-Za-z0-9_]*=' .env.local)" >/dev/null 2>&1
set +a

# The key in .env.local wins; the access index is the fallback when it is empty.
if [ -z "$GARMIN_PERSONAL_API_KEY" ]; then
  GARMIN_PERSONAL_API_KEY="$(cd "/Users/steven/Vibe Projects/access-index" && npx tsx bin/access.ts get garmin-personal-api-key-2d812f5d 2>/dev/null)"
fi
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
