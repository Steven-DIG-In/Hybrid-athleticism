/**
 * Mac runner for the Garmin pull (run by launchd via scripts/launchd/garmin-pull.sh).
 * Prints one status line and never any key or data value.
 */
import { createClient } from '@supabase/supabase-js'
import { pullDays, runPull } from '../src/lib/garmin/pull'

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

  const now = new Date()
  const last = await supabase
    .from('garmin_pull_runs')
    .select('finished_at')
    .eq('user_id', userId)
    .eq('status', 'ok')
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const lastOk = last.data?.finished_at ? new Date(last.data.finished_at) : null
  const days = pullDays(lastOk, now)

  const r = await runPull({ supabase, fetchFn: fetch, key, userId, runner: 'mac', now, days })
  const step = r.failedStep ? ` ${r.failedStep}` : ''
  console.log(
    `garmin-pull ${new Date().toISOString()} ${r.status}${step} days=${r.daysWritten} activities=${r.activitiesWritten} matched=${r.matched}`,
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
