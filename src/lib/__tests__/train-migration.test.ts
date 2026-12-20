import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guards the text of migration 029, which runs against a live athlete's data.
 * It can only prove what the file says. Behaviour was proven on a scratch Postgres.
 */

const root = process.cwd()
const sql = readFileSync(join(root, 'supabase/migrations/029_train_section.sql'), 'utf8')
const types = readFileSync(join(root, 'src/lib/types/database.types.ts'), 'utf8')

const TABLES = ['train_settings', 'program_enrolments', 'program_sessions']
const FUNCTIONS = ['train_enrol', 'train_start_session', 'train_save_result']

function functionText(name: string): string {
    const start = sql.indexOf(`CREATE FUNCTION public.${name}(`)
    expect(start, `function ${name}`).toBeGreaterThan(-1)
    return sql.slice(start, sql.indexOf('\n$$;', start))
}

describe('migration 029: safety', () => {
    it('never removes data or tables', () => {
        expect(sql).not.toMatch(/drop\s+table/i)
        expect(sql).not.toMatch(/delete\s+from/i)
        expect(sql).not.toMatch(/truncate/i)
    })

    it('never runs with the owner\'s rights', () => {
        expect(sql).not.toMatch(/security\s+definer/i)
    })

    it('changes no existing row: every UPDATE is inside a function', () => {
        const outside = FUNCTIONS.reduce((rest, name) => rest.replace(functionText(name), ''), sql)
        expect(outside).not.toMatch(/^\s*(update|insert)\s/im)
    })
})

describe('migration 029: header', () => {
    it('says the file must be applied as one transaction', () => {
        expect(sql.slice(0, sql.indexOf('CREATE TABLE'))).toMatch(/one transaction/i)
    })
})

describe('migration 029: row security', () => {
    it.each(TABLES)('%s is owner only and closed to anon', table => {
        expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`)
        expect(sql).toMatch(new RegExp(
            `CREATE POLICY [^;]*ON public\\.${table}[^;]*` +
            'USING \\(auth\\.uid\\(\\) = user_id\\)\\s+WITH CHECK \\(auth\\.uid\\(\\) = user_id\\);',
        ))
        expect(sql).toContain(`REVOKE ALL ON public.${table} FROM anon;`)
    })
})

describe('migration 029: functions', () => {
    it.each(FUNCTIONS)('%s runs as the caller, checks who that is, and is for signed-in users only', name => {
        const text = functionText(name)
        expect(text).toContain('SECURITY INVOKER')
        expect(text).toContain('SET search_path = public')
        expect(text).toContain("RAISE EXCEPTION 'not authenticated'")
        expect(sql).toMatch(new RegExp(`REVOKE EXECUTE ON FUNCTION public\\.${name}\\([^)]*\\)\\s+FROM public, anon;`))
        expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\([^)]*\\)\\s+TO authenticated;`))
    })

    it('never takes the user from JSON', () => {
        expect(sql).not.toMatch(/->>?\s*'user_id'/)
    })

    it('writes only the execution columns of a set, as migration 026 allows', () => {
        const update = functionText('train_save_result').match(/UPDATE public\.exercise_sets[\s\S]*?FROM /)?.[0] ?? ''
        const written = [...update.matchAll(/(\w+)\s+=/g)].map(m => m[1])
        expect(written).toEqual(['actual_reps', 'actual_weight_kg', 'logged_at'])
    })

    it('raises the revision when a session starts, so a change read before the start cannot land', () => {
        expect(functionText('train_start_session')).toMatch(
            /UPDATE public\.program_enrolments\s+SET revision = revision \+ 1\s+WHERE id = p_enrolment_id AND user_id = v_user_id;/,
        )
    })

    it('raises the revision of a program it replaces, so a change read before that cannot land', () => {
        expect(functionText('train_enrol')).toMatch(
            /SET status = 'stopped', ended_at = now\(\), revision = revision \+ 1\s+WHERE id = p_replace AND user_id = v_user_id;/,
        )
    })

    it('calls a finish a repeat only when the session itself was saved', () => {
        const text = functionText('train_save_result')
        expect(text).toMatch(/IF v_session\.finished_at IS NOT NULL THEN\s+RETURN;/)
        expect(text.match(/\bRETURN;/g)).toHaveLength(1)
    })

    it('refuses a correction once the program state has changed since that session', () => {
        expect(functionText('train_save_result')).toMatch(
            /v_enrolment_state IS DISTINCT FROM v_session\.state_after THEN\s+RAISE EXCEPTION 'session not correctable'/,
        )
    })

    it('corrects the minutes of a row, and nothing else about when a session was done', () => {
        const text = functionText('train_save_result')
        const updates = [...text.matchAll(/UPDATE public\.workouts\s+SET ([\s\S]*?)WHERE/g)].map(m => m[1])
        expect(updates).toHaveLength(2)
        expect(updates[0]).toContain("completed_date = (p_completion ->> 'completed_date')::date")
        expect(updates[1].trim()).toBe(
            "actual_duration_minutes = round((v_cardio ->> 'duration_minutes')::numeric)::int",
        )
        expect(text).toMatch(/ELSIF v_cardio IS NOT NULL THEN\s+(--[^\n]*\s+)*UPDATE public\.workouts/)
    })

    it('raises the plain errors the app matches on', () => {
        for (const message of [
            'enrolment not found', 'enrolment not active', 'enrolment changed', 'session not found',
            'session not correctable', 'program already active', 'session still open',
        ]) {
            expect(sql).toContain(`RAISE EXCEPTION '${message}'`)
        }
    })
})

