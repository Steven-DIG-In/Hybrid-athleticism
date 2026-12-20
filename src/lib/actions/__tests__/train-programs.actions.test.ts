/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revalidatePath } from 'next/cache'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'
import { getProgram } from '@/lib/train/catalogue'
import { applyTimeOff, restartInputs } from '@/lib/train/time-off'
import { prescribe, start } from '@/lib/train/runner'
import type { ProgramDefinition } from '@/lib/train/format'
import { runWalkProgram } from '@/lib/train/__tests__/fixtures/run-walk-program'

const { current, closeMesocycle } = vi.hoisted(() => ({
    current: { client: null as unknown },
    closeMesocycle: vi.fn(),
}))

const injected = vi.hoisted(() => ({ def: null as unknown }))
vi.mock('@/lib/train/catalogue', async orig => {
    const actual = await orig<typeof import('@/lib/train/catalogue')>()
    return {
        ...actual,
        getProgram: (key: string, version?: number) =>
            injected.def && key === 'run-walk-fixture' ? injected.def : actual.getProgram(key, version),
    }
})
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.client) }))
vi.mock('../block-retrospective.actions', () => ({ closeMesocycle }))

import {
    acceptDrop,
    enrol,
    getCatalogue,
    getProgramStart,
    getTrainSettings,
    hasActivePrograms,
    repeatTrainWeek,
    restartEnrolment,
    saveTrainDays,
    saveTrainSettings,
    setEnrolmentStatus,
} from '../train-programs.actions'

const madcow = getProgram('madcow-5x5') as ProgramDefinition
const pete = getProgram('pete-plan', 1) as ProgramDefinition
const TODAY = '2026-12-16'
const bests = { squat: 100, bench: 80, row: 70, press: 50, deadlift: 120 }
const madcowState = () => start(madcow, { bests, rowed: [] })
const peteInputs = { bests: {}, rowed: [{ meters: 10000, seconds: 2400 }] }
const peteState = () => start(pete, peteInputs)

/** Mimics train_enrol: the same checks, in the same order, on the same tables. */
const trainEnrol = (args: Record<string, any>, api: { userId: string | null; rows: (t: string) => any[] }) => {
    const rows = api.rows('program_enrolments')
    if (args.p_replace) {
        const old = rows.find(r => r.id === args.p_replace && r.user_id === api.userId && r.domain === args.p_domain)
        if (!old) throw new Error('enrolment not found')
        if (rows.some(r => r.domain === args.p_domain && r.status === 'active' && r.id !== old.id)) {
            throw new Error('program already active')
        }
        if (old.status !== 'active' && old.status !== 'paused') throw new Error('enrolment not active')
        if (api.rows('program_sessions').some(s => s.enrolment_id === old.id && !s.finished_at)) {
            throw new Error('session still open')
        }
        old.status = 'stopped'
        old.revision += 1
    } else if (rows.some(r => r.domain === args.p_domain && r.status === 'active')) {
        throw new Error('program already active')
    }
    const id = `en-${rows.length + 1}`
    rows.push({
        id, user_id: api.userId, program_key: args.p_program_key, program_version: args.p_program_version,
        domain: args.p_domain, status: 'active', inputs: args.p_inputs, state: args.p_state, revision: 0,
        started_on: args.p_started_on, created_at: `2026-12-16T10:00:0${rows.length}Z`,
    })
    return id
}

const enrolment = (over: Record<string, unknown> = {}) => ({
    id: 'e1', user_id: 'u1', program_key: 'madcow-5x5', program_version: 1, domain: 'strength',
    status: 'active', inputs: { bests, rowed: [] }, state: madcowState(), revision: 3,
    started_on: '2026-12-01', ended_at: null, created_at: '2026-12-01T08:00:00Z', ...over,
})
const openSession = { id: 'ps1', user_id: 'u1', enrolment_id: 'e1', finished_at: null }

let fake: FakeSupabase
/** `onFrom` runs when a table is first asked for, so a test can change a row between two steps. */
function setup(tables: Record<string, any[]> = {}, onFrom?: (table: string) => void, userId: string | null = 'u1') {
    fake = createFakeSupabase({ userId, tables, rpcs: { train_enrol: trainEnrol as never } })
    current.client = onFrom
        ? { ...fake.client, from: (t: string) => { onFrom(t); return fake.client.from(t) } }
        : fake.client
    return fake
}
const row = (id: string): any => fake.rows('program_enrolments').find(r => r.id === id)
const refreshed = () => vi.mocked(revalidatePath).mock.calls.map(c => c[0])

beforeEach(() => {
    vi.mocked(revalidatePath).mockClear()
    closeMesocycle.mockReset()
    closeMesocycle.mockResolvedValue({ success: true, data: { retrospectiveMesocycleId: 'm1' } })
})
afterEach(() => { vi.restoreAllMocks(); injected.def = null })

describe('not signed in', () => {
    it('every action returns an error and writes nothing', async () => {
        setup({}, undefined, null)
        const results = await Promise.all([
            getTrainSettings(),
            saveTrainSettings({ daysPerWeek: 3, levels: { strength: 'beginner', rower: 'beginner', run: 'intermediate' }, weightStepKg: 2.5 }),
            getCatalogue(),
            getProgramStart('madcow-5x5', TODAY),
            enrol({ programKey: 'madcow-5x5', inputs: { bests, rowed: [] }, startedOn: TODAY, replaceEnrolmentId: null, closeBlockId: null }),
            setEnrolmentStatus('e1', 'paused'),
            restartEnrolment('e1', TODAY),
            acceptDrop('e1', 'squat'),
            saveTrainDays('strength', [1]),
        ])
        for (const r of results) expect(r).toEqual({ success: false, error: 'Not authenticated' })
        expect(await hasActivePrograms()).toBeNull()
        expect(fake.writes).toEqual([])
        expect(fake.rpcCalls).toEqual([])
    })
})

const kit = {
    bars: [15, 20],
    plates: [{ kg: 1.25, count: 4 }, { kg: 2.5, count: 2 }, { kg: 5, count: 3 }, { kg: 10, count: 4 }, { kg: 20, count: 3 }],
    liftBars: { squat: 20, press: 15 },
}
const lv = { strength: 'beginner', rower: 'advanced', run: 'intermediate' } as const

