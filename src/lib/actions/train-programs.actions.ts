'use server'

/**
 * Train: settings, training days, the catalogue, and starting, pausing, restarting and stopping a program.
 *
 * Thin on purpose. The decisions (best guess, checks, coach history, error text) live in
 * train-programs.helpers.ts, the shared reads in train-db.helpers.ts and the engine in
 * src/lib/train. A new enrolment is saved only through the train_enrol database function.
 * Every change to an existing enrolment follows one order: read it with its revision, check
 * for an open session, then write filtered on that revision. A change that landed in between
 * matches no row and is refused.
 */

import type { ActionResult } from '@/lib/types/training.types'
import type { Json } from '@/lib/types/database.types'
import { recommend, COACHES, goalsFromProfile, type Athlete, type Recommendation } from '@/lib/train/coaches'
import { CATALOGUE, getProgram } from '@/lib/train/catalogue'
import { EQUIPMENT_OPTIONS } from '@/lib/train/kit'
import { addDays, isRealDate } from '@/lib/train/dates'
import {
    domainSchema,
    programStateSchema,
    type Domain,
    type ProgramDefinition,
    type StartInputs,
} from '@/lib/train/format'
import type { Loading } from '@/lib/train/loading'
import { canRepeatWeek, needsRows, repeatWeek, start } from '@/lib/train/runner'
import { applyDrop, applyTimeOff, dropOffers, restartInputs } from '@/lib/train/time-off'
import { closeMesocycle } from './block-retrospective.actions'
import {
    UNIQUE_VIOLATION,
    clearTrainMoves,
    hasOpenSession,
    loadEnrolments,
    loadLiveEnrolment,
    loadSettings,
    loadTrainDays,
    readOrNull,
    refreshTrain,
    runSignedIn,
    withDefinitions,
    writeTrainDays,
    type Ctx,
    type EnrolmentRow,
} from './train-db.helpers'
import {
    DOMAINS,
    LOAD_FAILED,
    PROGRAM_NOT_FOUND,
    RESTART_FRACTION,
    SAVE_FAILED,
    bestFiveRep,
    cleanDays,
    dbFail,
    cleanEquipment,
    fail,
    friendlyTrainError,
    historyFrom,
    levelsBy,
    loadingFrom,
    validateEquipment,
    validateInputs,
    validateSettings,
    type BestGuess,
    type TrainSettings,
    type TrainSettingsInput,
} from './train-programs.helpers'

const CHANGED = friendlyTrainError('enrolment changed')
const BAD_DAYS = 'Choose days from Monday to Sunday.'
const RESUME_BLOCKED = 'Pause or stop your other program first.'

