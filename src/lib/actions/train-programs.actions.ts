'use server'

/**
 * Train: settings, the catalogue, and starting, pausing, restarting and stopping a program.
 *
 * Thin on purpose. The decisions (best guess, checks, coach history, error text) live in
 * train-programs.helpers.ts and the engine in src/lib/train. A new enrolment is saved only
 * through the train_enrol database function. Every change to an existing enrolment follows
 * one order: read it with its revision, check for an open session, then write filtered on
 * that revision. A change that landed in between matches no row and is refused.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult } from '@/lib/types/training.types'
import type { Json } from '@/lib/types/database.types'
import { recommend, COACHES, goalsFromProfile, type Athlete, type Recommendation } from '@/lib/train/coaches'
import { CATALOGUE, getProgram } from '@/lib/train/catalogue'
import {
    programStateSchema,
    type Domain,
    type ProgramDefinition,
    type ProgramState,
    type StartInputs,
} from '@/lib/train/format'
import { start } from '@/lib/train/runner'
import { applyDrop, restartInputs } from '@/lib/train/time-off'
import { closeMesocycle } from './block-retrospective.actions'
import {
    DOMAINS,
    RESTART_FRACTION,
    addDays,
    bestFiveRep,
    defaultSettings,
    friendlyTrainError,
    historyFrom,
    isRealDate,
    settingsFromRow,
    validateInputs,
    validateSettings,
    type BestGuess,
    type TrainSettings,
} from './train-programs.helpers'

type Supabase = Awaited<ReturnType<typeof createClient>>
type Ctx = { supabase: Supabase; userId: string }

const NOT_FOUND = 'That program was not found.'
const ENDED = 'That program has ended. Start it again from the catalogue.'
const CHANGED = friendlyTrainError('enrolment changed')
const SAVE_FAILED = 'Could not save. Try again.'
const UNIQUE_VIOLATION = '23505'

/** Signs the user in, runs the action, and turns anything thrown into a plain sentence. */
async function run<T>(action: (ctx: Ctx) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
    try {
        const supabase = await createClient()
        const { data: { user }, error } = await supabase.auth.getUser()
        if (error || !user) return { success: false, error: 'Not authenticated' }
        return await action({ supabase, userId: user.id })
    } catch (e) {
        console.error('Train action failed:', e)
        return { success: false, error: SAVE_FAILED }
    }
}

const fail = (error: string): { success: false; error: string } => ({ success: false, error })
const dbFail = (message: string) => fail(friendlyTrainError(message))