describe('saved equipment', () => {
    it('saving without equipment keeps the stored one', async () => {
        setup({ train_settings: [{ user_id: 'u1', days_per_week: 3, levels: lv, weight_step_kg: 2.5, equipment: kit }] })
        await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5 })
        expect(fake.rows('train_settings')[0].equipment).toEqual(kit)
        expect(fake.rows('train_settings')[0].days_per_week).toBe(4)
    })
    it('saving null clears it; saving a kit stores it with every lift on a ticked bar', async () => {
        setup({ train_settings: [{ user_id: 'u1', days_per_week: 3, levels: lv, weight_step_kg: 2.5, equipment: kit }] })
        await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: null })
        expect(fake.rows('train_settings')[0].equipment).toBeNull()
        await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: { ...kit, bars: [15], liftBars: { squat: 20 } } })
        const saved = fake.rows('train_settings')[0].equipment
        expect(saved.liftBars.squat).toBe(15)
        expect(saved.liftBars.press).toBe(15)
        expect(Object.keys(saved.liftBars)).toEqual(expect.arrayContaining(['bench', 'row', 'deadlift']))
    })
    it('refuses a bad kit and writes nothing', async () => {
        setup()
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: { ...kit, bars: [] } })
        expect(r).toEqual({ success: false, error: 'Pick at least one bar.' })
        expect(fake.writes).toEqual([])
    })
    it('stores only the known fields of the equipment', async () => {
        setup()
        const dirty = { ...kit, extra: 'x', plates: kit.plates.map(p => ({ ...p, junk: 1 })) }
        await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: dirty as never })
        const stored = fake.rows('train_settings')[0].equipment
        expect(Object.keys(stored).sort()).toEqual(['bars', 'liftBars', 'plates'])
        expect(Object.keys(stored.plates[0]).sort()).toEqual(['count', 'kg'])
    })
    it('refuses a plate size listed twice and writes nothing', async () => {
        setup()
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: { ...kit, plates: [{ kg: 5, count: 2 }, { kg: 5, count: 2 }] } })
        expect(r).toEqual({ success: false, error: 'Each plate size once.' })
        expect(fake.writes).toEqual([])
    })
    it.each([0, '', false, 'x'])('refuses equipment of %j instead of skipping the check', async (bad) => {
        setup()
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: bad as never })
        expect(r.success).toBe(false)
        expect(fake.writes).toEqual([])
    })
    it('refuses a kit that is not a list before writing anything', async () => {
        setup()
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, kit: 'rower' as never })
        expect(r).toEqual({ success: false, error: 'The kit list must be a list.' })
        expect(fake.writes).toEqual([])
    })
    it('saving without a kit list never updates equipment_list', async () => {
        setup({ profiles: [{ id: 'u1', available_days: 5, equipment_list: ['rower'] }] })
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, equipment: kit })
        expect(r.success).toBe(true)
        expect(fake.wrote('profiles')).toBe(false)
        expect(fake.rows('profiles')[0].equipment_list).toEqual(['rower'])
    })
    it('writes the kit list, only ids offered', async () => {
        setup({ profiles: [{ id: 'u1', equipment_list: [] }] })
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, kit: ['barbell_rack', 'rower', 'nonsense'] })
        expect(r).toEqual({ success: true, data: null })
        expect(fake.rows('profiles')[0].equipment_list).toEqual(['barbell_rack', 'rower'])
    })
    it('a failed kit write says so, after the settings were saved', async () => {
        setup({ profiles: [{ id: 'u1', equipment_list: [] }] })
        vi.spyOn(console, 'error').mockImplementation(() => {})
        fake.failNext('profiles', 'update', { message: 'boom' })
        const r = await saveTrainSettings({ daysPerWeek: 4, levels: lv, weightStepKg: 2.5, kit: ['rower'] })
        expect(r).toEqual({ success: false, error: 'Your kit list was not saved. Try again.' })
        expect(fake.rows('train_settings')).toHaveLength(1)
    })
    it('start data rounds each best on its own lift bar with saved equipment', async () => {
        const row = (name: string) => ({
            id: name, user_id: 'u1', workout_id: 'w', exercise_name: name, set_number: 1, actual_reps: 5, actual_weight_kg: 78.9, logged_at: '2026-12-10T10:00:00Z',
        })
        // 5 kg and 20 kg plates only: totals are bar + 0, 10, 20, 40, 50, 60, so the bar decides the floor.
        const plain = { bars: [15, 20], plates: [{ kg: 5, count: 4 }, { kg: 20, count: 2 }], liftBars: { squat: 20, press: 15 } }
        setup({
            train_settings: [{ user_id: 'u1', days_per_week: 4, levels: lv, weight_step_kg: 2.5, equipment: plain }],
            exercise_sets: [row('Back Squat'), row('Overhead Press')],
        })
        const r = await getProgramStart('madcow-5x5', TODAY)
        expect(r.success && r.data.bests.squat.weight).toBe(70)
        expect(r.success && r.data.bests.press.weight).toBe(75)
    })
})

