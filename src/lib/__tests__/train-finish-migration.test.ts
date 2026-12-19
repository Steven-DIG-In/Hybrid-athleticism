import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Guards the text of migration 033, which runs against a live athlete's data.
 * It can only prove what the file says. Behaviour is proven on a scratch Postgres.
 */

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/033_train_plans_that_end.sql'), 'utf8')

const START = 'CREATE OR REPLACE FUNCTION public.train_save_result('
function functionText(): string {
    const start = sql.indexOf(START)
    expect(start, 'function train_save_result').toBeGreaterThan(-1)
    return sql.slice(start, sql.indexOf('\n$$;', start))
}

const ARGUMENTS = [
    'p_workout_id UUID', 'p_mode TEXT', 'p_sets JSONB', 'p_cardio JSONB',
    'p_outcome JSONB', 'p_state_after JSONB', 'p_reasons JSONB', 'p_completion JSONB',
]

describe('migration 033: safety', () => {
    it('never removes data or tables', () => {
        expect(sql).not.toMatch(/drop\s+table/i)
        expect(sql).not.toMatch(/delete\s+from/i)
        expect(sql).not.toMatch(/truncate/i)
    })

    it('never runs with the owner\'s rights', () => {
        expect(sql).not.toMatch(/security\s+definer/i)
    })

    it('changes no existing row: every UPDATE and INSERT is inside the function', () => {
        const outside = sql.replace(functionText(), '')
        expect(outside).not.toMatch(/^\s*(update|insert)\s/im)
    })

    it('says the file must be applied as one transaction', () => {
        expect(sql.slice(0, sql.indexOf(START))).toMatch(/one transaction/i)
    })
})

describe('migration 033: train_save_result', () => {
    it('replaces the function with the same eight arguments in 029\'s order', () => {
        const text = functionText()
        const list = text.slice(text.indexOf('(') + 1, text.indexOf(') RETURNS VOID'))
        expect(list.split(',').map(a => a.trim())).toEqual(ARGUMENTS)
    })

    it('runs as the caller, checks who that is, and keeps the search path', () => {
        const text = functionText()
        expect(text).toContain('SECURITY INVOKER')
        expect(text).toContain('SET search_path = public')
        expect(text).toContain('auth.uid()')
        expect(text).toContain("RAISE EXCEPTION 'not authenticated'")
    })

    it('restates who may call it', () => {
        expect(sql).toMatch(
            /REVOKE EXECUTE ON FUNCTION public\.train_save_result\(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB\)\s+FROM public, anon;/,
        )
        expect(sql).toMatch(
            /GRANT EXECUTE ON FUNCTION public\.train_save_result\(UUID, TEXT, JSONB, JSONB, JSONB, JSONB, JSONB, JSONB\)\s+TO authenticated;/,
        )
    })

    it('finishes an active enrolment on the save that completes the plan, and sets its end', () => {
        const text = functionText()
        expect(text).toContain("THEN 'finished' ELSE status END")
        expect(text).toContain('THEN now() ELSE ended_at END')
    })

    it('never sets an enrolment back to active', () => {
        expect(sql).not.toMatch(/THEN\s+'active'/)
        expect(sql).not.toMatch(/status\s*=\s*'active'\s*,/)
    })

    it('lets the session that finished the program be corrected, but never reopen it', () => {
        const text = functionText()
        expect(text).toContain("RAISE EXCEPTION 'program stays finished'")
        expect(text).toMatch(/IF v_enrolment_status = 'finished' THEN/)
    })

    it('treats a missing finished flag as not finished, so the refusal cannot be skipped', () => {
        const text = functionText()
        expect(text).toContain(
            "v_completes BOOLEAN := COALESCE((p_state_after -> 'finished') = 'true'::jsonb, FALSE);",
        )
        expect(text).toMatch(/IF NOT v_completes THEN\s+RAISE EXCEPTION 'program stays finished'/)
    })

    it('on a finished enrolment only a session whose state says finished can be corrected', () => {
        const text = functionText()
        expect(text).toContain("IF (v_session.state_after -> 'finished') IS DISTINCT FROM 'true'::jsonb THEN")
        expect(text).toContain("ELSIF v_enrolment_status <> 'active' THEN")
    })

    it('keeps 029\'s checks on a correction', () => {
        const text = functionText()
        expect(text).toContain("RAISE EXCEPTION 'session not correctable'")
        expect(text).toContain("RAISE EXCEPTION 'session still open'")
        expect(text).toMatch(
            /v_enrolment_state IS DISTINCT FROM v_session\.state_after THEN\s+RAISE EXCEPTION 'session not correctable'/,
        )
        expect(text).toMatch(/IF v_session\.finished_at IS NOT NULL THEN\s+RETURN;/)
        expect(text.match(/\bRETURN;/g)).toHaveLength(1)
    })
})
