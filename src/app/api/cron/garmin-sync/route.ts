import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/admin'
import { pullNow } from '@/lib/garmin/pull'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  // An unset secret must not turn the header `Bearer undefined` into a password.
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const key = process.env.GARMIN_PERSONAL_API_KEY
  const userId = process.env.GARMIN_USER_ID
  if (!key || !userId) return NextResponse.json({ skipped: 'not configured' })

  const supabase = createClient()
  // A failed pull is recorded in garmin_pull_runs, so it is not an HTTP error:
  // a 500 here would only make Vercel retry and add noise.
  const result = await pullNow({ supabase, fetchFn: fetch, key, userId, runner: 'vercel', now: new Date() })
  return NextResponse.json({ status: result.status, failedStep: result.failedStep })
}