describe('settings', () => {
    it('unsaved: days from the profile, intermediate, 2.5 kg, saved false', async () => {
        setup({ profiles: [{ id: 'u1', available_days: 5 }] })
        expect(await getTrainSettings()).toEqual({
            success: true,
            data: {
                saved: false,
                kit: [],
                settings: { daysPerWeek: 5, levels: { strength: 'intermediate', rower: 'intermediate', run: 'intermediate' }, weightStepKg: 2.5, equipment: null },
            },
        })
    })
    it('unsaved with no profile days gives 4', async () => {
        setup({ profiles: [{ id: 'u1', available_days: null }] })
        const r = await getTrainSettings()
        expect(r.success && r.data.settings.daysPerWeek).toBe(4)
    })
    it('saved settings come back with saved true', async () => {
        setup({
            profiles: [{ id: 'u1', available_days: 5 }],
            train_settings: [{ user_id: 'u1', days_per_week: 3, levels: { strength: 'beginner' }, weight_step_kg: 1.25 }],
        })
        expect(await getTrainSettings()).toEqual({
            success: true,
            data: { saved: true, kit: [], settings: { daysPerWeek: 3, levels: { strength: 'beginner', rower: 'intermediate', run: 'intermediate' }, weightStepKg: 1.25, equipment: null } },
        })
    })
    it('returns the kit list from the profile', async () => {
        setup({ profiles: [{ id: 'u1', available_days: 5, equipment_list: ['barbell_rack', 'rower'] }] })
        const r = await getTrainSettings()
        expect(r.success && r.data.kit).toEqual(['barbell_rack', 'rower'])
    })
    it('a kit list that cannot be read comes back null (not empty) and does not fail the screen', async () => {
        // a saved settings row, so the kit is the only read of profiles
        setup({
            profiles: [{ id: 'u1', available_days: 5, equipment_list: ['rower'] }],
            train_settings: [{ user_id: 'u1', days_per_week: 3, levels: { strength: 'beginner' }, weight_step_kg: 1.25 }],
        })
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        fake.failNext('profiles', 'select', { message: 'boom' })
        const r = await getTrainSettings()
        expect(r.success && r.data.kit).toBeNull()
        expect(r.success && r.data.saved).toBe(true)
        expect(log).toHaveBeenCalled()
    })
    it('saving upserts train_settings and never writes to profiles', async () => {
        setup({ profiles: [{ id: 'u1', available_days: 5 }] })
        const r = await saveTrainSettings({ daysPerWeek: 3, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weightStepKg: 5 })
        expect(r).toEqual({ success: true, data: null })
        expect(fake.rows('train_settings')).toEqual([
            { id: expect.any(String), user_id: 'u1', days_per_week: 3, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weight_step_kg: 5 },
        ])
        expect(fake.wrote('profiles')).toBe(false)
        expect(revalidatePath).toHaveBeenCalledWith('/train')
        // saving again replaces the row rather than adding one
        await saveTrainSettings({ daysPerWeek: 2, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weightStepKg: 5 })
        expect(fake.rows('train_settings')).toHaveLength(1)
        expect(fake.rows('train_settings')[0].days_per_week).toBe(2)
    })
    it('refuses invalid settings with one sentence and writes nothing', async () => {
        setup()
        const r = await saveTrainSettings({ daysPerWeek: 9, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weightStepKg: 5 })
        expect(r).toEqual({ success: false, error: 'Days per week must be a whole number from 1 to 7.' })
        expect(fake.writes).toEqual([])
    })
    it('a failed save returns the plain sentence, not the database text', async () => {
        setup()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        fake.failNext('train_settings', 'upsert', { message: 'relation "train_settings" does not exist' })
        const r = await saveTrainSettings({ daysPerWeek: 3, levels: { strength: 'beginner', rower: 'advanced', run: 'intermediate' }, weightStepKg: 5 })
        expect(r).toEqual({ success: false, error: 'Could not save. Try again.' })
    })
})

const daysRow = (domain: string, days: number[], user_id = 'u1') => ({ id: `${user_id}-${domain}`, user_id, domain, days })
const moveRow = (domain: string, from_date: string, user_id = 'u1') =>
    ({ id: `${user_id}-${domain}-${from_date}`, user_id, domain, from_date, to_date: '2026-12-19' })
const savedMoves = () => fake.rows('train_day_moves').map(r => r.id)
const savedDays = () => fake.rows('train_days').map(r => [r.user_id, r.domain, r.days])

describe('saveTrainDays', () => {
    it('saves the days in order, and leaves the other kinds and other people alone', async () => {
        setup({ train_days: [daysRow('rower', [2]), daysRow('strength', [6], 'u2')] })
        expect(await saveTrainDays('strength', [5, 1, 3])).toEqual({ success: true, data: null })
        expect(savedDays()).toEqual([['u1', 'rower', [2]], ['u2', 'strength', [6]], ['u1', 'strength', [1, 3, 5]]])
        expect(refreshed()).toEqual(['/train', '/dashboard'])
    })
    it('changed days clear the moves of that kind of training only', async () => {
        const theirs = moveRow('strength', '2026-12-18', 'u2')
        const tables = {
            train_days: [daysRow('strength', [1, 3, 5])],
            train_day_moves: [moveRow('strength', '2026-12-18'), moveRow('strength', '2026-12-21'), moveRow('rower', '2026-12-18'), theirs],
        }
        setup(tables)
        expect((await saveTrainDays('strength', [1, 3])).success).toBe(true)
        expect(savedMoves()).toEqual(['u1-rower-2026-12-18', theirs.id])
    })
    it('the same days saved again keep the moves', async () => {
        setup({ train_days: [daysRow('strength', [1, 3, 5])], train_day_moves: [moveRow('strength', '2026-12-18')] })
        expect((await saveTrainDays('strength', [5, 3, 1])).success).toBe(true)
        expect(savedMoves()).toHaveLength(1)
    })
    it('if the moves cannot be cleared the days stay as they were, so that trying again clears them', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_days: [daysRow('strength', [1, 3, 5])], train_day_moves: [moveRow('strength', '2026-12-18')] })
        fake.failNext('train_day_moves', 'delete')
        expect(await saveTrainDays('strength', [1])).toEqual({ success: false, error: 'Could not save. Try again.' })
        expect(savedDays()).toEqual([['u1', 'strength', [1, 3, 5]]])
        expect((await saveTrainDays('strength', [1])).success).toBe(true)
        expect(savedMoves()).toEqual([])
    })
    it('a second save replaces the first, and none picked is kept as an empty list', async () => {
        setup({ train_days: [daysRow('strength', [1, 3, 5])] })
        await saveTrainDays('strength', [2])
        expect(savedDays()).toEqual([['u1', 'strength', [2]]])
        await saveTrainDays('strength', [])
        expect(savedDays()).toEqual([['u1', 'strength', []]])
    })
    it('refuses an unknown kind of training and bad days, and writes nothing', async () => {
        setup()
        expect(await saveTrainDays('yoga' as never, [1])).toEqual({ success: false, error: 'That kind of training was not found.' })
        expect(await saveTrainDays('strength', [0])).toEqual({ success: false, error: 'Choose days from Monday to Sunday.' })
        expect(fake.writes).toEqual([])
    })
    it('a failed save returns the plain sentence', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_days: [daysRow('strength', [1])] })
        fake.failNext('train_days', 'upsert')
        expect(await saveTrainDays('strength', [1])).toEqual({ success: false, error: 'Could not save. Try again.' })
        expect(revalidatePath).not.toHaveBeenCalled()
    })
    it('a save that fails after the moves were cleared refreshes the pages, because the dates have changed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_days: [daysRow('strength', [1, 3, 5])], train_day_moves: [moveRow('strength', '2026-12-18')] })
        fake.failNext('train_days', 'upsert')
        expect(await saveTrainDays('strength', [1])).toEqual({ success: false, error: 'Could not save. Try again.' })
        expect(savedMoves()).toEqual([])
        expect(refreshed()).toEqual(['/train', '/dashboard'])
    })
})

describe('what a failed read says', () => {
    it('screens that only read say it could not load; a save says it could not save', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ program_enrolments: [enrolment()] })
        const reads = [
            ['train_settings', () => getTrainSettings()],
            ['program_enrolments', () => getCatalogue()],
            ['mesocycles', () => getProgramStart('madcow-5x5', TODAY)],
        ] as const
        for (const [table, read] of reads) {
            fake.failNext(table, 'select')
            expect(await read()).toEqual({ success: false, error: 'Could not load. Try again.' })
        }
        fake.failNext('program_enrolments', 'select')
        expect(await setEnrolmentStatus('e1', 'paused')).toEqual({ success: false, error: 'Could not save. Try again.' })
    })
})

