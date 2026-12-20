import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/admin'
import { pullDays, runPull } from '@/lib/garmin/pull'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const key = process.env.GARMIN_PERSONAL_API_KEY
  const userId = process.env.GARMIN_USER_ID
  if (!key || !userId) return NextResponse.json({ skipped: 'not configured' })

  const supabase = createClient()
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

  // A failed pull is recorded in garmin_pull_runs, so it is not an HTTP error:
  // a 500 here would only make Vercel retry and add noise.
  const result = await runPull({
    supabase,
    fetchFn: fetch,
    key,
    userId,
    runner: 'vercel',
    now,
    days: pullDays(lastOk, now),
  })
  return NextResponse.json({ status: result.status, failedStep: result.failedStep })
}
