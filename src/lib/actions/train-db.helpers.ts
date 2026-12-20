/**
 * The database side that the Train actions share: the signed-in wrapper, and the reads of
 * settings and enrolments. It pulls in server code, so no component may import it.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult } from '@/lib/types/training.types'
import { getProgram } from '@/lib/train/catalogue'
import type { Domain, ProgramDefinition } from '@/lib/train/format'
import type { SessionMove } from '@/lib/train/schedule'
import {
    DOMAINS,
    PROGRAM_ENDED,
    PROGRAM_NOT_FOUND,
    cleanDays,
    defaultSettings,
    fail,
    settingsFromRow,
    type TrainSettings,
} from './train-programs.helpers'

export const UNIQUE_VIOLATION = '23505'

export type Ctx = { supabase: Awaited<ReturnType<typeof createClient>>; userId: string }

/** Signs the user in, runs the action, and turns anything thrown into the sentence `failed`. */
export async function runSignedIn<T>(
    failed: string,
    action: (ctx: Ctx) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
    try {
        const supabase = await createClient()
        const { data: { user }, error } = await supabase.auth.getUser()
        if (error || !user) return fail('Not authenticated')
        return await action({ supabase, userId: user.id })
    } catch (e) {
        console.error('Train action failed:', e)
        return fail(failed)
    }
}

/** Both screens show the programs, so whatever changes one changes the other. */
export function refreshTrain() {
    revalidatePath('/train')
    revalidatePath('/dashboard')
}

export async function loadSettings(ctx: Ctx): Promise<{ settings: TrainSettings; saved: boolean }> {
    const { data: saved, error } = await ctx.supabase
        .from('train_settings')
        .select('days_per_week, levels, weight_step_kg, equipment')
        .eq('user_id', ctx.userId)
        .maybeSingle()
    if (error) throw new Error(error.message)
    if (saved) return { settings: settingsFromRow(saved), saved: true }

    const { data: profile, error: profileError } = await ctx.supabase
        .from('profiles')
        .select('available_days')
        .eq('id', ctx.userId)
        .maybeSingle()
    if (profileError) throw new Error(profileError.message)
    return { settings: defaultSettings(profile?.available_days ?? null), saved: false }
}

/**
 * For what training does not need, such as the days: a read that fails is logged and gives null,
 * so that it never keeps him from his session.
 */
export async function readOrNull<T>(what: string, read: Promise<T>): Promise<T | null> {
    try {
        return await read
    } catch (e) {
        console.error(`Train: could not read ${what}, carrying on without:`, e)
        return null
    }
}

/** One list of weekdays for each kind of training there is. */
export const daysBy = (pick: (domain: Domain) => number[]): Record<Domain, number[]> =>
    Object.fromEntries(DOMAINS.map(d => [d, pick(d)])) as Record<Domain, number[]>

/** The weekdays picked for each kind of training. None picked is an empty list. */
export async function loadTrainDays(ctx: Ctx): Promise<Record<Domain, number[]>> {
    const { data, error } = await ctx.supabase.from('train_days').select('domain, days').eq('user_id', ctx.userId)
    if (error) throw new Error(error.message)
    return daysBy(domain => cleanDays(data?.find(r => r.domain === domain)?.days) ?? [])
}

/** Takes days that went through cleanDays. Returns the database's error text, or null. */
export async function writeTrainDays(ctx: Ctx, domain: Domain, days: number[]): Promise<string | null> {
    const { error } = await ctx.supabase
        .from('train_days')
        .upsert({ user_id: ctx.userId, domain, days }, { onConflict: 'user_id,domain' })
    return error?.message ?? null
}

export type StoredMove = SessionMove & { domain: string }

export async function loadTrainMoves(ctx: Ctx): Promise<StoredMove[]> {
    const { data, error } = await ctx.supabase
        .from('train_day_moves')
        .select('domain, from_date, to_date')
        .eq('user_id', ctx.userId)
    if (error) throw new Error(error.message)
    return (data ?? []).map(m => ({ domain: m.domain, from: m.from_date, to: m.to_date }))
}

/** Puts the session of one date on another, or back on its own. Returns the database's error text, or null. */
export async function writeTrainMove(ctx: Ctx, domain: Domain, { from, to }: SessionMove): Promise<string | null> {
    const table = ctx.supabase.from('train_day_moves')
    const { error } = from === to
        ? await table.delete().eq('user_id', ctx.userId).eq('domain', domain).eq('from_date', from)
        : await table.upsert(
            { user_id: ctx.userId, domain, from_date: from, to_date: to },
            { onConflict: 'user_id,domain,from_date' },
        )
    return error?.message ?? null
}

/** For when the dates they belong to are gone. Returns the database's error text, or null. */
export async function clearTrainMoves(ctx: Ctx, domain: Domain): Promise<string | null> {
    const { error } = await ctx.supabase.from('train_day_moves').delete().eq('user_id', ctx.userId).eq('domain', domain)
    return error?.message ?? null
}

export type EnrolmentRow = {
    id: string
    program_key: string
    program_version: number
    domain: string
    status: string
    state: unknown
    revision: number
    started_on: string
    ended_at: string | null
    created_at: string
}
const ENROLMENT_COLUMNS = 'id, program_key, program_version, domain, status, state, revision, started_on, ended_at, created_at'

export async function loadEnrolments(ctx: Ctx): Promise<EnrolmentRow[]> {
    const { data, error } = await ctx.supabase
        .from('program_enrolments')
        .select(ENROLMENT_COLUMNS)
        .eq('user_id', ctx.userId)
    if (error) throw new Error(error.message)
    return (data ?? []) as EnrolmentRow[]
}

export async function loadEnrolment(ctx: Ctx, id: string): Promise<EnrolmentRow | null> {
    const { data, error } = await ctx.supabase
        .from('program_enrolments')
        .select(ENROLMENT_COLUMNS)
        .eq('id', id)
        .eq('user_id', ctx.userId)
        .maybeSingle()
    if (error) throw new Error(error.message)
    return (data as EnrolmentRow | null) ?? null
}

/** An enrolment that can still be changed, or the sentence that says why not. */
export async function loadLiveEnrolment(ctx: Ctx, id: string): Promise<ActionResult<EnrolmentRow>> {
    const row = await loadEnrolment(ctx, id)
    if (!row) return fail(PROGRAM_NOT_FOUND)
    if (row.status !== 'active' && row.status !== 'paused') return fail(PROGRAM_ENDED)
    return { success: true, data: row }
}

/** Enrolments whose definition still exists. One that does not is reported and left out. */
export function withDefinitions(rows: EnrolmentRow[]): { row: EnrolmentRow; def: ProgramDefinition }[] {
    return rows.flatMap(row => {
        const def = getProgram(row.program_key, row.program_version)
        if (!def) {
            console.error(`Train: enrolment ${row.id} has no program definition (${row.program_key} v${row.program_version})`)
            return []
        }
        return [{ row, def }]
    })
}

export async function hasOpenSession(ctx: Ctx, enrolmentId: string): Promise<boolean> {
    const { data, error } = await ctx.supabase
        .from('program_sessions')
        .select('id')
        .eq('enrolment_id', enrolmentId)
        .eq('user_id', ctx.userId)
        .is('finished_at', null)
        .limit(1)
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
}