describe('getCatalogue', () => {
    const profile = { id: 'u1', available_days: 4, equipment_list: ['barbell_rack', 'rower'], session_duration_minutes: 60, goal_archetype: 'strength_focus' }
    it('returns both coaches with every program and a recommendation', async () => {
        setup({ profiles: [profile] })
        const r = await getCatalogue()
        expect(r.success).toBe(true)
        if (!r.success) return
        expect(r.data.sections.map(d => d.domain)).toEqual(['strength', 'rower', 'run'])
        expect(r.data.sections[0].coach.name).toBe('Strength coach')
        expect(r.data.sections[0].items[0].def.key).toBe('madcow-5x5')
        expect(r.data.sections[0].items[0].rec).toMatchObject({ programKey: 'madcow-5x5', verdict: 'recommended' })
        expect(r.data.sections[0].items[0].active).toBeNull()
        expect(r.data.sections[1].items.map(i => i.def.key)).toContain('pete-plan')
    })
    it('says whether the settings were ever saved, since the advice rests on them', async () => {
        setup({ profiles: [profile] })
        expect(await getCatalogue()).toMatchObject({ success: true, data: { settingsSaved: false } })
        setup({ profiles: [profile], train_settings: [{ user_id: 'u1', days_per_week: 4, levels: {}, weight_step_kg: 5 }] })
        expect(await getCatalogue()).toMatchObject({ success: true, data: { settingsSaved: true } })
    })
    it('with no equipment saved the program is not a fit', async () => {
        setup({ profiles: [{ ...profile, equipment_list: null, session_duration_minutes: null }] })
        const r = await getCatalogue()
        expect(r.success && r.data.sections[0].items[0].rec.verdict).toBe('not-now')
    })
    it('marks an active or paused program, and nothing else', async () => {
        setup({ profiles: [profile], program_enrolments: [enrolment(), enrolment({ id: 'e2', program_key: 'pete-plan', domain: 'rower', status: 'paused', state: peteState() })] })
        const r = await getCatalogue()
        expect(r.success && r.data.sections[0].items[0].active).toEqual({ enrolmentId: 'e1' })
        expect(r.success && r.data.sections[1].items.find(i => i.def.key === 'pete-plan')?.active).toEqual({ enrolmentId: 'e2' })
    })
    it('a stopped program is remembered; one started over is not', async () => {
        setup({ profiles: [profile], program_enrolments: [enrolment({ status: 'stopped', ended_at: 'x' })] })
        let r = await getCatalogue()
        expect(r.success && r.data.sections[0].items[0].rec.reasons).toContain('You stopped this one before.')
        setup({ profiles: [profile], program_enrolments: [
            enrolment({ status: 'stopped', ended_at: 'x' }),
            enrolment({ id: 'e2', created_at: '2026-12-10T08:00:00Z' }),
        ] })
        r = await getCatalogue()
        expect(r.success && r.data.sections[0].items[0].rec.reasons).not.toContain('You stopped this one before.')
    })
    it('leaves out an enrolment whose program is missing, and says so', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ profiles: [profile], program_enrolments: [enrolment({ id: 'e9', program_key: 'gone', status: 'stopped' })] })
        const r = await getCatalogue()
        expect(r.success).toBe(true)
        expect(spy).toHaveBeenCalled()
    })
})

describe('getProgramStart', () => {
    const sq = (name: string, reps: number, kg: number, day: string, id = `${name}${day}`) => ({
        id, user_id: 'u1', workout_id: 'w', exercise_name: name, set_number: 1, actual_reps: reps, actual_weight_kg: kg, logged_at: `${day}T10:00:00Z`,
    })
    it('guesses each lift from the last 28 days, using the saved step', async () => {
        setup({
            train_settings: [{ user_id: 'u1', days_per_week: 4, levels: {}, weight_step_kg: 5 }],
            exercise_sets: [
                sq('Back Squat', 8, 90, '2026-12-01'),
                sq('Back Squat (FSL)', 5, 200, '2026-12-01'),
                sq('Bench Press', 5, 80, '2026-10-01'),
                { ...sq('Back Squat', 5, 300, '2026-12-01', 'other'), user_id: 'someone-else' },
            ],
        })
        const r = await getProgramStart('madcow-5x5', TODAY)
        expect(r.success).toBe(true)
        if (!r.success) return
        expect(r.data.def.key).toBe('madcow-5x5')
        expect(r.data.bests.squat).toEqual({ weight: 95, older: null })
        expect(r.data.bests.bench).toEqual({ weight: null, older: { weight: 80, date: '2026-10-01' } })
        expect(r.data.bests.deadlift).toEqual({ weight: null, older: null })
        expect(r.data.replaces).toBeNull()
        expect(r.data.oldBlock).toBeNull()
        expect(r.data.loading).toEqual({ step: 5, min: 20 })
    })
    it('names the program it would replace, preferring the active one', async () => {
        setup({ program_enrolments: [enrolment({ id: 'p', status: 'paused' }), enrolment({ id: 'a' })] })
        const r = await getProgramStart('madcow-5x5', TODAY)
        expect(r.success && r.data.replaces).toEqual({ enrolmentId: 'a', name: madcow.name })
    })
    it('reports the active block and how many sessions closing it marks missed', async () => {
        setup({
            mesocycles: [{ id: 'm1', user_id: 'u1', name: 'Block 3', is_active: true }, { id: 'm0', user_id: 'u1', name: 'Old', is_active: false }],
            session_inventory: [
                { id: 'i1', user_id: 'u1', mesocycle_id: 'm1', status: 'pending' },
                { id: 'i2', user_id: 'u1', mesocycle_id: 'm1', status: 'pending' },
                { id: 'i3', user_id: 'u1', mesocycle_id: 'm1', status: 'completed' },
                { id: 'i4', user_id: 'u1', mesocycle_id: 'm0', status: 'pending' },
            ],
        })
        const r = await getProgramStart('pete-plan', TODAY)
        expect(r.success && r.data.oldBlock).toEqual({ id: 'm1', name: 'Block 3', unlogged: 2 })
    })
    it.each([
        ['never enrolled', [], true],
        ['someone else enrolled', [enrolment({ user_id: 'u2' })], true],
        ['one he stopped', [enrolment({ status: 'stopped' })], false],
        ['one of the other kind', [enrolment({ program_key: 'pete-plan', domain: 'rower', state: peteState() })], false],
    ])('says whether this is his first program: %s', async (_, program_enrolments, first) => {
        setup({ program_enrolments })
        const r = await getProgramStart('madcow-5x5', TODAY)
        expect(r.success && r.data.firstProgram).toBe(first)
    })
    it('gives the days already picked for its kind of training', async () => {
        setup({ train_days: [daysRow('strength', [1, 3, 5]), daysRow('rower', [2], 'u2')] })
        const days = async (key: string) => {
            const r = await getProgramStart(key, TODAY)
            return r.success && r.data.days
        }
        expect(await days('madcow-5x5')).toEqual([1, 3, 5])
        expect(await days('pete-plan')).toEqual([])
    })
    it('when the days cannot be read he can still start, with null and not an empty list', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_days: [daysRow('strength', [1, 3, 5])] })
        fake.failNext('train_days', 'select')
        const r = await getProgramStart('madcow-5x5', TODAY)
        expect(r.success && r.data.def.key).toBe('madcow-5x5')
        expect(r.success && r.data.days).toBeNull()
        expect(log).toHaveBeenCalledTimes(1)
    })
    it('an unknown program is not found', async () => {
        setup()
        expect(await getProgramStart('nope', TODAY)).toEqual({ success: false, error: 'That program was not found.' })
    })
})