async function loadSettings(ctx: Ctx): Promise<{ settings: TrainSettings; saved: boolean }> {
    const { data: saved, error } = await ctx.supabase
        .from('train_settings')
        .select('days_per_week, levels, weight_step_kg')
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

type EnrolmentRow = {
    id: string
    program_key: string
    program_version: number
    domain: string
    status: string
    state: unknown
    revision: number
    created_at: string
}
const ENROLMENT_COLUMNS = 'id, program_key, program_version, domain, status, state, revision, created_at'

async function loadEnrolments(ctx: Ctx): Promise<EnrolmentRow[]> {
    const { data, error } = await ctx.supabase
        .from('program_enrolments')
        .select(ENROLMENT_COLUMNS)
        .eq('user_id', ctx.userId)
    if (error) throw new Error(error.message)
    return (data ?? []) as EnrolmentRow[]
}

/** Enrolments whose definition still exists. One that does not is reported and left out. */
function withDefinitions(rows: EnrolmentRow[]): { row: EnrolmentRow; def: ProgramDefinition }[] {
    return rows.flatMap(row => {
        const def = getProgram(row.program_key, row.program_version)
        if (!def) {
            console.error(`Train: enrolment ${row.id} has no program definition (${row.program_key} v${row.program_version})`)
            return []
        }
        return [{ row, def }]
    })
}

/** The newest enrolment of each program (by created_at, later row wins a tie). */
function latestPerProgram<T extends { row: EnrolmentRow }>(items: T[]): T[] {
    const latest = new Map<string, T>()
    for (const item of items) {
        const seen = latest.get(item.row.program_key)
        if (!seen || item.row.created_at >= seen.row.created_at) latest.set(item.row.program_key, item)
    }
    return [...latest.values()]
}

/** The one an athlete would replace: the active enrolment of a domain, else a paused one. */
function replaceable(items: { row: EnrolmentRow; def: ProgramDefinition }[], domain: string) {
    const inDomain = items.filter(i => i.row.domain === domain)
    return (
        inDomain.find(i => i.row.status === 'active') ??
        inDomain.find(i => i.row.status === 'paused') ??
        null
    )
}

async function hasOpenSession(ctx: Ctx, enrolmentId: string): Promise<boolean> {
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

async function loadEnrolment(ctx: Ctx, id: string): Promise<EnrolmentRow | null> {
    const { data, error } = await ctx.supabase
        .from('program_enrolments')
        .select(ENROLMENT_COLUMNS)
        .eq('id', id)
        .eq('user_id', ctx.userId)
        .maybeSingle()
    if (error) throw new Error(error.message)
    return (data as EnrolmentRow | null) ?? null
}

/** Writes filtered on the revision that was read. Zero rows means someone else got there first. */
async function writeEnrolment(
    ctx: Ctx,
    row: EnrolmentRow,
    patch: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; code?: string; message: string }> {
    const { data, error } = await ctx.supabase
        .from('program_enrolments')
        .update({ ...patch, revision: row.revision + 1 } as never)
        .eq('id', row.id)
        .eq('user_id', ctx.userId)
        .eq('revision', row.revision)
        .select('id')
    if (error) return { ok: false, code: error.code, message: error.message }
    if (!data || data.length === 0) return { ok: false, message: 'enrolment changed' }
    return { ok: true }
}

export async function getTrainSettings(): Promise<ActionResult<{ settings: TrainSettings; saved: boolean }>> {
    return run(async ctx => ({ success: true, data: await loadSettings(ctx) }))
}

export async function saveTrainSettings(input: TrainSettings): Promise<ActionResult<null>> {
    return run(async ctx => {
        const problem = validateSettings(input)
        if (problem) return fail(problem)
        const { error } = await ctx.supabase.from('train_settings').upsert(
            {
                user_id: ctx.userId,
                days_per_week: input.daysPerWeek,
                levels: { strength: input.levels.strength, rower: input.levels.rower },
                weight_step_kg: input.weightStepKg,
            },
            { onConflict: 'user_id' },
        )
        if (error) return dbFail(error.message)
        revalidatePath('/train')
        return { success: true, data: null }
    })
}

export type CatalogueItem = { def: ProgramDefinition; rec: Recommendation; active: { enrolmentId: string } | null }
export type CatalogueSection = { domain: Domain; coach: { name: string; intro: string }; items: CatalogueItem[] }

export async function getCatalogue(): Promise<ActionResult<CatalogueSection[]>> {
    return run(async ctx => {
        const [{ settings }, { data: profile, error }, rows] = await Promise.all([
            loadSettings(ctx),
            ctx.supabase
                .from('profiles')
                .select('equipment_list, session_duration_minutes, goal_archetype')
                .eq('id', ctx.userId)
                .maybeSingle(),
            loadEnrolments(ctx),
        ])
        if (error) throw new Error(error.message)

        const known = withDefinitions(rows)
        const athlete: Athlete = {
            levels: settings.levels,
            goals: goalsFromProfile(profile?.goal_archetype ?? null),
            daysPerWeek: settings.daysPerWeek,
            sessionMinutes: profile?.session_duration_minutes ?? 60,
            kit: profile?.equipment_list ?? [],
            history: historyFrom(known.map(k => k.row)),
        }
        const live = known.filter(k => k.row.status === 'active' || k.row.status === 'paused')

        const sections = DOMAINS.map(domain => ({
            domain,
            coach: COACHES[domain],
            items: recommend(domain, athlete, CATALOGUE).flatMap(rec => {
                const def = CATALOGUE.find(p => p.key === rec.programKey)
                if (!def) return []
                const mine = latestPerProgram(live.filter(l => l.row.program_key === def.key))[0]
                return [{ def, rec, active: mine ? { enrolmentId: mine.row.id } : null }]
            }),
        }))
        return { success: true, data: sections }
    })
}

export type ProgramStart = {
    def: ProgramDefinition
    bests: Record<string, BestGuess>
    replaces: { enrolmentId: string; name: string } | null
    oldBlock: { id: string; name: string; unlogged: number } | null
}

export async function getProgramStart(key: string, today: string): Promise<ActionResult<ProgramStart>> {
    return run(async ctx => {
        const def = getProgram(key)
        if (!def) return fail(NOT_FOUND)
        if (!isRealDate(today)) return fail('Invalid date')

        const { settings } = await loadSettings(ctx)
        const since = `${addDays(today, -365)}T00:00:00.000Z`
        const bests: Record<string, BestGuess> = {}
        for (const [liftKey, lift] of Object.entries(def.lifts)) {
            const { data, error } = await ctx.supabase
                .from('exercise_sets')
                .select('exercise_name, actual_reps, actual_weight_kg, logged_at')
                .eq('user_id', ctx.userId)
                .in('exercise_name', [lift.name, ...lift.aliases])
                .gte('logged_at', since)
                .order('logged_at', { ascending: false })
                .limit(1000)
            if (error) throw new Error(error.message)
            bests[liftKey] = bestFiveRep(data ?? [], lift, today, settings.weightStepKg)
        }

        const target = replaceable(withDefinitions(await loadEnrolments(ctx)), def.domain)

        const { data: block, error: blockError } = await ctx.supabase
            .from('mesocycles')
            .select('id, name')
            .eq('user_id', ctx.userId)
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        if (blockError) throw new Error(blockError.message)
        let oldBlock: ProgramStart['oldBlock'] = null
        if (block) {
            // closeMesocycle marks exactly the pending sessions as missed.
            const { count, error: countError } = await ctx.supabase
                .from('session_inventory')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', ctx.userId)
                .eq('mesocycle_id', block.id)
                .eq('status', 'pending')
            if (countError) throw new Error(countError.message)
            oldBlock = { id: block.id, name: block.name, unlogged: count ?? 0 }
        }

        return {
            success: true,
            data: {
                def,
                bests,
                replaces: target ? { enrolmentId: target.row.id, name: target.def.name } : null,
                oldBlock,
            },
        }
    })
}

/** Only the inputs this program reads: its own lifts, and rowed pieces only for a rower. */
function cleanInputs(def: ProgramDefinition, inputs: StartInputs): StartInputs {
    return {
        bests: Object.fromEntries(Object.keys(def.lifts).map(k => [k, inputs.bests[k]])),
        rowed: def.domain === 'rower' ? inputs.rowed.map(p => ({ meters: p.meters, seconds: p.seconds })) : [],
    }
}

export async function enrol(input: {
    programKey: string
    inputs: StartInputs
    startedOn: string
    replaceEnrolmentId?: string | null
    closeBlockId: string | null
}): Promise<ActionResult<{ enrolmentId: string; blockError: string | null }>> {
    return run(async ctx => {
        const def = getProgram(input.programKey)
        if (!def) return fail(NOT_FOUND)
        if (!isRealDate(input.startedOn)) return fail('Invalid start date')
        const problem = validateInputs(def, input.inputs ?? { bests: {}, rowed: [] })
        if (problem) return fail(problem)

        const inputs = cleanInputs(def, input.inputs)
        const state = start(def, inputs)

        if (input.replaceEnrolmentId == null) {
            const active = (await loadEnrolments(ctx)).some(r => r.domain === def.domain && r.status === 'active')
            if (active) return dbFail('program already active')
        }

        const { data: id, error } = await ctx.supabase.rpc('train_enrol', {
            p_program_key: def.key,
            p_program_version: def.version,
            p_domain: def.domain,
            p_inputs: inputs as unknown as Json,
            p_state: state as unknown as Json,
            p_started_on: input.startedOn,
            p_replace: input.replaceEnrolmentId ?? undefined,
        })
        if (error || !id) return dbFail(error?.message ?? 'no id returned')

        let blockError: string | null = null
        let blockClosed = false
        if (input.closeBlockId) {
            // The program is already saved: nothing thrown here may turn that into a failure.
            try {
                const closed = await closeMesocycle(input.closeBlockId)
                blockClosed = closed.success
                blockError = closed.success ? null : closed.error
            } catch (e) {
                console.error('Train: closing the old block threw:', e)
                blockError = 'The old block could not be closed. Close it from the dashboard.'
            }
        }
        revalidatePath('/train')
        if (blockClosed) revalidatePath('/dashboard')
        return { success: true, data: { enrolmentId: id, blockError } }
    })
}

export async function setEnrolmentStatus(
    id: string,
    status: 'active' | 'paused' | 'stopped',
): Promise<ActionResult<null>> {
    return run(async ctx => {
        if (status !== 'active' && status !== 'paused' && status !== 'stopped') {
            return fail('Choose active, paused or stopped.')
        }
        // 1. Read with the revision.
        const row = await loadEnrolment(ctx, id)
        if (!row) return fail(NOT_FOUND)
        if (row.status !== 'active' && row.status !== 'paused') return fail(ENDED)

        // 2. An open session blocks anything that would move the program under it.
        if (status !== 'active' && (await hasOpenSession(ctx, id))) return dbFail('session still open')

        if (status === 'active' && row.status !== 'active') {
            const others = (await loadEnrolments(ctx)).some(
                r => r.domain === row.domain && r.status === 'active' && r.id !== id,
            )
            if (others) return fail(RESUME_BLOCKED)
        }

        // 3. Write filtered on that revision.
        const saved = await writeEnrolment(ctx, row, {
            status,
            ...(status === 'stopped' ? { ended_at: new Date().toISOString() } : {}),
        })
        if (!saved.ok) {
            if (saved.code === UNIQUE_VIOLATION) return fail(RESUME_BLOCKED)
            return saved.message === 'enrolment changed' ? fail(CHANGED) : dbFail(saved.message)
        }
        revalidatePath('/train')
        return { success: true, data: null }
    })
}

const RESUME_BLOCKED = 'Pause or stop your other program first.'

export async function restartEnrolment(id: string, today: string): Promise<ActionResult<{ enrolmentId: string }>> {
    return run(async ctx => {
        if (!isRealDate(today)) return fail('Invalid start date')
        const row = await loadEnrolment(ctx, id)
        if (!row) return fail(NOT_FOUND)
        if (row.status !== 'active' && row.status !== 'paused') return fail(ENDED)
        if (await hasOpenSession(ctx, id)) return dbFail('session still open')

        const oldDef = getProgram(row.program_key, row.program_version)
        const newDef = getProgram(row.program_key)
        if (!oldDef || !newDef) return fail(NOT_FOUND)
        const state = programStateSchema.parse(row.state)

        const inputs = restartInputs(oldDef, state, RESTART_FRACTION)
        if (Object.keys(newDef.lifts).some(k => !(k in inputs.bests))) {
            return fail('That program has changed. Start it again from the catalogue.')
        }
        const { data: enrolmentId, error } = await ctx.supabase.rpc('train_enrol', {
            p_program_key: newDef.key,
            p_program_version: newDef.version,
            p_domain: newDef.domain,
            p_inputs: inputs as unknown as Json,
            p_state: start(newDef, inputs) as unknown as Json,
            p_started_on: today,
            p_replace: id,
        })
        if (error || !enrolmentId) return dbFail(error?.message ?? 'no id returned')
        revalidatePath('/train')
        return { success: true, data: { enrolmentId } }
    })
}

export async function acceptDrop(id: string, lift: string): Promise<ActionResult<null>> {
    return run(async ctx => {
        const row = await loadEnrolment(ctx, id)
        if (!row) return fail(NOT_FOUND)
        if (row.status !== 'active' && row.status !== 'paused') return fail(ENDED)
        if (await hasOpenSession(ctx, id)) return dbFail('session still open')

        const def = getProgram(row.program_key, row.program_version)
        if (!def) return fail(NOT_FOUND)
        let next: ProgramState
        try {
            next = applyDrop(def, programStateSchema.parse(row.state), lift)
        } catch {
            return fail('There is no weight drop on offer for that lift.')
        }

        const saved = await writeEnrolment(ctx, row, { state: next })
        if (!saved.ok) return saved.message === 'enrolment changed' ? fail(CHANGED) : dbFail(saved.message)
        revalidatePath('/train')
        return { success: true, data: null }
    })
}
