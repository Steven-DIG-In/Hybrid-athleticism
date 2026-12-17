import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FACES, NOTE_LIMIT } from '@/lib/actions/train-feelings.helpers'

/** Guards the text of migration 032. It can only prove what the file says. */

const root = process.cwd()
const sql = readFileSync(join(root, 'supabase/migrations/032_train_feelings.sql'), 'utf8')
const types = readFileSync(join(root, 'src/lib/types/database.types.ts'), 'utf8')

describe('migration 032', () => {
    it('adds one table and changes nothing else', () => {
        expect(sql.match(/CREATE TABLE/g)).toHaveLength(1)
        expect(sql).not.toMatch(/^\s*(drop|delete|truncate|update|insert)\s/im)
        expect([...sql.matchAll(/ALTER TABLE public\.(\w+)/g)].map(m => m[1])).toEqual(['train_feelings'])
    })

    it('has the same limits as the form', () => {
        expect(sql).toContain(`CHECK (face BETWEEN ${FACES[0].face} AND ${FACES[FACES.length - 1].face})`)
        expect(sql).toContain(`CHECK (char_length(note) <= ${NOTE_LIMIT})`)
    })

    it('goes with its workout, so a discarded session leaves nothing behind', () => {
        expect(sql).toContain('REFERENCES public.workouts(id) ON DELETE CASCADE')
        expect(sql).toContain('PRIMARY KEY (workout_id, part)')
    })

    it('is owner only, on the owner\'s own Train sessions, and closed to anon', () => {
        expect(sql).toContain('ALTER TABLE public.train_feelings ENABLE ROW LEVEL SECURITY;')
        expect(sql).toMatch(/USING \(auth\.uid\(\) = user_id\)\s+WITH CHECK \(\s+auth\.uid\(\) = user_id\s+AND EXISTS/)
        expect(sql).toContain("w.id = workout_id AND w.user_id = auth.uid() AND w.source = 'train'")
        expect(sql).toContain('REVOKE ALL ON public.train_feelings FROM anon;')
        expect(sql).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON public.train_feelings TO authenticated;')
    })

    it('the database types list its columns', () => {
        const start = types.indexOf('\n      train_feelings: {\n')
        expect(start).toBeGreaterThan(-1)
        const table = types.slice(start, types.indexOf('\n      }\n', start))
        for (const variant of ['Row', 'Insert', 'Update']) {
            const from = table.indexOf(`\n        ${variant}: {\n`)
            const body = table.slice(from, table.indexOf('\n        }', from))
            expect([...body.matchAll(/^ {10}(\w+)\??: /gm)].map(m => m[1]), variant)
                .toEqual(['face', 'note', 'part', 'updated_at', 'user_id', 'workout_id'])
        }
    })
})