describe('enrol', () => {
    const input = (over: Record<string, unknown> = {}) => ({
        programKey: 'madcow-5x5', inputs: { bests, rowed: [] }, startedOn: TODAY, replaceEnrolmentId: null, closeBlockId: null, ...over,
    })
    it('calls train_enrol with the state from start(), ignoring any state the client sends', async () => {
        setup()
        const r = await enrol({ ...input(), state: { cursor: 99 } } as never)
        expect(r).toEqual({ success: true, data: { enrolmentId: 'en-1', blockError: null } })
        expect(fake.rpcCalls).toHaveLength(1)
        expect(fake.rpcCalls[0].name).toBe('train_enrol')
        expect(fake.rpcCalls[0].args).toEqual({
            p_program_key: 'madcow-5x5', p_program_version: madcow.version, p_domain: 'strength',
            p_inputs: { bests, rowed: [] }, p_state: madcowState(), p_started_on: TODAY, p_replace: undefined,
        })
        expect(refreshed()).toEqual(['/train', '/dashboard'])
    })
    it('saves the days it is given before the program starts', async () => {
        const order: string[] = []
        setup()
        const { from, rpc } = fake.client
        current.client = {
            ...fake.client,
            from: (t: string) => { order.push(t); return from(t) },
            rpc: (name: string, args: Record<string, unknown>) => { order.push(name); return rpc(name, args) },
        }
        expect((await enrol(input({ days: [5, 1] }))).success).toBe(true)
        expect(savedDays()).toEqual([['u1', 'strength', [1, 5]]])
        expect(order.slice(-3)).toEqual(['train_days', 'train_enrol', 'train_day_moves'])
    })
    it('a new program clears the moves of its kind of training', async () => {
        setup({ train_day_moves: [moveRow('strength', '2026-12-18'), moveRow('rower', '2026-12-18')] })
        expect((await enrol(input())).success).toBe(true)
        expect(savedMoves()).toEqual(['u1-rower-2026-12-18'])
    })
    it('a start that fails leaves the moves, unless the days they belong to have changed', async () => {
        const tables = {
            program_enrolments: [enrolment()], program_sessions: [openSession], train_day_moves: [moveRow('strength', '2026-12-18')],
        }
        setup(tables)
        expect((await enrol(input({ replaceEnrolmentId: 'e1' }))).success).toBe(false)
        expect(savedMoves()).toHaveLength(1)
        setup(tables)
        expect((await enrol(input({ replaceEnrolmentId: 'e1', days: [2] }))).success).toBe(false)
        expect(savedMoves()).toEqual([])
    })
    it('moves that cannot be cleared are logged, and the program has still started', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ train_day_moves: [moveRow('strength', '2026-12-18')] })
        fake.failNext('train_day_moves', 'delete')
        const started = { success: true, data: { enrolmentId: 'en-1', blockError: null } }
        expect(await enrol(input())).toEqual(started)
        expect(log).toHaveBeenCalledTimes(1)

        setup({}, table => { if (table === 'train_day_moves') throw new Error('offline') })
        expect(await enrol(input())).toEqual(started)
        expect(log).toHaveBeenCalledTimes(2)
    })
    it('without days it leaves the ones already picked', async () => {
        setup({ train_days: [daysRow('strength', [2])] })
        expect((await enrol(input())).success).toBe(true)
        expect(savedDays()).toEqual([['u1', 'strength', [2]]])
        expect(fake.wrote('train_days')).toBe(false)
    })
    it('if the days cannot be saved nothing is started, and the error is shown', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup()
        fake.failNext('train_days', 'upsert')
        expect(await enrol(input({ days: [1], closeBlockId: 'm1' }))).toEqual({ success: false, error: 'Could not save. Try again.' })
        expect(fake.rpcCalls).toEqual([])
        expect(closeMesocycle).not.toHaveBeenCalled()
    })
    it('bad days are refused before anything is saved', async () => {
        setup()
        expect(await enrol(input({ days: [8] }))).toEqual({ success: false, error: 'Choose days from Monday to Sunday.' })
        expect(fake.writes).toEqual([])
        expect(fake.rpcCalls).toEqual([])
    })
    it('a program that is already active is refused before the days are saved', async () => {
        setup({ program_enrolments: [enrolment()] })
        expect((await enrol(input({ days: [1] }))).success).toBe(false)
        expect(fake.writes).toEqual([])
    })
    it('if the start then fails the days stay picked', async () => {
        setup({ program_enrolments: [enrolment()], program_sessions: [openSession] })
        expect(await enrol(input({ days: [1], replaceEnrolmentId: 'e1' })))
            .toEqual({ success: false, error: 'Finish or discard your open session first.' })
        expect(savedDays()).toEqual([['u1', 'strength', [1]]])
    })
    it('saves only the inputs the program uses', async () => {
        setup()
        await enrol(input({ inputs: { bests: { ...bests, curl: 40 }, rowed: [{ meters: 5000, seconds: 1200 }] } }))
        expect(fake.rpcCalls[0].args.p_inputs).toEqual({ bests, rowed: [] })
    })
    it('a rower enrolment saves its rowed pieces', async () => {
        setup()
        const r = await enrol({ ...input({ programKey: 'pete-plan', inputs: peteInputs }) })
        expect(r.success).toBe(true)
        expect(fake.rpcCalls[0].args.p_inputs).toEqual(peteInputs)
        expect(fake.rpcCalls[0].args.p_state).toEqual(peteState())
    })
    it('Concept2 starts with no rows, and saves none', async () => {
        setup()
        const r = await enrol(input({ programKey: 'concept2-2k-12-week', inputs: { bests: {}, rowed: [] } }))
        expect(r.success).toBe(true)
        expect(fake.rpcCalls[0].args.p_inputs).toEqual({ bests: {}, rowed: [] })
        expect(fake.rpcCalls[0].args.p_state).toMatchObject({ cursor: 0 })
    })
    it('refuses an unknown program, a bad date, and bad inputs before any call', async () => {
        setup()
        expect(await enrol(input({ programKey: 'nope' }))).toEqual({ success: false, error: 'That program was not found.' })
        expect(await enrol(input({ startedOn: '2026-02-30' }))).toEqual({ success: false, error: 'Invalid start date' })
        expect(await enrol(input({ inputs: { bests: { ...bests, squat: 5 }, rowed: [] } }))).toEqual({
            success: false, error: 'Enter the most you can lift for 5 reps on Back Squat, between 20 and 500 kg.',
        })
        expect(fake.rpcCalls).toEqual([])
    })
    it('refuses rows of the wrong type with a sentence', async () => {
        setup()
        expect(await enrol(input({ programKey: 'pete-plan', inputs: { bests: {}, rowed: 'ab' } }))).toEqual({
            success: false, error: 'Enter between 1 and 3 recent rows.',
        })
        expect(fake.rpcCalls).toEqual([])
    })
    it('refuses when a program is active in the domain and no replacement was named', async () => {
        setup({ program_enrolments: [enrolment({ id: 'old', program_key: 'other', status: 'active' })] })
        const r = await enrol(input())
        expect(r).toEqual({ success: false, error: 'You already have an active program for this. Reload and try again.' })
        expect(fake.rpcCalls).toEqual([])
    })
    it('replaces the named program in the same call', async () => {
        setup({ program_enrolments: [enrolment({ id: 'old' })] })
        const r = await enrol(input({ replaceEnrolmentId: 'old' }))
        expect(r.success).toBe(true)
        expect(fake.rpcCalls[0].args.p_replace).toBe('old')
        expect(row('old')).toMatchObject({ status: 'stopped', revision: 4 })
    })
    it('shows the plain text when the database refuses the replacement', async () => {
        setup({ program_enrolments: [enrolment({ id: 'old' })], program_sessions: [{ ...openSession, enrolment_id: 'old' }] })
        const r = await enrol(input({ replaceEnrolmentId: 'old' }))
        expect(r).toEqual({ success: false, error: 'Finish or discard your open session first.' })
        expect(row('old').status).toBe('active')
        expect(closeMesocycle).not.toHaveBeenCalled()
    })
    it('closes the old block after enrolling', async () => {
        setup()
        const order: string[] = []
        closeMesocycle.mockImplementation(async () => {
            order.push(`close after ${fake.rpcCalls.length} rpc`)
            return { success: true, data: { retrospectiveMesocycleId: 'm1' } }
        })
        const r = await enrol(input({ closeBlockId: 'm1' }))
        expect(r).toEqual({ success: true, data: { enrolmentId: 'en-1', blockError: null } })
        expect(closeMesocycle).toHaveBeenCalledWith('m1')
        expect(order).toEqual(['close after 1 rpc'])
    })
    it('if closing the block fails the enrolment stands and blockError says why', async () => {
        setup()
        closeMesocycle.mockResolvedValue({ success: false, error: 'Block not found' })
        const r = await enrol(input({ closeBlockId: 'm1' }))
        expect(r).toEqual({ success: true, data: { enrolmentId: 'en-1', blockError: 'Block not found' } })
        expect(fake.rows('program_enrolments')).toHaveLength(1)
        expect(refreshed()).toEqual(['/train', '/dashboard'])
    })
    it('a throw from closeMesocycle leaves the enrolment standing and gives a plain blockError', async () => {
        setup()
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
        closeMesocycle.mockRejectedValue(new Error('boom'))
        const r = await enrol(input({ closeBlockId: 'm1' }))
        expect(r).toEqual({
            success: true,
            data: { enrolmentId: 'en-1', blockError: 'The old block could not be closed.' },
        })
        expect(fake.rows('program_enrolments')).toHaveLength(1)
        expect(refreshed()).toEqual(['/train', '/dashboard'])
        expect(spy).toHaveBeenCalled()
    })
    it('treats a missing replaceEnrolmentId like null', async () => {
        setup({ program_enrolments: [enrolment({ id: 'old', program_key: 'other' })] })
        const r = await enrol(input({ replaceEnrolmentId: undefined }))
        expect(r).toEqual({ success: false, error: 'You already have an active program for this. Reload and try again.' })
        expect(fake.rpcCalls).toEqual([])
    })
    it('does not close the block when enrolling fails', async () => {
        setup({ program_enrolments: [enrolment({ id: 'old' })] })
        await enrol(input({ closeBlockId: 'm1' }))
        expect(closeMesocycle).not.toHaveBeenCalled()
    })
})

