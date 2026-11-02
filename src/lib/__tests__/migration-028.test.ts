import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const sql = readFileSync(join(root, 'supabase/migrations/028_blank_sessions.sql'), 'utf8')
const types = readFileSync(join(root, 'src/lib/types/database.types.ts'), 'utf8')

/** The `Row` / `Insert` / `Update` body of one table, so a field only counts if it is in that table. */
function tableVariant(table: string, variant: 'Row' | 'Insert' | 'Update'): string {
    const tableStart = types.indexOf(`\n      ${table}: {\n`)
    expect(tableStart, `table ${table} in database.types.ts`).toBeGreaterThan(-1)
    const tableEnd = types.indexOf('\n      }\n', tableStart)
    const block = types.slice(tableStart, tableEnd)
    const start = block.indexOf(`\n        ${variant}: {\n`)
    expect(start, `${table}.${variant}`).toBeGreaterThan(-1)
    return block.slice(start, block.indexOf('\n        }', start))
}

function fieldLines(body: string): string[] {
    return body.split('\n').map(l => l.trim()).filter(l => /^\w+\??: /.test(l))
}

describe('migration 028', () => {
    it('frees microcycle_id only for blank rows', () => {
        expect(sql).toContain('ALTER COLUMN microcycle_id DROP NOT NULL')
        expect(sql).toContain("CHECK (source = 'blank' OR microcycle_id IS NOT NULL)")
    })

    it('keeps a blank row free of any block link', () => {
        expect(sql).toContain(
            "CHECK (source <> 'blank' OR (microcycle_id IS NULL AND session_inventory_id IS NULL))",
        )
    })

    it('names every constraint its header promises', () => {
        const header = sql.slice(0, sql.indexOf('ALTER TABLE'))
        for (const name of ['workouts_programmed_has_microcycle', 'workouts_blank_has_no_block_link']) {
            expect(header).toContain(name)
            expect(sql).toContain(`ADD CONSTRAINT ${name}`)
        }
    })

    it('defaults every existing workout to programmed', () => {
        expect(sql).toContain("source TEXT NOT NULL DEFAULT 'programmed'")
    })

    it('stops the same file being logged twice', () => {
        expect(sql).toMatch(/UNIQUE INDEX[\s\S]*\(user_id, source_file_id\)[\s\S]*WHERE source_file_id IS NOT NULL/)
    })

    it('bounds the score and leaves performance_summary alone', () => {
        expect(sql).toContain('score SMALLINT CHECK (score BETWEEN 1 AND 10)')
        expect(sql).not.toMatch(/ALTER[^;]*performance_summary/)
    })
})

describe('hand-updated database types', () => {
    const optional = { Row: '', Insert: '?', Update: '?' } as const

    it.each(['Row', 'Insert', 'Update'] as const)('workouts.%s has a nullable microcycle_id and a source', variant => {
        const body = tableVariant('workouts', variant)
        const q = optional[variant]
        expect(body).toContain(`\n          microcycle_id${q}: string | null\n`)
        expect(body).toContain(`\n          source${q}: string\n`)
    })

    it.each(['Row', 'Insert', 'Update'] as const)('cardio_logs.%s has source_file_id', variant => {
        const body = tableVariant('cardio_logs', variant)
        expect(body).toContain(`\n          source_file_id${optional[variant]}: string | null\n`)
    })

    it.each(['Row', 'Insert', 'Update'] as const)('session_assessments.%s has the ranking columns', variant => {
        const body = tableVariant('session_assessments', variant)
        const q = optional[variant]
        expect(body).toContain(`\n          score${q}: number | null\n`)
        for (const field of ['verdict', 'week_fit', 'ranked_at', 'ranking_model']) {
            expect(body).toContain(`\n          ${field}${q}: string | null\n`)
        }
    })

    it('keeps the touched tables in alphabetical column order, as generated types are', () => {
        for (const table of ['workouts', 'cardio_logs', 'session_assessments']) {
            for (const variant of ['Row', 'Insert', 'Update'] as const) {
                const names = fieldLines(tableVariant(table, variant)).map(l => l.split(/\??:/)[0])
                expect(names, `${table}.${variant}`).toEqual([...names].sort())
            }
        }
    })

    it('keeps the hand-written alias block', () => {
        expect(types).toContain("export type Workout = Tables<'workouts'>")
        expect(types).toContain('export interface AICoachIntervention {')
        expect(types).toContain("export type PerceivedIntensity = Enums<'perceived_intensity'>")
    })
})