describe('migration 029: workouts', () => {
    it('gives a train row the same freedom from blocks as a blank one, under the same names', () => {
        expect(sql).toContain("CHECK (source IN ('programmed', 'blank', 'train'))")
        expect(sql).toContain("CHECK (source IN ('blank', 'train') OR microcycle_id IS NOT NULL)")
        expect(sql).toMatch(
            /CHECK \(source NOT IN \('blank', 'train'\)\s+OR \(microcycle_id IS NULL AND session_inventory_id IS NULL\)\)/,
        )
        for (const name of [
            'workouts_source_check', 'workouts_programmed_has_microcycle', 'workouts_blank_has_no_block_link',
        ]) {
            expect(sql).toContain(`DROP CONSTRAINT ${name}`)
            expect(sql).toContain(`ADD CONSTRAINT ${name}`)
        }
    })

    it('allows one open Train session and one active program per domain', () => {
        expect(sql).toMatch(/UNIQUE INDEX \w+\s+ON public\.workouts \(user_id\)\s+WHERE source = 'train' AND NOT is_completed;/)
        expect(sql).toMatch(/UNIQUE INDEX \w+\s+ON public\.program_enrolments \(user_id, domain\)\s+WHERE status = 'active';/)
    })
})

describe('database types for 029', () => {
    /** Column names of one CREATE TABLE in the migration. */
    function sqlColumns(table: string): string[] {
        const start = sql.indexOf(`CREATE TABLE public.${table} (`)
        const body = sql.slice(start, sql.indexOf('\n);', start))
        return [...body.matchAll(/^ {4}([a-z_]+) /gm)].map(m => m[1])
    }

    function typeColumns(table: string, variant: string): string[] {
        const start = types.indexOf(`\n      ${table}: {\n`)
        expect(start, `table ${table} in database.types.ts`).toBeGreaterThan(-1)
        const from = types.indexOf(`\n        ${variant}: {\n`, start)
        const body = types.slice(from, types.indexOf('\n        }', from))
        return [...body.matchAll(/^ {10}(\w+)\??: /gm)].map(m => m[1])
    }

    it.each(TABLES)('%s lists the migration\'s columns, alphabetically', table => {
        // 035 adds train_settings.equipment
        const later = table === 'train_settings' ? ['equipment'] : []
        const expected = [...sqlColumns(table), ...later].sort()
        expect(expected.length).toBeGreaterThan(4)
        for (const variant of ['Row', 'Insert', 'Update']) {
            expect(typeColumns(table, variant), variant).toEqual(expected)
        }
    })

    it.each(FUNCTIONS)('%s lists the migration\'s arguments', name => {
        const text = functionText(name)
        const args = [...text.slice(0, text.indexOf('RETURNS')).matchAll(/\b(p_\w+) /g)].map(m => m[1]).sort()
        const start = types.indexOf(`\n      ${name}: {\n`)
        expect(start, `function ${name} in database.types.ts`).toBeGreaterThan(-1)
        const block = types.slice(start, types.indexOf('\n      }\n', start))
        expect([...block.matchAll(/\b(p_\w+)\??: /g)].map(m => m[1])).toEqual(args)
    })
})