describe('setEnrolmentStatus', () => {
    it('pauses: one filtered update that bumps the revision', async () => {
        setup({ program_enrolments: [enrolment()] })
        expect(await setEnrolmentStatus('e1', 'paused')).toEqual({ success: true, data: null })
        expect(row('e1')).toMatchObject({ status: 'paused', revision: 4, ended_at: null })
        expect(fake.writes.filter(w => w.op === 'update')).toEqual([
            { table: 'program_enrolments', op: 'update', payload: { status: 'paused', revision: 4 } },
        ])
        expect(revalidatePath).toHaveBeenCalledWith('/train')
    })
    it('stops: sets ended_at', async () => {
        setup({ program_enrolments: [enrolment()] })
        await setEnrolmentStatus('e1', 'stopped')
        expect(row('e1')).toMatchObject({ status: 'stopped', revision: 4 })
        expect(typeof row('e1').ended_at).toBe('string')
    })
    it('refuses pause and stop while a session is open, and writes nothing', async () => {
        setup({ program_enrolments: [enrolment()], program_sessions: [openSession] })
        for (const s of ['paused', 'stopped'] as const) {
            expect(await setEnrolmentStatus('e1', s)).toEqual({ success: false, error: 'Finish or discard your open session first.' })
        }
        expect(fake.writes).toEqual([])
    })
    it('a finished session does not block', async () => {
        setup({ program_enrolments: [enrolment()], program_sessions: [{ ...openSession, finished_at: '2026-12-10T10:00:00Z' }] })
        expect((await setEnrolmentStatus('e1', 'paused')).success).toBe(true)
    })
    it('resumes a paused program', async () => {
        setup({ program_enrolments: [enrolment({ status: 'paused' })] })
        expect((await setEnrolmentStatus('e1', 'active')).success).toBe(true)
        expect(row('e1')).toMatchObject({ status: 'active', revision: 4 })
    })
    it('refuses to resume when another program in the domain is active', async () => {
        setup({ program_enrolments: [enrolment({ status: 'paused' }), enrolment({ id: 'e2', program_key: 'other' })] })
        expect(await setEnrolmentStatus('e1', 'active')).toEqual({ success: false, error: 'Pause or stop your other program first.' })
        expect(row('e1').status).toBe('paused')
    })
    it('maps the database unique violation on resume to the same sentence', async () => {
        setup({ program_enrolments: [enrolment({ status: 'paused' })] })
        fake.failNext('program_enrolments', 'update', { message: 'duplicate key value', code: '23505' })
        expect(await setEnrolmentStatus('e1', 'active')).toEqual({ success: false, error: 'Pause or stop your other program first.' })
    })
    it('a stopped program cannot be resumed or changed', async () => {
        setup({ program_enrolments: [enrolment({ status: 'stopped', ended_at: 'x' })] })
        for (const s of ['active', 'paused', 'stopped'] as const) {
            expect(await setEnrolmentStatus('e1', s)).toEqual({ success: false, error: 'That program has ended. Start it again from the catalogue.' })
        }
        expect(fake.writes).toEqual([])
    })
    it('refuses any status but active, paused or stopped before reading a row', async () => {
        setup({ program_enrolments: [enrolment()] })
        for (const s of ['finished', 'bogus']) {
            expect(await setEnrolmentStatus('e1', s as never)).toEqual({ success: false, error: 'Choose active, paused or stopped.' })
        }
        expect(row('e1')).toMatchObject({ status: 'active', revision: 3, ended_at: null })
        expect(fake.writes).toEqual([])
    })
    it('only touches the signed-in user\'s enrolment', async () => {
        setup({ program_enrolments: [enrolment({ user_id: 'someone-else' })] })
        expect(await setEnrolmentStatus('e1', 'paused')).toEqual({ success: false, error: 'That program was not found.' })
    })
    it('refuses when the row changed after it was read (revision first, open-session check second, update third)', async () => {
        const order: string[] = []
        setup({ program_enrolments: [enrolment()] }, table => {
            order.push(table)
            if (table === 'program_sessions') row('e1').revision = 4 // another screen saved in between
        })
        expect(await setEnrolmentStatus('e1', 'paused')).toEqual({
            success: false, error: 'Your program changed on another screen. Reload and try again.',
        })
        expect(row('e1')).toMatchObject({ status: 'active', revision: 4 })
        expect(order.slice(0, 3)).toEqual(['program_enrolments', 'program_sessions', 'program_enrolments'])
        expect(revalidatePath).not.toHaveBeenCalled()
    })
})

