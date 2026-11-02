import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const sql = readFileSync(join(root, 'supabase/migrations/028_blank_sessions.sql'), 'utf8')
const types = readFileSync(join(root, 'src/lib/types/database.types.ts'), 'utf8')

describe('migration 028', () => {
    it('frees microcycle_id only for blank rows', () => {
        expect(sql).toContain('ALTER COLUMN microcycle_id DROP NOT NULL')
        expect(sql).toContain("CHECK (source = 'blank' OR microcycle_id IS NOT NULL)")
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
    it('matches the migration', () => {
        expect(types).toContain('microcycle_id: string | null')
        for (const field of ['source_file_id', 'ranked_at', 'ranking_model', 'verdict', 'week_fit']) {
            expect(types).toContain(`${field}: string | null`)
        }
        expect(types).toContain('score: number | null')
    })

    it('keeps the hand-written alias block', () => {
        expect(types).toContain("export type Workout = Tables<'workouts'>")
        expect(types).toContain('export interface AICoachIntervention {')
        expect(types).toContain("export type PerceivedIntensity = Enums<'perceived_intensity'>")
    })
})
