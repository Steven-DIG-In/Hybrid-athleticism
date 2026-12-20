/**
 * Mac runner for the Garmin pull (run by launchd via scripts/launchd/garmin-pull.sh).
 * Prints one status line and never any key or data value.
 */
import { createClient } from '@supabase/supabase-js'
import { pullNow } from '../src/lib/garmin/pull'

const REQUIRED = ['GARMIN_PERSONAL_API_KEY', 'GARMIN_USER_ID', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'] as const

async function main(): Promise<number> {
  for (const name of REQUIRED) {
    if (!process.env[name]) {
      console.error(`garmin-pull: missing ${name}`)
      return 1
    }
  }
  const key = process.env.GARMIN_PERSONAL_API_KEY as string
  const userId = process.env.GARMIN_USER_ID as string
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL as string,
    process.env.SUPABASE_SERVICE_ROLE_KEY as string,
    { auth: { persistSession: false } },
  )

  const r = await pullNow({ supabase, fetchFn: fetch, key, userId, runner: 'mac', now: new Date() })
  const step = r.failedStep ? ` ${r.failedStep}` : ''
  console.log(
    `garmin-pull ${new Date().toISOString()} ${r.status}${step} days=${r.daysWritten} activities=${r.activitiesWritten} matched=${r.matched} skipped=${r.activitiesSkipped}`,
  )
  return r.status === 'ok' ? 0 : 2
}

main().then(
  (code) => process.exit(code),
  () => {
    // No error text: it could echo a URL or a value.
    console.error(`garmin-pull ${new Date().toISOString()} failed unexpected`)
    process.exit(2)
  },
)