describe('restartEnrolment', () => {
    it('replaces the old enrolment in one train_enrol call, at 0.9 of next weights', async () => {
        const state = madcowState()
        setup({ program_enrolments: [enrolment({ state })] })
        const r = await restartEnrolment('e1', TODAY)
        expect(r).toEqual({ success: true, data: { enrolmentId: 'en-2' } })
        const expectedInputs = restartInputs(madcow, state, 0.9)
        expect(fake.rpcCalls).toHaveLength(1)
        expect(fake.rpcCalls[0].args).toEqual({
            p_program_key: 'madcow-5x5', p_program_version: madcow.version, p_domain: 'strength',
            p_inputs: expectedInputs, p_state: start(madcow, expectedInputs), p_started_on: TODAY, p_replace: 'e1',
        })
        expect(row('e1').status).toBe('stopped')
        expect(row('en-2')).toMatchObject({ status: 'active', inputs: expectedInputs })
    })
    it('a rower away for three weeks starts over from the slowed rows, slowed once', async () => {
        const state = { ...peteState(), cursor: 3, paces: { 'w1-speed': 110 }, lastSessionOn: '2026-11-24' }
        setup({
            program_enrolments: [enrolment({ program_key: 'pete-plan', domain: 'rower', inputs: peteInputs, state })],
        })
        expect((await restartEnrolment('e1', TODAY)).success).toBe(true)
        const slowed = applyTimeOff(pete, state, TODAY).state.rowed
        expect(slowed[0].seconds).toBe(2460) // 3 s per 500 m over 10 km
        const saved = row('en-2').state
        expect(saved).toEqual(start(pete, { bests: {}, rowed: slowed }))
        const first = prescribe(pete, saved, { variant: 'full', loading: { step: 2.5, min: 20 } })
        expect(first.items[0]).toMatchObject({ targetPace: 123 })
        expect(applyTimeOff(pete, saved, TODAY).reason).toBeNull()
    })
    it('lifting is the same however long he was away', async () => {
        const state = { ...madcowState(), lastSessionOn: '2026-11-01' }
        setup({ program_enrolments: [enrolment({ state })] })
        expect((await restartEnrolment('e1', TODAY)).success).toBe(true)
        expect(row('en-2').inputs).toEqual(restartInputs(madcow, state, 0.9))
    })
    it('works on a paused program', async () => {
        setup({ program_enrolments: [enrolment({ status: 'paused' })] })
        expect((await restartEnrolment('e1', TODAY)).success).toBe(true)
    })
    it('is refused while a session is open, with no call', async () => {
        setup({ program_enrolments: [enrolment()], program_sessions: [openSession] })
        expect(await restartEnrolment('e1', TODAY)).toEqual({ success: false, error: 'Finish or discard your open session first.' })
        expect(fake.rpcCalls).toEqual([])
    })
    it('is refused for a stopped program and a bad date', async () => {
        setup({ program_enrolments: [enrolment({ status: 'stopped' })] })
        expect(await restartEnrolment('e1', TODAY)).toEqual({ success: false, error: 'That program has ended. Start it again from the catalogue.' })
        setup({ program_enrolments: [enrolment()] })
        expect(await restartEnrolment('e1', 'yesterday')).toEqual({ success: false, error: 'Invalid start date' })
        expect(fake.rpcCalls).toEqual([])
    })
})