/** The one an athlete would replace: the active enrolment of a domain, else a paused one. */
function replaceable(items: { row: EnrolmentRow; def: ProgramDefinition }[], domain: string) {
    const inDomain = items.filter(i => i.row.domain === domain)
    return (
        inDomain.find(i => i.row.status === 'active') ??
        inDomain.find(i => i.row.status === 'paused') ??
        null
    )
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

export async function getTrainSettings(): Promise<ActionResult<{ settings: TrainSettings; saved: boolean; kit: string[] | null }>> {
    return runSignedIn(LOAD_FAILED, async ctx => {
        const [loaded, kit] = await Promise.all([loadSettings(ctx), readOrNull('the kit list', loadKit(ctx))])
        // null means the read failed. The form must not save a kit list then: an empty one would wipe his own.
        return { success: true, data: { ...loaded, kit } }
    })
}

async function loadKit(ctx: Ctx): Promise<string[]> {
    const { data, error } = await ctx.supabase.from('profiles').select('equipment_list').eq('id', ctx.userId).maybeSingle()
    if (error) throw new Error(error.message)
    return data?.equipment_list ?? []
}

export async function saveTrainSettings(input: TrainSettingsInput & { kit?: string[] }): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const problem = validateSettings(input)
        if (problem) return fail(problem)
        const equipment = input.equipment
        if (equipment !== undefined && equipment !== null) {
            const equipmentProblem = validateEquipment(equipment)
            if (equipmentProblem) return fail(equipmentProblem)
        }
        // Checked before the first write so a bad list cannot leave the settings saved and the list not.
        if (input.kit !== undefined && !Array.isArray(input.kit)) return fail('The kit list must be a list.')
        const { error } = await ctx.supabase.from('train_settings').upsert(
            {
                user_id: ctx.userId,
                days_per_week: input.daysPerWeek,
                levels: levelsBy(d => input.levels[d]),
                weight_step_kg: input.weightStepKg,
                // Left out when undefined so the saved kit stays; null clears it.
                ...(equipment === undefined ? {} : { equipment: equipment && (cleanEquipment(equipment) as unknown as Json) }),
            },
            { onConflict: 'user_id' },
        )
        if (error) return dbFail(error.message)
        if (input.kit) {
            const known = new Set(EQUIPMENT_OPTIONS.map(o => o.id))
            const { error: kitError } = await ctx.supabase
                .from('profiles')
                .update({ equipment_list: input.kit.filter(id => known.has(id)) })
                .eq('id', ctx.userId)
            if (kitError) {
                console.error('saveTrainSettings kit list:', kitError.message)
                refreshTrain()
                return fail('Your kit list was not saved. Try again.')
            }
        }
        refreshTrain()
        return { success: true, data: null }
    })
}

/** The weekdays for one kind of training. They give sessions their dates; no program reads them. */
export async function saveTrainDays(domain: Domain, days: number[]): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const known = domainSchema.safeParse(domain)
        if (!known.success) return fail('That kind of training was not found.')
        const picked = cleanDays(days)
        if (!picked) return fail(BAD_DAYS)
        const saved = (await loadTrainDays(ctx))[known.data]
        const changed = picked.join() !== saved.join()
        if (changed) {
            // Before the days: if this fails nothing has changed, so trying again clears them still.
            const movesProblem = await clearTrainMoves(ctx, known.data)
            if (movesProblem) return dbFail(movesProblem)
        }
        const problem = await writeTrainDays(ctx, known.data, picked)
        if (problem) {
            // The moves are gone all the same, so sessions are back on their own dates.
            if (changed) refreshTrain()
            return dbFail(problem)
        }
        refreshTrain()
        return { success: true, data: null }
    })
}

/** Which dashboard to show. Null when it cannot be read, which is not the same as none. */
export async function hasActivePrograms(): Promise<boolean | null> {
    const found = await runSignedIn(LOAD_FAILED, async ctx => {
        const { data, error } = await ctx.supabase
            .from('program_enrolments')
            .select('id')
            .eq('user_id', ctx.userId)
            .eq('status', 'active')
            .limit(1)
        if (error) throw new Error(error.message)
        return { success: true, data: (data ?? []).length > 0 }
    })
    return found.success ? found.data : null
}

type CatalogueItem = { def: ProgramDefinition; rec: Recommendation; active: { enrolmentId: string } | null }
type CatalogueSection = { domain: Domain; coach: { name: string; intro: string }; items: CatalogueItem[] }

/** The advice rests on his settings, so the screen asks for them first when they were never saved. */
export async function getCatalogue(): Promise<ActionResult<{ settingsSaved: boolean; sections: CatalogueSection[] }>> {
    return runSignedIn(LOAD_FAILED, async ctx => {
        const [{ settings, saved }, { data: profile, error }, rows] = await Promise.all([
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
                // The newest one; the later row wins a tie.
                const mine = live
                    .filter(l => l.row.program_key === def.key)
                    .reduce<(typeof live)[number] | null>(
                        (newest, l) => (newest && l.row.created_at < newest.row.created_at ? newest : l), null,
                    )
                return [{ def, rec, active: mine ? { enrolmentId: mine.row.id } : null }]
            }),
        }))
        return { success: true, data: { settingsSaved: saved, sections } }
    })
}

