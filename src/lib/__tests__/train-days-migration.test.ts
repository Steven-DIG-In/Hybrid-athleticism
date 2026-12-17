import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Guards the text of migration 030. It can only prove what the file says. */

const root = process.cwd()
const sql = readFileSync(join(root, 'supabase/migrations/030_train_days.sql'), 'utf8')
const types = readFileSync(join(root, 'src/lib/types/database.types.ts'), 'utf8')

describe('migration 030', () => {
    it('adds one table and touches nothing else', () => {
        expect(sql.match(/CREATE TABLE/g)).toHaveLength(1)
        expect(sql).not.toMatch(/^\s*(drop|delete|truncate|update|insert)\s/im)
        const tables = [...sql.matchAll(/\bpublic\.(\w+)/g)].map(m => m[1])
        expect(new Set(tables)).toEqual(new Set(['train_days', 'handle_updated_at']))
    })

    it('keeps one row for each person and kind of training, with days from 1 to 7', () => {
        expect(sql).toContain('PRIMARY KEY (user_id, domain)')
        expect(sql).toContain('CHECK (days <@ ARRAY[1,2,3,4,5,6,7]::smallint[] AND cardinality(days) <= 7)')
    })

    it('is owner only and closed to anon', () => {
        expect(sql).toContain('ALTER TABLE public.train_days ENABLE ROW LEVEL SECURITY;')
        expect(sql).toMatch(
            /CREATE POLICY [^;]*ON public\.train_days FOR ALL\s+USING \(auth\.uid\(\) = user_id\)\s+WITH CHECK \(auth\.uid\(\) = user_id\);/,
        )
        expect(sql).toContain('REVOKE ALL ON public.train_days FROM anon;')
        expect(sql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON public.train_days TO authenticated;')
    })

    it('the database types list its columns', () => {
        const start = types.indexOf('\n      train_days: {\n')
        expect(start).toBeGreaterThan(-1)
        const table = types.slice(start, types.indexOf('\n      }\n', start))
        for (const variant of ['Row', 'Insert', 'Update']) {
            const from = table.indexOf(`\n        ${variant}: {\n`)
            const body = table.slice(from, table.indexOf('\n        }', from))
            expect([...body.matchAll(/^ {10}(\w+)\??: /gm)].map(m => m[1]), variant)
                .toEqual(['days', 'domain', 'updated_at', 'user_id'])
        }
    })
})