describe('acceptDrop', () => {
    const missed = () => {
        const s = madcowState()
        s.lifts.squat.misses = 3
        return s
    }
    it('drops the lift, saving the new state and bumping the revision', async () => {
        const s = missed()
        setup({ program_enrolments: [enrolment({ state: s })] })
        expect(await acceptDrop('e1', 'squat')).toEqual({ success: true, data: null })
        const saved = row('e1')
        expect(saved.revision).toBe(4)
        expect(saved.state.lifts.squat).toMatchObject({ misses: 0, current: saved.state.lifts.squat.next })
        expect(saved.state.lifts.squat.next).toBeCloseTo(s.lifts.squat.next * 0.8, 5)
        expect(saved.state.lifts.bench).toEqual(s.lifts.bench)
        expect(revalidatePath).toHaveBeenCalledWith('/train')
    })
    it('refuses a lift with no drop on offer', async () => {
        setup({ program_enrolments: [enrolment()] })
        const r = await acceptDrop('e1', 'squat')
        expect(r).toEqual({ success: false, error: 'There is no weight drop on offer for that lift.' })
        expect(fake.writes).toEqual([])
    })
    it('a stored state that cannot be read is an error, not a missing offer', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ program_enrolments: [enrolment({ state: { lifts: 'broken' } })] })
        expect(await acceptDrop('e1', 'squat')).toEqual({ success: false, error: 'Could not save. Try again.' })
        expect(logged).toHaveBeenCalled()
        expect(fake.writes).toEqual([])
    })
    it('refuses while a session is open', async () => {
        setup({ program_enrolments: [enrolment({ state: missed() })], program_sessions: [openSession] })
        expect(await acceptDrop('e1', 'squat')).toEqual({ success: false, error: 'Finish or discard your open session first.' })
        expect(fake.writes).toEqual([])
    })
    it('refuses when the row changed after it was read', async () => {
        const order: string[] = []
        setup({ program_enrolments: [enrolment({ state: missed() })] }, table => {
            order.push(table)
            if (table === 'program_sessions') row('e1').revision = 4
        })
        expect(await acceptDrop('e1', 'squat')).toEqual({
            success: false, error: 'Your program changed on another screen. Reload and try again.',
        })
        expect(row('e1').state.lifts.squat.misses).toBe(3)
        expect(order.slice(0, 3)).toEqual(['program_enrolments', 'program_sessions', 'program_enrolments'])
    })
    it('refuses an ended program', async () => {
        setup({ program_enrolments: [enrolment({ state: missed(), status: 'stopped' })] })
        expect((await acceptDrop('e1', 'squat')).success).toBe(false)
        expect(fake.writes).toEqual([])
    })
})

describe('repeatTrainWeek', () => {
    const sessions = [1, 2].flatMap(week =>
        [1, 2, 3].map(n => ({ ...runWalkProgram.sessions[0], key: `w${week}-r${n}`, name: `W${week} R${n}`, week })))
    const rep = { ...runWalkProgram, weeks: 2, sessions, optional: [], extraByWeek: undefined, repeatWeek: true } as ProgramDefinition
    const runState = (cursor: number) => ({ ...start(rep, { bests: {}, rowed: [] }), cursor })
    const runRow = (over: Record<string, unknown> = {}) =>
        enrolment({ program_key: 'run-walk-fixture', program_version: 1, domain: 'run', state: runState(4), ...over })
    const spy = () => { injected.def = rep }

    it('sets the cursor back, filtered on the revision it read, and raises it', async () => {
        spy()
        setup({ program_enrolments: [runRow()] })
        expect(await repeatTrainWeek('e1')).toEqual({ success: true, data: null })
        expect(row('e1').revision).toBe(4)
        expect(row('e1').state.cursor).toBe(3)
        const w = fake.writes.find(x => x.table === 'program_enrolments') as any
        expect(JSON.stringify(w)).toContain('revision')
        expect(revalidatePath).toHaveBeenCalledWith('/train')
    })
    it('refuses while a session is open', async () => {
        spy()
        setup({ program_enrolments: [runRow()], program_sessions: [openSession] })
        expect(await repeatTrainWeek('e1')).toEqual({ success: false, error: 'Finish or discard your open session first.' })
        expect(fake.writes).toEqual([])
    })
    it('refuses when the row changed after it was read', async () => {
        spy()
        setup({ program_enrolments: [runRow()] }, table => {
            if (table === 'program_sessions') row('e1').revision = 4
        })
        expect(await repeatTrainWeek('e1')).toEqual({
            success: false, error: 'Your program changed on another screen. Reload and try again.',
        })
        expect(row('e1').state.cursor).toBe(4)
    })
    it('says so when there is no week to repeat', async () => {
        spy()
        setup({ program_enrolments: [runRow({ state: runState(0) })] })
        expect(await repeatTrainWeek('e1')).toEqual({ success: false, error: 'There is no week to repeat yet.' })
        expect(fake.writes).toEqual([])
    })
    it('refuses a program that does not allow it', async () => {
        setup({ program_enrolments: [enrolment()] })
        expect(await repeatTrainWeek('e1')).toEqual({ success: false, error: 'There is no week to repeat yet.' })
        expect(fake.writes).toEqual([])
    })
})

describe('what the dashboard shows is read again', () => {
    it.each([
        ['settings', () => saveTrainSettings({ daysPerWeek: 3, levels: { strength: 'beginner', rower: 'beginner', run: 'intermediate' }, weightStepKg: 5 })],
        ['status', () => setEnrolmentStatus('e1', 'paused')],
        ['restart', () => restartEnrolment('e1', TODAY)],
        ['drop', () => acceptDrop('e1', 'squat')],
    ])('after a change of %s', async (_, action) => {
        const state = madcowState()
        state.lifts.squat.misses = 3
        setup({ program_enrolments: [enrolment({ state })] })
        expect((await action()).success).toBe(true)
        expect(refreshed()).toEqual(['/train', '/dashboard'])
    })
})

describe('hasActivePrograms', () => {
    it.each([
        ['none', [], false],
        ['an active one', [enrolment({ status: 'stopped' }), enrolment({ id: 'e2' })], true],
        ['a paused or stopped one', [enrolment({ status: 'paused' }), enrolment({ id: 'e2', status: 'stopped' })], false],
        ['someone else\'s', [enrolment({ user_id: 'u2' })], false],
    ])('%s', async (_, program_enrolments, answer) => {
        setup({ program_enrolments })
        expect(await hasActivePrograms()).toBe(answer)
    })
    it('is null when it cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setup({ program_enrolments: [enrolment()] })
        fake.failNext('program_enrolments', 'select')
        expect(await hasActivePrograms()).toBeNull()
    })
})