export type ProgramStart = {
    def: ProgramDefinition
    bests: Record<string, BestGuess>
    replaces: { enrolmentId: string; name: string } | null
    oldBlock: { id: string; name: string; unlogged: number } | null
    /** He has never enrolled in any program, ended ones included. */
    firstProgram: boolean
    /** To preview the first session as the bar will load it. */
    loading: Loading
    /** The weekdays already picked for this kind of training. Null when they could not be read. */
    days: number[] | null
}

export async function getProgramStart(key: string, today: string): Promise<ActionResult<ProgramStart>> {
    return runSignedIn(LOAD_FAILED, async ctx => {
        const def = getProgram(key)
        if (!def) return fail(PROGRAM_NOT_FOUND)
        if (!isRealDate(today)) return fail('Invalid date')

        const since = `${addDays(today, -365)}T00:00:00.000Z`
        const loadSets = async (name: string, aliases: string[]) => {
            const { data, error } = await ctx.supabase
                .from('exercise_sets')
                .select('exercise_name, actual_reps, actual_weight_kg, logged_at')
                .eq('user_id', ctx.userId)
                .in('exercise_name', [name, ...aliases])
                .gte('logged_at', since)
                .order('logged_at', { ascending: false })
                .limit(1000)
            if (error) throw new Error(error.message)
            return data ?? []
        }
        const lifts = Object.entries(def.lifts)
        const [{ settings }, sets, enrolments, days, { data: block, error: blockError }] = await Promise.all([
            loadSettings(ctx),
            Promise.all(lifts.map(([, lift]) => loadSets(lift.name, lift.aliases))),
            loadEnrolments(ctx),
            readOrNull('the days', loadTrainDays(ctx)),
            ctx.supabase
                .from('mesocycles')
                .select('id, name')
                .eq('user_id', ctx.userId)
                .eq('is_active', true)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle(),
        ])
        if (blockError) throw new Error(blockError.message)
        const loading = loadingFrom(settings)
        const bests = Object.fromEntries(lifts.map(([key, lift], i) => [key, bestFiveRep(sets[i], lift, today, loading, key)]))
        const target = replaceable(withDefinitions(enrolments), def.domain)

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
                firstProgram: enrolments.length === 0,
                loading,
                days: days && days[def.domain],
            },
        }
    })
}

/** Only the inputs this program reads: its own lifts, and rowed pieces only for a rower. */
function cleanInputs(def: ProgramDefinition, inputs: StartInputs): StartInputs {
    return {
        bests: Object.fromEntries(Object.keys(def.lifts).map(k => [k, inputs.bests[k]])),
        rowed: needsRows(def) ? inputs.rowed.map(p => ({ meters: p.meters, seconds: p.seconds })) : [],
        ...(def.askTargetFiveK && inputs.targetFiveK != null ? { targetFiveK: inputs.targetFiveK } : {}),
    }
}

export async function enrol(input: {
    programKey: string
    inputs: StartInputs
    startedOn: string
    replaceEnrolmentId?: string | null
    closeBlockId: string | null
    /** The weekdays for this kind of training. Left out, the ones already picked stay. */
    days?: number[]
}): Promise<ActionResult<{ enrolmentId: string; blockError: string | null }>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const def = getProgram(input.programKey)
        if (!def) return fail(PROGRAM_NOT_FOUND)
        if (!isRealDate(input.startedOn)) return fail('Invalid start date')
        const problem = validateInputs(def, input.inputs ?? { bests: {}, rowed: [] })
        if (problem) return fail(problem)

        const days = input.days === undefined ? undefined : cleanDays(input.days)
        if (days === null) return fail(BAD_DAYS)

        const inputs = cleanInputs(def, input.inputs)
        const state = start(def, inputs)

        if (input.replaceEnrolmentId == null) {
            const active = (await loadEnrolments(ctx)).some(r => r.domain === def.domain && r.status === 'active')
            if (active) return dbFail('program already active')
        }

        // Before the program: if this fails nothing has started, and if the start fails they do no harm.
        if (days) {
            const daysProblem = await writeTrainDays(ctx, def.domain, days)
            if (daysProblem) return dbFail(daysProblem)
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
        // A move belongs to the old program or the old days. One left behind only puts a session on
        // another day, so this never turns a start into a failure.
        if (id || days) {
            try {
                const movesProblem = await clearTrainMoves(ctx, def.domain)
                if (movesProblem) throw new Error(movesProblem)
            } catch (e) {
                console.error('Train: could not clear the moves, carrying on:', e)
            }
        }
        if (error || !id) return dbFail(error?.message ?? 'no id returned')

        let blockError: string | null = null
        if (input.closeBlockId) {
            // The program is already saved: nothing thrown here may turn that into a failure.
            try {
                const closed = await closeMesocycle(input.closeBlockId)
                blockError = closed.success ? null : closed.error
            } catch (e) {
                console.error('Train: closing the old block threw:', e)
                blockError = 'The old block could not be closed.'
            }
        }
        refreshTrain()
        return { success: true, data: { enrolmentId: id, blockError } }
    })
}

export async function setEnrolmentStatus(
    id: string,
    status: 'active' | 'paused' | 'stopped',
): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        if (status !== 'active' && status !== 'paused' && status !== 'stopped') {
            return fail('Choose active, paused or stopped.')
        }
        // 1. Read with the revision.
        const live = await loadLiveEnrolment(ctx, id)
        if (!live.success) return live
        const row = live.data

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
        refreshTrain()
        return { success: true, data: null }
    })
}

export async function restartEnrolment(id: string, today: string): Promise<ActionResult<{ enrolmentId: string }>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        if (!isRealDate(today)) return fail('Invalid start date')
        const live = await loadLiveEnrolment(ctx, id)
        if (!live.success) return live
        const row = live.data
        if (await hasOpenSession(ctx, id)) return dbFail('session still open')

        const oldDef = getProgram(row.program_key, row.program_version)
        const newDef = getProgram(row.program_key)
        if (!oldDef || !newDef) return fail(PROGRAM_NOT_FOUND)
        // Worked out from the stored state, so the time off counts once. The new program has no last
        // session, so it is not counted again there.
        const { state } = applyTimeOff(oldDef, programStateSchema.parse(row.state), today)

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
        refreshTrain()
        return { success: true, data: { enrolmentId } }
    })
}

export async function acceptDrop(id: string, lift: string): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const live = await loadLiveEnrolment(ctx, id)
        if (!live.success) return live
        const row = live.data
        if (await hasOpenSession(ctx, id)) return dbFail('session still open')

        const def = getProgram(row.program_key, row.program_version)
        if (!def) return fail(PROGRAM_NOT_FOUND)
        // A state that cannot be read throws, which is a failure and not a missing offer.
        const state = programStateSchema.parse(row.state)
        if (!dropOffers(def, state).some(o => o.lift === lift)) {
            return fail('There is no weight drop on offer for that lift.')
        }

        const saved = await writeEnrolment(ctx, row, { state: applyDrop(def, state, lift) })
        if (!saved.ok) return saved.message === 'enrolment changed' ? fail(CHANGED) : dbFail(saved.message)
        refreshTrain()
        return { success: true, data: null }
    })
}

/** Back to the first session of the week he is on. Nothing he logged changes. */
export async function repeatTrainWeek(id: string): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const live = await loadLiveEnrolment(ctx, id)
        if (!live.success) return live
        const row = live.data
        if (await hasOpenSession(ctx, id)) return dbFail('session still open')

        const def = getProgram(row.program_key, row.program_version)
        if (!def) return fail(PROGRAM_NOT_FOUND)
        const state = programStateSchema.parse(row.state)
        if (!canRepeatWeek(def, state)) return fail('There is no week to repeat yet.')

        const saved = await writeEnrolment(ctx, row, { state: repeatWeek(def, state) })
        if (!saved.ok) return saved.message === 'enrolment changed' ? fail(CHANGED) : dbFail(saved.message)
        refreshTrain()
        return { success: true, data: null }
    })
}
