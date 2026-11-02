# Blank Session Creator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Steven train off-programme, by building a lifting session set by set or uploading a Garmin `.fit` file, and have it count as real history that the AI scores and the coach sees, without disturbing the programme.

**Architecture:** A blank session is a `workouts` row with `source='blank'`, no microcycle and no inventory link, so microcycle-scoped generation and block progress cannot reach it. Blank lifting has its own actions and logger rather than touching `WorkoutLogger`; `.fit` uploads create a finished workout plus one `cardio_logs` row. Scoring is best-effort after the session is saved, training maxes change only on explicit accept, and coach context reads blank sessions by date through a separate field that carries no targets.

**Tech Stack:** Next.js 16.1.6 App Router, React 19, TypeScript 5, Supabase, Zod 4, `@anthropic-ai/sdk` via `generateStructuredResponse`, `fit-file-parser` 6.2.2, Vitest 4, Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-11-02-blank-session-design.md`

**How this plan was checked:** every code block was run in a scratch copy of this branch before being written here. The plan's patches and files were replayed onto a clean copy: 691 tests passing + 1 todo, `tsc` unchanged at the 24 baseline errors, `next build` passing, lint at baseline. Migration 028 was run on an in-memory Postgres (PGlite) with stub tables, proving the backfill, both CHECKs and the partial unique index. Nothing was run against live Supabase. Patch line numbers assume tasks are applied in order. If `git apply` refuses a patch, stop and report it rather than forcing it.

## Global Constraints

- Work in `/Users/steven/Vibe Projects/hybrid-athleticism/.worktrees/blank-session` on `feat/blank-session`. Never merge to `main`: pushing `main` deploys to production.
- Never apply a migration to the live database and never touch live Supabase, through MCP or otherwise. `028_blank_sessions.sql` is written, not applied.
- `src/lib/types/database.types.ts` is hand-updated to match the migration, because regeneration via MCP needs the applied schema. Keep the hand-written alias block (from line 3257 on `main`) intact. When Steven applies the migration, regenerate and re-append that block as usual.
- **Deploy order: migration first, then merge.** Tasks 4 and 12 add `source` to existing queries (`recalibrateFromTopSet`, `evaluateOverrunSignal`). On an unmigrated database those reads error, which would silently disable training-max recalibration for programmed sessions.
- Tests mock Supabase (`vi.mock` + `vi.hoisted`, or the Task 1 fake). No test touches a database. No destructive test ever targets the live user.
- Every Supabase result is checked, and a failed write surfaces in the UI.
- `src/components/workout/WorkoutLogger.tsx` is not modified.
- Vitest only runs `src/**/__tests__/**/*.test.ts`, so logic lives in `.ts` modules. `.tsx` files stay thin and are verified by type-check and build.
- Files with `'use server'` export only async functions (types are erased and allowed, as in `logging.actions.ts`). Sync helpers go in a `*.helpers.ts` sibling.
- `.fit` parsing uses `fit-file-parser` (MIT), pinned exact at `6.2.2`. Never `@garmin/fitsdk`: installing it means accepting Garmin's licence, which is Steven's to accept. The API here was read from the installed 6.2.2 package. Before changing any call to it, re-read `node_modules/fit-file-parser/dist/fit-parser.d.ts` or query context7.
- Query context7 before any non-trivial Next.js 16 API not already used here. `experimental.serverActions.bodySizeLimit` and page-level `maxDuration` for Server Actions were confirmed against the v16.1.6 docs.
- Modality enums are uppercase. Check `status === 'completed'`, never `completed_at`, on `session_inventory`.
- Coach prompts state intent, never example workouts, and render dates through `src/lib/ai/prompts/athlete-history.ts`.
- Gate: `npm test`, `npm run lint`, `npm run build`. Baseline on this branch before any change: 496 passing + 1 todo in 88 files; `eslint` 300 errors and 67 warnings across the repo (pre-existing, none may be added); `tsc --noEmit` 24 errors, all in `tests/e2e/*` and three existing tests (`endurance-roundtrip`, `inventory-allocation-pointer`, `workout-start-rebind`); `next build` passes when `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `ANTHROPIC_API_KEY` are set to any non-empty dummy values.
- `createClient()` is untyped, so query results are `any`: **`tsc` will not catch a null `microcycle_id`.** Marking the column nullable produced zero new type errors. Null-safety here is held by tests, not the compiler.
- Commit only when a task says to, and only the files it names. Do not push. Every commit message ends with:

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1
```

## Review Focus

1. **Patchy gym signal while saving a set:** the set stays on screen marked unsaved with a retry, and a retry after a lost response neither fails nor duplicates it. Tests: Task 4 `is idempotent`, `returns the failure`; Task 8 `keeps a failed set on screen`, `retries under the same id`, `blocks ending with a failed set`.
2. **A session left open overnight, or ended with nothing in it:** it resumes, ends with a real duration on the day it was trained, and an empty session cannot be ended. Tests: Task 4 `uses the last logged set`, `refuses to end a session with no sets`, `resumes the open session`.
3. **Training near midnight:** a run at 00:30 local files under the local day from the file, and a blank session uses the phone's date, not the server's UTC date. Tests: Task 2 `files a run just after local midnight`, `files a late run behind UTC`; Task 4 `on the client local date`; Task 8 `uses local calendar fields`.
4. **No active block, which is how training between blocks looks:** scoring gives a null week fit and sessions stay reachable and visible. Tests: Task 6 `returns null weekFit with no active block`, `has no block when the session date falls outside`; Task 12 `still lists recent sessions when no block is active`.
5. **Typing numbers on a Portuguese phone keyboard:** `62,5` reads as 62.5, empty weight means bodyweight and is never a PR, nonsense is refused rather than stored. Tests: Task 4 `parseNumberInput` table, `never marks a bodyweight set as a PR`, and the `rejects %s without writing` table.

## File Structure

**Created**

| Path | Responsibility |
| --- | --- |
| `supabase/migrations/028_blank_sessions.sql` | Schema for blank workouts, file dedupe, ranking columns |
| `src/lib/__tests__/helpers/fake-supabase.ts` | In-memory Supabase double with Postgres NULL semantics |
| `src/lib/ingestion/fit-import.ts` | Pure: `.fit` bytes to `ParsedActivity` |
| `src/lib/ingestion/__tests__/fit-fixture-builder.ts` | Generates `.fit` files for cases no public sample covers |
| `src/lib/ingestion/__tests__/fixtures/*.fit` | Three real device files from the MIT `fit-parser` repo |
| `src/lib/training/max-suggestion.ts` | Pure: sets and current maxes to upward suggestions |
| `src/lib/actions/pr-detection.helpers.ts` | PR check shared with `updateExerciseSet` |
| `src/lib/actions/blank-session.helpers.ts` | Sync validation, number parsing, completion arithmetic |
| `src/lib/actions/blank-session.actions.ts` | Blank session lifecycle, suggestions, max accept |
| `src/lib/ai/schemas/session-ranking.ts` | Zod schema for a score |
| `src/lib/ai/prompts/session-ranking.ts` | Ranking context types and prompts |
| `src/lib/ai/session-ranking.ts` | Build context, call the model, enforce null week fit |
| `src/lib/actions/session-ranking.actions.ts` | Persist a score; retry entry point |
| `src/lib/actions/cardio-upload.helpers.ts` | Size limit, row builders, result types |
| `src/lib/actions/cardio-upload.actions.ts` | Validate, parse, dedupe, create; set RPE |
| `src/components/workout/blank-session.state.ts` | Logger reducer and small client logic |
| `src/components/workout/max-prompt.state.ts` | Accept or decline resolution |
| `src/components/workout/{MovementInput,SessionRankingCard,MaxChangePrompt,BlankSessionLogger,CardioUpload,BlankSessionChooser}.tsx` | Thin UI |
| `src/components/dashboard/BlankSessionEntry.tsx` | Start or resume link |
| `src/app/session/{new,upload,[id]}/page.tsx` | Routes |
| `src/lib/engine/_shared/recent-blank-sessions.ts` | Coach-context loader, by date |
| `src/lib/analytics/blank-workouts.ts` | Pure: place blank workouts in block weeks |

**Modified**

| Path | Change |
| --- | --- |
| `src/lib/types/database.types.ts` | Hand-update to match 028 |
| `src/lib/actions/logging.actions.ts` | Use shared PR helper |
| `src/lib/actions/recalibrate-from-top-set.actions.ts` | Skip `source='blank'` |
| `next.config.ts` | `bodySizeLimit: '4mb'` |
| `src/middleware.ts` | Protect `/session` |
| `src/components/workout/SessionSummary.tsx` | Optional `children` slot |
| `src/app/workout/[id]/page.tsx` | Send blank sessions to `/session/[id]` |
| `src/app/dashboard/page.tsx`, `src/app/data/page.tsx` | Entry points, including no-block states |
| `src/components/dashboard/TrainingDayList.tsx`, `SessionPoolClient.tsx` | Remove ad-hoc entry |
| `src/lib/actions/inventory.actions.ts` | Delete `logAdhocWorkout` |
| `src/lib/ai/prompts/{athlete-history,programming,recovery-coach}.ts` | Render completed off-programme work |
| `src/lib/types/coach-context.ts` | `recentBlankSessions` |
| `src/lib/engine/mesocycle/context.ts`, `src/lib/engine/microcycle/generate-pool.ts`, `src/lib/engine/session/regenerate.ts` | Load blank sessions; guard replace mode |
| `src/lib/actions/data.actions.ts` | Blank sessions in strength, endurance, overview |
| `src/lib/analytics/overrun-signal.ts` | Programmed sessions only |

**Deleted:** `src/components/dashboard/AdhocSessionModal.tsx`

---

### Task 1: Migration, types and test double

**Files:**
- Create: `supabase/migrations/028_blank_sessions.sql`
- Create: `src/lib/__tests__/helpers/fake-supabase.ts`
- Modify: `src/lib/types/database.types.ts` (`cardio_logs` 544, `session_assessments` 2274, `workouts` 2718)
- Test: `src/lib/__tests__/migration-028.test.ts`, `src/lib/__tests__/fake-supabase.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: columns `workouts.source` (`'programmed' | 'blank'`), nullable `workouts.microcycle_id`, `cardio_logs.source_file_id`, `session_assessments.{score, verdict, week_fit, ranked_at, ranking_model}`.
- Produces: `createFakeSupabase({ userId?, tables?, unique? })` returning `{ client, tables, writes, rows(table), failNext(table, op, error?), wrote(table, op?) }`, and type `FakeSupabase`. `op` is `'select' | 'insert' | 'update' | 'delete' | 'upsert'`. A `select` naming `exercise_sets` or `cardio_logs` attaches child rows by `workout_id`.

- [ ] **Step 1: Install dependencies**

The worktree has no `node_modules`.

Run: `npm ci && npm test`
Expected: 496 passed, 1 todo

- [ ] **Step 2: Write the failing tests**

Create `src/lib/__tests__/migration-028.test.ts`:

````ts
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
````

Create `src/lib/__tests__/fake-supabase.test.ts`:

````ts
import { describe, expect, it } from 'vitest'
import { createFakeSupabase } from './helpers/fake-supabase'

const rows = [
    { id: 'a', microcycle_id: 'm1' },
    { id: 'b', microcycle_id: 'm2' },
    { id: 'blank', microcycle_id: null },
]

describe('createFakeSupabase NULL semantics', () => {
    const ids = async (q: PromiseLike<unknown>) =>
        ((await q) as { data: Array<{ id: string }> }).data.map(r => r.id)

    it('.neq does not match NULL, as in Postgres', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: rows } })
        expect(await ids(client.from('workouts').select('id').neq('microcycle_id', 'm1'))).toEqual(['b'])
    })

    it('.in does not match NULL', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: rows } })
        expect(await ids(client.from('workouts').select('id').in('microcycle_id', ['m1', 'm2']))).toEqual(['a', 'b'])
    })

    it('delete only removes what the filters match', async () => {
        const fake = createFakeSupabase({ tables: { workouts: rows } })
        await fake.client.from('workouts').delete().eq('microcycle_id', 'm1')
        expect(fake.rows('workouts').map(r => r.id)).toEqual(['b', 'blank'])
    })

    it('enforces a unique index with a 23505', async () => {
        const fake = createFakeSupabase({
            tables: { logs: [{ id: '1', f: 'x' }] },
            unique: { logs: [['f']] },
        })
        const res = await fake.client.from('logs').insert({ f: 'x' })
        expect(res.error.code).toBe('23505')
    })

    it('fails the next matching operation once', async () => {
        const fake = createFakeSupabase({ tables: { workouts: rows } })
        fake.failNext('workouts', 'select', { message: 'down' })
        expect((await fake.client.from('workouts').select('id')).error.message).toBe('down')
        expect((await fake.client.from('workouts').select('id')).error).toBeNull()
    })
})
````

- [ ] **Step 3: Run them to verify they fail**

Run: `npx vitest run src/lib/__tests__`
Expected: FAIL: `ENOENT ... 028_blank_sessions.sql` and `Failed to resolve import ./helpers/fake-supabase`

- [ ] **Step 4: Write the migration**

Create `supabase/migrations/028_blank_sessions.sql`:

````sql
-- Blank sessions: off-programme training that counts as real history.
-- A blank workout has no microcycle and no session_inventory row, so it can never
-- touch block progress. Programmed rows keep today's guarantee through the CHECK.
--
-- WRITTEN ONLY. Not applied to the live database: applying it is Steven's call.

-- ─── workouts ────────────────────────────────────────────────────────────────
ALTER TABLE public.workouts
    ALTER COLUMN microcycle_id DROP NOT NULL;

ALTER TABLE public.workouts
    ADD COLUMN source TEXT NOT NULL DEFAULT 'programmed'
        CHECK (source IN ('programmed', 'blank'));

ALTER TABLE public.workouts
    ADD CONSTRAINT workouts_programmed_has_microcycle
        CHECK (source = 'blank' OR microcycle_id IS NOT NULL);

-- getOpenBlankSession, /data windows and coach context all read blank rows by user.
CREATE INDEX idx_workouts_user_blank
    ON public.workouts (user_id, scheduled_date)
    WHERE source = 'blank';

COMMENT ON COLUMN public.workouts.source IS
    'programmed = generated by the block pipeline; blank = athlete-built off-programme session.';

-- ─── cardio_logs ─────────────────────────────────────────────────────────────
ALTER TABLE public.cardio_logs
    ADD COLUMN source_file_id TEXT;

CREATE UNIQUE INDEX idx_cardio_logs_user_source_file
    ON public.cardio_logs (user_id, source_file_id)
    WHERE source_file_id IS NOT NULL;

COMMENT ON COLUMN public.cardio_logs.source_file_id IS
    'Stable id of the uploaded .fit file. Same file cannot be logged twice.';

-- ─── session_assessments ─────────────────────────────────────────────────────
-- performance_summary stays unused; it is not repurposed.
ALTER TABLE public.session_assessments
    ADD COLUMN score SMALLINT CHECK (score BETWEEN 1 AND 10),
    ADD COLUMN verdict TEXT,
    ADD COLUMN week_fit TEXT,
    ADD COLUMN ranked_at TIMESTAMPTZ,
    ADD COLUMN ranking_model TEXT;

-- exercise_sets needs nothing here. 002_rls_policies.sql already grants the owner
-- SELECT, INSERT, UPDATE and DELETE, and 026 only revoked UPDATE on prescription
-- columns. Blank sets are plain INSERTs with target_* left null.
````

RLS was checked in the code: `002_rls_policies.sql` gives owners all four verbs on `exercise_sets`, and `010` does the same on `session_assessments`. No policy is added. Do not apply this file.

- [ ] **Step 5: Hand-update the types**

Only the table definitions change. The alias block is untouched.

Patch `src/lib/types/database.types.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/types/database.types.ts
+++ b/src/lib/types/database.types.ts
@@ -556,6 +556,7 @@
           max_heart_rate_bpm: number | null
           perceived_effort_rpe: number | null
           raw_data_json: Json | null
+          source_file_id: string | null
           user_id: string
           workout_id: string
         }
@@ -573,6 +574,7 @@
           max_heart_rate_bpm?: number | null
           perceived_effort_rpe?: number | null
           raw_data_json?: Json | null
+          source_file_id?: string | null
           user_id: string
           workout_id: string
         }
@@ -590,6 +592,7 @@
           max_heart_rate_bpm?: number | null
           perceived_effort_rpe?: number | null
           raw_data_json?: Json | null
+          source_file_id?: string | null
           user_id?: string
           workout_id?: string
         }
@@ -2283,8 +2286,13 @@
           overall_feeling: string | null
           pain_details: string | null
           performance_summary: string | null
-          user_id: string
+          ranked_at: string | null
+          ranking_model: string | null
+          score: number | null
+          user_id: string
+          verdict: string | null
           workout_id: string
+          week_fit: string | null
         }
         Insert: {
           adjustment_recommended?: Json | null
@@ -2297,8 +2305,13 @@
           overall_feeling?: string | null
           pain_details?: string | null
           performance_summary?: string | null
-          user_id: string
+          ranked_at?: string | null
+          ranking_model?: string | null
+          score?: number | null
+          user_id: string
+          verdict?: string | null
           workout_id: string
+          week_fit?: string | null
         }
         Update: {
           adjustment_recommended?: Json | null
@@ -2311,8 +2324,13 @@
           overall_feeling?: string | null
           pain_details?: string | null
           performance_summary?: string | null
-          user_id?: string
+          ranked_at?: string | null
+          ranking_model?: string | null
+          score?: number | null
+          user_id?: string
+          verdict?: string | null
           workout_id?: string
+          week_fit?: string | null
         }
         Relationships: [
           {
@@ -2726,11 +2744,12 @@
           id: string
           is_allocated: boolean
           is_completed: boolean
-          microcycle_id: string
+          microcycle_id: string | null
           modality: Database["public"]["Enums"]["workout_modality"]
           name: string
           scheduled_date: string
           session_inventory_id: string | null
+          source: string
           updated_at: string
           user_id: string
         }
@@ -2744,11 +2763,12 @@
           id?: string
           is_allocated?: boolean
           is_completed?: boolean
-          microcycle_id: string
+          microcycle_id?: string | null
           modality: Database["public"]["Enums"]["workout_modality"]
           name: string
           scheduled_date: string
           session_inventory_id?: string | null
+          source?: string
           updated_at?: string
           user_id: string
         }
@@ -2762,11 +2782,12 @@
           id?: string
           is_allocated?: boolean
           is_completed?: boolean
-          microcycle_id?: string
+          microcycle_id?: string | null
           modality?: Database["public"]["Enums"]["workout_modality"]
           name?: string
           scheduled_date?: string
           session_inventory_id?: string | null
+          source?: string
           updated_at?: string
           user_id?: string
         }
PATCH
````

- [ ] **Step 6: Write the test double**

Create `src/lib/__tests__/helpers/fake-supabase.ts`:

````ts
/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * In-memory Supabase double that applies filters the way Postgres does, so tests
 * can prove what a query actually matches. NULL is the point: `.neq()`, `.in()`
 * and `.eq()` never match a NULL column, which is what keeps blank workouts out
 * of microcycle-scoped deletes.
 *
 * Not a test file: Vitest only collects *.test.ts.
 */

type Row = Record<string, any>
type Pred = (row: Row) => boolean
type Op = 'select' | 'insert' | 'update' | 'delete' | 'upsert'
interface FakeError { message: string; code?: string }

export interface FakeSupabaseOptions {
    userId?: string | null
    tables?: Record<string, Row[]>
    /** Unique indexes by table: each entry is the columns that must be unique together. */
    unique?: Record<string, string[][]>
}

export function createFakeSupabase(options: FakeSupabaseOptions = {}) {
    const tables: Record<string, Row[]> = {}
    for (const [name, rows] of Object.entries(options.tables ?? {})) {
        tables[name] = rows.map(r => ({ ...r }))
    }
    const unique = options.unique ?? {}
    const writes: Array<{ table: string; op: Op; payload?: unknown }> = []
    const failures: Array<{ table: string; op: Op; error: FakeError }> = []
    let nextId = 1

    const rowsOf = (table: string) => (tables[table] ??= [])

    const takeFailure = (table: string, op: Op) => {
        const i = failures.findIndex(f => f.table === table && f.op === op)
        return i === -1 ? null : failures.splice(i, 1)[0].error
    }

    const violatesUnique = (table: string, row: Row) =>
        (unique[table] ?? []).some(cols =>
            cols.every(c => row[c] != null) &&
            rowsOf(table).some(existing => cols.every(c => existing[c] === row[c])),
        )

    function query(table: string) {
        const preds: Pred[] = []
        let op: Op = 'select'
        let payload: any = null
        let onConflict: string | null = null
        let columns = '*'
        let orderBy: { col: string; asc: boolean } | null = null
        let max: number | null = null
        let head = false
        let wantCount = false

        const withChildren = (row: Row) => {
            const out = { ...row }
            for (const child of ['exercise_sets', 'cardio_logs']) {
                if (columns.includes(child) && out.id) {
                    out[child] = rowsOf(child).filter(c => c.workout_id === out.id)
                }
            }
            return out
        }

        const run = (): { data: any; error: any; count?: number } => {
            const error = takeFailure(table, op)
            if (error) return { data: null, error }

            if (op === 'insert' || op === 'upsert') {
                writes.push({ table, op, payload })
                const incoming: Row[] = Array.isArray(payload) ? payload : [payload]
                const stored: Row[] = []
                for (const raw of incoming) {
                    const row: Row = { id: raw.id ?? `fake-${nextId++}`, ...raw }
                    if (op === 'upsert' && onConflict) {
                        const existing = rowsOf(table).find(r => r[onConflict!] === row[onConflict!])
                        if (existing) {
                            Object.assign(existing, raw)
                            stored.push(existing)
                            continue
                        }
                    }
                    if (rowsOf(table).some(r => r.id === row.id) || violatesUnique(table, row)) {
                        return { data: null, error: { message: 'duplicate key value', code: '23505' } }
                    }
                    rowsOf(table).push(row)
                    stored.push(row)
                }
                return { data: stored, error: null }
            }

            const matched = rowsOf(table).filter(r => preds.every(p => p(r)))

            if (op === 'update') {
                writes.push({ table, op, payload })
                matched.forEach(r => Object.assign(r, payload))
                return { data: matched.map(withChildren), error: null }
            }
            if (op === 'delete') {
                writes.push({ table, op, payload: matched.map(r => r.id) })
                tables[table] = rowsOf(table).filter(r => !matched.includes(r))
                return { data: matched, error: null }
            }

            let result = matched
            if (orderBy) {
                const { col, asc } = orderBy
                result = [...result].sort((a, b) => {
                    if (a[col] === b[col]) return 0
                    if (a[col] == null) return 1
                    if (b[col] == null) return -1
                    return (a[col] < b[col] ? -1 : 1) * (asc ? 1 : -1)
                })
            }
            const count = result.length
            if (max != null) result = result.slice(0, max)
            if (head) return { data: null, error: null, count }
            return {
                data: result.map(withChildren),
                error: null,
                ...(wantCount ? { count } : {}),
            }
        }

        const one = (allowEmpty: boolean) => {
            const res = run()
            if (res.error) return res
            const rows: Row[] = res.data ?? []
            if (rows.length > 1) return { data: null, error: { message: 'multiple rows', code: 'PGRST116' } }
            if (rows.length === 0 && !allowEmpty) {
                return { data: null, error: { message: 'no rows', code: 'PGRST116' } }
            }
            return { data: rows[0] ?? null, error: null }
        }

        const chain: any = {
            select(cols = '*', opts?: { count?: string; head?: boolean }) {
                columns = cols
                if (opts?.head) head = true
                if (opts?.count) wantCount = true
                return chain
            },
            insert(p: unknown) { op = 'insert'; payload = p; return chain },
            upsert(p: unknown, o?: { onConflict?: string }) {
                op = 'upsert'; payload = p; onConflict = o?.onConflict ?? 'id'; return chain
            },
            update(p: unknown) { op = 'update'; payload = p; return chain },
            delete() { op = 'delete'; return chain },
            eq(col: string, v: unknown) { preds.push(r => r[col] != null && r[col] === v); return chain },
            neq(col: string, v: unknown) { preds.push(r => r[col] != null && r[col] !== v); return chain },
            in(col: string, vs: unknown[]) { preds.push(r => r[col] != null && vs.includes(r[col])); return chain },
            is(col: string, v: null) { preds.push(r => (r[col] ?? null) === v); return chain },
            not(col: string, operator: string, v: unknown) {
                if (operator !== 'is' || v !== null) throw new Error('fake supports not(col, "is", null) only')
                preds.push(r => r[col] != null)
                return chain
            },
            gte(col: string, v: any) { preds.push(r => r[col] != null && r[col] >= v); return chain },
            lte(col: string, v: any) { preds.push(r => r[col] != null && r[col] <= v); return chain },
            ilike(col: string, pattern: string) {
                const literal = pattern.replace(/\\([%_\\])/g, '$1').toLowerCase()
                preds.push(r => typeof r[col] === 'string' && r[col].toLowerCase() === literal)
                return chain
            },
            or() { return chain },
            order(col: string, o?: { ascending?: boolean; referencedTable?: string }) {
                if (!o?.referencedTable) orderBy = { col, asc: o?.ascending ?? true }
                return chain
            },
            limit(n: number) { max = n; return chain },
            single: async () => one(false),
            maybeSingle: async () => one(true),
            then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
                return Promise.resolve(run()).then(resolve, reject)
            },
        }
        return chain
    }

    const client = {
        from: (table: string) => query(table),
        auth: {
            getUser: async () => ({
                data: { user: options.userId === null ? null : { id: options.userId ?? 'u1' } },
                error: null,
            }),
        },
    }

    return {
        client,
        tables,
        writes,
        rows: (table: string) => rowsOf(table),
        failNext(table: string, op: Op, error: FakeError = { message: 'boom' }) {
            failures.push({ table, op, error })
        },
        wrote: (table: string, op?: Op) =>
            writes.some(w => w.table === table && (op == null || w.op === op)),
    }
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>
````

- [ ] **Step 7: Run the tests**

Run: `npx vitest run src/lib/__tests__`
Expected: PASS, 11 tests

- [ ] **Step 8: Commit**

````bash
git add supabase/migrations/028_blank_sessions.sql \
  src/lib/types/database.types.ts \
  src/lib/__tests__
git commit -m "feat(db): blank session schema, hand-updated types, Supabase test double" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 2: fit-import

**Files:**
- Create: `src/lib/ingestion/fit-import.ts`
- Create: `src/lib/ingestion/__tests__/fit-fixture-builder.ts`
- Create: `src/lib/ingestion/__tests__/fixtures/` (three `.fit` files plus licence)
- Modify: `package.json`, `package-lock.json`
- Test: `src/lib/ingestion/__tests__/fit-import.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `parseFitFile(input: ArrayBuffer | Buffer): Promise<ParsedActivity>`, which throws `FitImportError` with `code: 'not_fit' | 'no_activity' | 'strength_activity'` and a user-facing `message`.
- Produces: `ParsedActivity { fileId, sport, subSport, startTimeIso, endTimeIso, localDate, durationSeconds, distanceKm, avgHeartRateBpm, maxHeartRateBpm, calories, laps: ParsedLap[], hrSeries: HrPoint[], hrZones: HrZones | null }`.
- Produces (tests): `buildFitFixture(options?: FixtureOptions): Buffer`.

- [ ] **Step 1: Add the parser and fixtures**

The fixture question is settled: **real public files for realistic shape, generated files for edge cases.** The three real files come from the MIT-licensed `jimmykane/fit-parser` repository, pinned to a commit and verified by checksum. They give a real Garmin run with laps and HR, a real ride with no HR, and a real strength activity. The generator uses the library's own `FitEncoder` for what no sample covers: midnight dates, multisport, non-activity files, missing serial.

```bash
npm install --save-exact fit-file-parser@6.2.2
F=src/lib/ingestion/__tests__/fixtures
B=https://raw.githubusercontent.com/jimmykane/fit-parser/1d915e9b5476bef5976c39abf9eb43862ad7c31e
mkdir -p $F
for f in running-with-developer-data.fit test.fit user_metrics.fit; do curl -sSfL -o $F/$f $B/test/$f; done
curl -sSfL -o $F/LICENSE-fit-parser.txt $B/LICENSE
shasum -a 256 $F/*.fit
```

Expected checksums:

```
cae3577844025f53140359e49f249d30f3abcb1d8d101f69c97d3fa0d22a314a  running-with-developer-data.fit
649d03fc549282c71516e2ab6a10f0cab5d283796d669a2b8231b031667fdd56  test.fit
6fcfe3db204bf14e390ecf4af865c7c1014204fcf4d3337748b95f94556af93b  user_metrics.fit
```

6.2.2 is deliberate: 6.2.4 to 6.2.7 were all published on 29 and 30 October, while 6.2.2 has been out three weeks. If a checksum differs, stop.

- [ ] **Step 2: Write the fixture builder**

Create `src/lib/ingestion/__tests__/fit-fixture-builder.ts`:

````ts
/**
 * Builds small valid .fit files for the cases no public sample covers.
 * Not a test file: Vitest only collects *.test.ts.
 *
 * Global message numbers and field numbers are from the FIT profile:
 * file_id 0, session 18, lap 19, record 20, activity 34.
 */

import { FitBaseType, FitEncoder } from 'fit-file-parser/encoder'

const enumField = (number: number, value: number) => ({ number, size: 1, baseType: FitBaseType.Enum, value })
const u32 = (number: number, value: number) => ({ number, size: 4, baseType: FitBaseType.Uint32, value })
const u32z = (number: number, value: number) => ({ number, size: 4, baseType: FitBaseType.Uint32z, value })
const u16 = (number: number, value: number) => ({ number, size: 2, baseType: FitBaseType.Uint16, value })
const u8 = (number: number, value: number) => ({ number, size: 1, baseType: FitBaseType.Uint8, value })

const FILE_TYPE_ACTIVITY = 4
const FILE_TYPE_COURSE = 6
const SPORT_RUNNING = 1
const SPORT_CYCLING = 2
const SPORT_TRAINING = 10
const SUB_SPORT_GENERIC = 0
const SUB_SPORT_STRENGTH = 20

export interface FixtureSession {
    sport?: 'running' | 'cycling' | 'training'
    strength?: boolean
    seconds: number
    metres?: number
    avgHr?: number
    maxHr?: number
}

export interface FixtureOptions {
    fileType?: 'activity' | 'course'
    /** Omit serial_number/time_created to exercise the content-hash fallback. */
    anonymous?: boolean
    startUtc?: Date
    /** Hours local time is ahead of UTC, written to activity.local_timestamp. */
    utcOffsetHours?: number
    sessions?: FixtureSession[]
    hrEverySeconds?: number
}

const SPORT = { running: SPORT_RUNNING, cycling: SPORT_CYCLING, training: SPORT_TRAINING }

export function buildFitFixture(options: FixtureOptions = {}): Buffer {
    const start = options.startUtc ?? new Date('2026-07-01T07:00:00.000Z')
    const sessions = options.sessions ?? [{ sport: 'running', seconds: 600, metres: 2000, avgHr: 150, maxHr: 170 }]
    const stamp = FitEncoder.toFitTimestamp(start)
    const encoder = new FitEncoder()

    encoder.writeMessage(0, [
        enumField(0, options.fileType === 'course' ? FILE_TYPE_COURSE : FILE_TYPE_ACTIVITY),
        ...(options.anonymous ? [] : [u16(1, 1), u32z(3, 1234567890), u32(4, stamp)]),
    ], 0)

    if (options.hrEverySeconds) {
        const total = sessions.reduce((a, s) => a + s.seconds, 0)
        for (let t = 0; t < total; t += options.hrEverySeconds) {
            encoder.writeMessage(20, [u32(253, stamp + t), u8(3, 140)], 1)
        }
    }

    let offset = 0
    for (const s of sessions) {
        const hasHr = s.avgHr != null
        const fields = [
            u32(253, stamp + offset + s.seconds),
            u32(2, stamp + offset),
            u32(7, s.seconds * 1000),
            u32(8, s.seconds * 1000),
            u32(9, (s.metres ?? 0) * 100),
            enumField(5, SPORT[s.sport ?? 'running']),
            enumField(6, s.strength ? SUB_SPORT_STRENGTH : SUB_SPORT_GENERIC),
            ...(hasHr ? [u8(16, s.avgHr!), u8(17, s.maxHr ?? s.avgHr!)] : []),
        ]
        encoder.writeMessage(19, fields.filter(f => f.number !== 5 && f.number !== 6), hasHr ? 2 : 3)
        encoder.writeMessage(18, fields, hasHr ? 4 : 5)
        offset += s.seconds
    }

    const endStamp = stamp + offset
    const localEnd = endStamp + (options.utcOffsetHours ?? 0) * 3600
    encoder.writeMessage(34, [
        u32(253, endStamp),
        u32(5, localEnd),
        u32(0, offset * 1000),
        u16(1, sessions.length),
    ], 6)

    return Buffer.from(encoder.close())
}
````

- [ ] **Step 3: Write the failing tests**

Review Focus 3 lives here.

Create `src/lib/ingestion/__tests__/fit-import.test.ts`:

````ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FitImportError, parseFitFile } from '../fit-import'
import { buildFitFixture } from './fit-fixture-builder'

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name))

async function codeOf(input: Buffer) {
    try {
        await parseFitFile(input)
    } catch (err) {
        return err instanceof FitImportError ? err.code : `other: ${String(err)}`
    }
    return 'no error'
}

describe('parseFitFile on real device files', () => {
    it('reads a Garmin run with laps, heart rate and zones', async () => {
        const a = await parseFitFile(fixture('running-with-developer-data.fit'))
        expect(a.sport).toBe('running')
        expect(a.fileId).toBe('garmin:3948522231:2018-06-14T14:55:22.000Z')
        expect(a.startTimeIso).toBe('2018-06-14T14:55:22.000Z')
        expect(a.localDate).toBe('2018-06-14')
        expect(a.durationSeconds).toBeCloseTo(1680.559, 2)
        expect(a.distanceKm).toBeCloseTo(5.383, 3)
        expect(a.avgHeartRateBpm).toBe(158)
        expect(a.maxHeartRateBpm).toBe(177)
        expect(a.laps).toHaveLength(14)
        expect(a.laps[1]).toMatchObject({ distanceKm: 1, avgHeartRateBpm: 149, maxHeartRateBpm: 162 })
        expect(a.hrZones?.secondsInZone).toHaveLength(7)
    })

    it('keeps the HR series to at most one point per 10 seconds', async () => {
        const { hrSeries } = await parseFitFile(fixture('running-with-developer-data.fit'))
        expect(hrSeries.length).toBeGreaterThan(100)
        expect(hrSeries.length).toBeLessThanOrEqual(1680 / 10 + 1)
        for (let i = 1; i < hrSeries.length; i++) {
            expect(hrSeries[i].t - hrSeries[i - 1].t).toBeGreaterThanOrEqual(10)
        }
    })

    it('accepts a real ride with no heart rate and leaves HR null', async () => {
        const a = await parseFitFile(fixture('test.fit'))
        expect(a.sport).toBe('cycling')
        expect(a.avgHeartRateBpm).toBeNull()
        expect(a.maxHeartRateBpm).toBeNull()
        expect(a.hrSeries).toEqual([])
        expect(a.hrZones).toBeNull()
    })

    it('rejects a real strength activity', async () => {
        expect(await codeOf(fixture('user_metrics.fit'))).toBe('strength_activity')
    })
})

describe('parseFitFile rejections', () => {
    it('rejects bytes that are not FIT', async () => {
        expect(await codeOf(Buffer.from('this is a gpx file, honest'))).toBe('not_fit')
    })

    it('rejects an empty file', async () => {
        expect(await codeOf(Buffer.alloc(0))).toBe('not_fit')
    })

    it('rejects a truncated file instead of importing a shorter workout', async () => {
        const whole = fixture('running-with-developer-data.fit')
        expect(await codeOf(whole.subarray(0, whole.length - 500))).toBe('not_fit')
    })

    it('rejects a FIT file that is not an activity', async () => {
        expect(await codeOf(buildFitFixture({ fileType: 'course' }))).toBe('no_activity')
    })

    it('rejects a generated strength session', async () => {
        const file = buildFitFixture({ sessions: [{ sport: 'training', strength: true, seconds: 600 }] })
        expect(await codeOf(file)).toBe('strength_activity')
    })
})

describe('parseFitFile activity date', () => {
    it('files a run just after local midnight under the local day, not the UTC day', async () => {
        const a = await parseFitFile(buildFitFixture({
            startUtc: new Date('2026-07-01T23:30:00.000Z'),
            utcOffsetHours: 1,
        }))
        expect(a.startTimeIso).toBe('2026-07-01T23:30:00.000Z')
        expect(a.localDate).toBe('2026-07-02')
    })

    it('files a late run behind UTC under the earlier local day', async () => {
        const a = await parseFitFile(buildFitFixture({
            startUtc: new Date('2026-07-02T01:00:00.000Z'),
            utcOffsetHours: -5,
        }))
        expect(a.localDate).toBe('2026-07-01')
    })
})

describe('parseFitFile multisport and identity', () => {
    it('sums a multisport file and time-weights average HR', async () => {
        const a = await parseFitFile(buildFitFixture({
            sessions: [
                { sport: 'cycling', seconds: 3000, metres: 20000, avgHr: 140, maxHr: 160 },
                { sport: 'running', seconds: 1000, metres: 3000, avgHr: 160, maxHr: 180 },
            ],
        }))
        expect(a.sport).toBe('multisport')
        expect(a.durationSeconds).toBe(4000)
        expect(a.distanceKm).toBe(23)
        expect(a.avgHeartRateBpm).toBe(145)
        expect(a.maxHeartRateBpm).toBe(180)
    })

    it('identifies a file by device serial and creation time, so re-exports match', async () => {
        const a = await parseFitFile(buildFitFixture())
        expect(a.fileId).toBe('garmin:1234567890:2026-07-01T07:00:00.000Z')
    })

    it('falls back to a content hash when the file has no device serial', async () => {
        const a = await parseFitFile(buildFitFixture({ anonymous: true }))
        expect(a.fileId).toMatch(/^sha256:[0-9a-f]{64}$/)
    })
})
````

- [ ] **Step 4: Run them to verify they fail**

Run: `npx vitest run src/lib/ingestion/__tests__/fit-import.test.ts`
Expected: FAIL: `Failed to resolve import "../fit-import"`

- [ ] **Step 5: Implement**

Create `src/lib/ingestion/fit-import.ts`:

````ts
/**
 * Pure .fit decoding: bytes in, ParsedActivity out. No database, no auth.
 *
 * Distances and speeds stay in the parser defaults (metres, m/s) until the
 * returned shape, which is km and seconds.
 */

import { createHash } from 'node:crypto'
import FitParser from 'fit-file-parser'

export type FitImportErrorCode = 'not_fit' | 'no_activity' | 'strength_activity'

const MESSAGES: Record<FitImportErrorCode, string> = {
    not_fit: 'That is not a valid .fit file, or it was cut off during export.',
    no_activity: 'That .fit file has no recorded activity in it.',
    strength_activity: 'That is a strength activity. Log lifting as a blank session instead.',
}

export class FitImportError extends Error {
    constructor(public readonly code: FitImportErrorCode) {
        super(MESSAGES[code])
        this.name = 'FitImportError'
    }
}

export interface ParsedLap {
    startTime: string | null
    durationSeconds: number
    distanceKm: number | null
    avgHeartRateBpm: number | null
    maxHeartRateBpm: number | null
}

export interface HrPoint {
    /** Seconds since the activity started. */
    t: number
    bpm: number
}

export interface HrZones {
    secondsInZone: number[]
    zoneHighBoundariesBpm: number[]
}

export interface ParsedActivity {
    fileId: string
    sport: string
    subSport: string | null
    startTimeIso: string
    endTimeIso: string
    /** Calendar day the activity started, where the athlete was. */
    localDate: string
    durationSeconds: number
    distanceKm: number | null
    avgHeartRateBpm: number | null
    maxHeartRateBpm: number | null
    calories: number | null
    laps: ParsedLap[]
    hrSeries: HrPoint[]
    hrZones: HrZones | null
}

const HR_SERIES_STEP_SECONDS = 10

function iso(value: unknown): string | null {
    if (value == null) return null
    const d = value instanceof Date ? value : new Date(value as string | number)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function num(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function positive(value: unknown): number | null {
    const n = num(value)
    return n != null && n > 0 ? n : null
}

function km(metres: unknown): number | null {
    const m = positive(metres)
    return m == null ? null : Math.round(m) / 1000
}

function sumOrNull(values: Array<number | null>): number | null {
    const present = values.filter((v): v is number => v != null)
    return present.length === 0 ? null : present.reduce((a, b) => a + b, 0)
}

/** `activity.local_timestamp` is local wall-clock time encoded as if it were UTC. */
function localDateOf(startIso: string, activity: Record<string, unknown> | undefined): string {
    const utc = iso(activity?.timestamp)
    const local = iso(activity?.local_timestamp)
    const offsetMs = utc && local ? Date.parse(local) - Date.parse(utc) : 0
    return new Date(Date.parse(startIso) + offsetMs).toISOString().slice(0, 10)
}

function downsampleHr(records: Array<Record<string, unknown>>, startIso: string): HrPoint[] {
    const start = Date.parse(startIso)
    const points: HrPoint[] = []
    let nextT = 0
    for (const r of records) {
        const bpm = positive(r.heart_rate)
        const at = iso(r.timestamp)
        if (bpm == null || at == null) continue
        const t = Math.round((Date.parse(at) - start) / 1000)
        if (t < nextT) continue
        points.push({ t, bpm })
        nextT = t + HR_SERIES_STEP_SECONDS
    }
    return points
}

function hrZonesOf(entries: Array<Record<string, unknown>> | undefined): HrZones | null {
    const session = entries?.find(e => e.reference_mesg === 'session' && Array.isArray(e.time_in_hr_zone))
    if (!session) return null
    return {
        secondsInZone: (session.time_in_hr_zone as unknown[]).map(v => num(v) ?? 0),
        zoneHighBoundariesBpm: ((session.hr_zone_high_boundary as unknown[]) ?? []).map(v => num(v) ?? 0),
    }
}

function fileIdOf(bytes: Buffer, fileId: Record<string, unknown> | undefined): string {
    const serial = fileId?.serial_number
    const created = iso(fileId?.time_created)
    if (serial != null && created != null) {
        return `${String(fileId?.manufacturer ?? 'unknown')}:${String(serial)}:${created}`
    }
    return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

export async function parseFitFile(input: ArrayBuffer | Buffer): Promise<ParsedActivity> {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input)

    let data: Awaited<ReturnType<FitParser['parseAsync']>>
    try {
        // force: false turns on CRC checks, so a truncated export is rejected
        // instead of being imported as a shorter workout.
        data = await new FitParser({ force: false, mode: 'list' }).parseAsync(
            bytes as Buffer<ArrayBuffer>,
        )
    } catch {
        throw new FitImportError('not_fit')
    }

    const record = data as unknown as Record<string, unknown>
    const fileIds = record.file_ids as Array<Record<string, unknown>> | undefined
    const fileType = fileIds?.[0]?.type
    const sessions = (record.sessions ?? []) as Array<Record<string, unknown>>
    if (sessions.length === 0 || (fileType != null && fileType !== 'activity')) {
        throw new FitImportError('no_activity')
    }

    if (sessions.some(s => s.sub_sport === 'strength_training')) {
        throw new FitImportError('strength_activity')
    }

    const first = sessions[0]
    const startTimeIso = iso(first.start_time)
    const durationSeconds = sumOrNull(sessions.map(s => num(s.total_timer_time))) ?? 0
    if (startTimeIso == null || durationSeconds <= 0) {
        throw new FitImportError('no_activity')
    }

    const elapsedSeconds = sumOrNull(sessions.map(s => num(s.total_elapsed_time))) ?? durationSeconds
    const sports = new Set(sessions.map(s => String(s.sport ?? 'generic')))
    const activity = record.activity as Record<string, unknown> | undefined
    const records = (record.records ?? []) as Array<Record<string, unknown>>
    const laps = (record.laps ?? []) as Array<Record<string, unknown>>

    // Weighted so a multisport file does not report the average of its averages.
    const hrWeighted = sessions.reduce<{ sum: number; seconds: number }>((acc, s) => {
        const hr = positive(s.avg_heart_rate)
        const seconds = num(s.total_timer_time) ?? 0
        return hr == null ? acc : { sum: acc.sum + hr * seconds, seconds: acc.seconds + seconds }
    }, { sum: 0, seconds: 0 })
    const maxHrs = sessions.map(s => positive(s.max_heart_rate)).filter((v): v is number => v != null)

    return {
        fileId: fileIdOf(bytes, fileIds?.[0]),
        sport: sports.size === 1 ? [...sports][0] : 'multisport',
        subSport: sessions.length === 1 ? (first.sub_sport as string | undefined) ?? null : null,
        startTimeIso,
        endTimeIso: iso(activity?.timestamp) ?? new Date(Date.parse(startTimeIso) + elapsedSeconds * 1000).toISOString(),
        localDate: localDateOf(startTimeIso, activity),
        durationSeconds,
        distanceKm: km(sumOrNull(sessions.map(s => num(s.total_distance)))),
        avgHeartRateBpm: hrWeighted.seconds > 0 ? Math.round(hrWeighted.sum / hrWeighted.seconds) : null,
        maxHeartRateBpm: maxHrs.length > 0 ? Math.max(...maxHrs) : null,
        calories: sumOrNull(sessions.map(s => positive(s.total_calories))),
        laps: laps.map(l => ({
            startTime: iso(l.start_time),
            durationSeconds: num(l.total_timer_time) ?? 0,
            distanceKm: km(l.total_distance),
            avgHeartRateBpm: positive(l.avg_heart_rate),
            maxHeartRateBpm: positive(l.max_heart_rate),
        })),
        hrSeries: downsampleHr(records, startTimeIso),
        hrZones: hrZonesOf(record.time_in_zone as Array<Record<string, unknown>> | undefined),
    }
}
````

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/lib/ingestion/__tests__/fit-import.test.ts`
Expected: PASS, 14 tests

- [ ] **Step 7: Commit**

````bash
git add package.json \
  package-lock.json \
  src/lib/ingestion/fit-import.ts \
  src/lib/ingestion/__tests__/fit-fixture-builder.ts \
  src/lib/ingestion/__tests__/fit-import.test.ts \
  src/lib/ingestion/__tests__/fixtures
git commit -m "feat(ingestion): parse Garmin .fit activities" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 3: Max suggestion

**Files:**
- Create: `src/lib/training/max-suggestion.ts`
- Test: `src/lib/training/__tests__/max-suggestion.test.ts`

**Interfaces:**
- Consumes: `normalizeExerciseKey` and `MainLiftKey` from `@/lib/training/exercise-key`; `trainingMaxSkill.execute({ weightKg, reps, rpe? })`.
- Produces: `suggestMaxChanges(sets: LoggedSet[], currentMaxes: CurrentMaxes): MaxSuggestion[]`.
- Produces: `LoggedSet { exercise_name, actual_reps, actual_weight_kg, rir_actual }`; `CurrentMaxes = Record<string, { trainingMaxKg: number } | undefined>`; `MaxSuggestion { exercise, liftKey, currentKg, suggestedKg, evidence: { weightKg, reps, rirActual } }`.

- [ ] **Step 1: Write the failing tests**

The spec says "if a set suggests a move" without defining one. This plan's rule: upward only, at least 2.5 kg, sets of 10 reps or fewer, and only for a lift that already has a max. A light day never argues for lowering a max.

Create `src/lib/training/__tests__/max-suggestion.test.ts`:

````ts
import { describe, expect, it } from 'vitest'
import { suggestMaxChanges, type LoggedSet } from '../max-suggestion'

const set = (exercise_name: string, kg: number | null, reps: number | null, rir: number | null = null): LoggedSet => ({
    exercise_name, actual_weight_kg: kg, actual_reps: reps, rir_actual: rir,
})
const maxes = { back_squat: { trainingMaxKg: 100 }, bench_press: { trainingMaxKg: 80 } }

describe('suggestMaxChanges', () => {
    it('suggests a raise when a main-lift set beats the current max', () => {
        // 120 x 3: e1RM 132, TM 118.8 rounds to 119.
        expect(suggestMaxChanges([set('Back Squat', 120, 3)], maxes)).toEqual([{
            exercise: 'Back Squat',
            liftKey: 'back_squat',
            currentKg: 100,
            suggestedKg: 119,
            evidence: { weightKg: 120, reps: 3, rirActual: null },
        }])
    })

    it('counts reps in reserve as extra reps, matching recalibration', () => {
        // 120 x 3 @ RIR 2 estimates as 5 effective reps: e1RM 140, TM 126.
        expect(suggestMaxChanges([set('Back Squat', 120, 3, 2)], maxes)[0].suggestedKg).toBe(126)
    })

    it('keeps only the strongest evidence per lift, across spelling variants', () => {
        const out = suggestMaxChanges([
            set('Squat', 115, 3),
            set('Back Squat', 125, 3),
            set('Barbell Back Squat', 120, 3),
        ], maxes)
        expect(out).toHaveLength(1)
        expect(out[0]).toMatchObject({ exercise: 'Back Squat', suggestedKg: 124 })
    })

    it('never suggests lowering a max after a light day', () => {
        expect(suggestMaxChanges([set('Back Squat', 60, 5, 4)], maxes)).toEqual([])
    })

    it('stays quiet under one 2.5kg jump', () => {
        // 82.5 x 3: e1RM 90.75, TM 81.5, only 1.5kg above the current 80.
        expect(suggestMaxChanges([set('Bench Press', 82.5, 3)], maxes)).toEqual([])
    })

    it('ignores accessories that merely contain a main-lift word', () => {
        expect(suggestMaxChanges([set('Romanian Deadlift', 200, 5), set('Front Squat', 200, 3)], {
            ...maxes, deadlift: { trainingMaxKg: 100 },
        })).toEqual([])
    })

    it('ignores high-rep sets, where the estimate is unreliable', () => {
        expect(suggestMaxChanges([set('Back Squat', 120, 12)], maxes)).toEqual([])
    })

    it('ignores bodyweight sets and unlogged values', () => {
        expect(suggestMaxChanges([set('Back Squat', null, 5), set('Back Squat', 0, 5), set('Back Squat', 120, null)], maxes)).toEqual([])
    })

    it('offers nothing for a lift with no training max to move from', () => {
        expect(suggestMaxChanges([set('Deadlift', 200, 3)], maxes)).toEqual([])
    })
})
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/training/__tests__/max-suggestion.test.ts`
Expected: FAIL: `Failed to resolve import "../max-suggestion"`

- [ ] **Step 3: Implement**

Create `src/lib/training/max-suggestion.ts`:

````ts
/**
 * Pure: which main-lift training maxes do these logged sets argue for raising?
 *
 * Nothing here writes. A suggestion only becomes a training max when the athlete
 * accepts it. Lowering is deliberately never suggested: an off-programme session
 * is often a light day, and a light day is not evidence of lost strength.
 */

import { normalizeExerciseKey, type MainLiftKey } from '@/lib/training/exercise-key'
import { trainingMaxSkill } from '@/lib/skills/domains/strength/training-max-estimation'

/** Above this the rep-based estimate is too loose to move a training max. */
const MAX_REPS_FOR_ESTIMATE = 10
/** Smallest change worth interrupting the athlete for: one plate-pair jump. */
const MIN_INCREASE_KG = 2.5

export interface LoggedSet {
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
    rir_actual: number | null
}

export type CurrentMaxes = Record<string, { trainingMaxKg: number } | undefined>

export interface MaxSuggestion {
    exercise: string
    liftKey: MainLiftKey
    currentKg: number
    suggestedKg: number
    evidence: { weightKg: number; reps: number; rirActual: number | null }
}

export function suggestMaxChanges(sets: LoggedSet[], currentMaxes: CurrentMaxes): MaxSuggestion[] {
    const best = new Map<MainLiftKey, MaxSuggestion>()

    for (const set of sets) {
        const liftKey = normalizeExerciseKey(set.exercise_name)
        const weightKg = set.actual_weight_kg
        const reps = set.actual_reps
        if (!liftKey || weightKg == null || weightKg <= 0 || reps == null) continue
        if (reps < 1 || reps > MAX_REPS_FOR_ESTIMATE) continue

        const currentKg = currentMaxes[liftKey]?.trainingMaxKg
        if (currentKg == null) continue

        const rpe = set.rir_actual != null ? 10 - set.rir_actual : undefined
        const { trainingMax } = trainingMaxSkill.execute({ weightKg, reps, rpe })
        if (trainingMax - currentKg < MIN_INCREASE_KG) continue

        const held = best.get(liftKey)
        if (held && held.suggestedKg >= trainingMax) continue
        best.set(liftKey, {
            exercise: set.exercise_name,
            liftKey,
            currentKg,
            suggestedKg: trainingMax,
            evidence: { weightKg, reps, rirActual: set.rir_actual },
        })
    }

    return [...best.values()]
}
````

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/training/__tests__/max-suggestion.test.ts`
Expected: PASS, 9 tests

- [ ] **Step 5: Commit**

````bash
git add src/lib/training/max-suggestion.ts \
  src/lib/training/__tests__/max-suggestion.test.ts
git commit -m "feat(training): suggest training max raises from logged sets" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 4: Blank session actions and no-recalibration proof

**Files:**
- Create: `src/lib/actions/blank-session.actions.ts`, `src/lib/actions/blank-session.helpers.ts`, `src/lib/actions/pr-detection.helpers.ts`
- Modify: `src/lib/actions/logging.actions.ts:50-62`
- Modify: `src/lib/actions/recalibrate-from-top-set.actions.ts:80,96`
- Test: `src/lib/actions/__tests__/blank-session.actions.test.ts`, `blank-session.helpers.test.ts`, `recalibrate-from-top-set.test.ts`

**Interfaces:**
- Consumes: `createFakeSupabase` (Task 1); `suggestMaxChanges`, `MaxSuggestion` (Task 3); `setTrainingMax`, `TrainingMaxEntry`.
- Produces (actions): `getOpenBlankSession(): ActionResult<WorkoutWithSets | null>`; `startBlankSession(localDate: string): ActionResult<{ workoutId: string }>`; `addBlankSet(input: AddBlankSetInput): ActionResult<ExerciseSet>`; `deleteBlankSet(workoutId, setId): ActionResult<null>`; `endBlankSession(workoutId): ActionResult<EndBlankSessionResult>`; `discardBlankSession(workoutId): ActionResult<null>`; `acceptMaxChange(exercise, trainingMaxKg): ActionResult<TrainingMaxEntry>`. All async.
- Produces (types): `EndBlankSessionResult { durationMinutes, maxSuggestions: MaxSuggestion[] }`; `AddBlankSetInput { clientSetId, workoutId, exerciseName, actualReps, actualWeightKg, rirActual }`.
- Produces (helpers): `parseNumberInput(raw): number | null | 'invalid'`, `normalizeMovementName`, `escapeIlike`, `isLocalDate`, `validateSetInput`, `computeBlankCompletion`.
- Produces: `isWeightPR(supabase, userId, exerciseName, weightKg): Promise<boolean>`.

- [ ] **Step 1: Write the failing tests**

The proofs the spec requires are the two tests named in capitals. `endBlankSession` does not call `completeWorkout`: it does its own single completion write, and the file imports nothing that can advance the block. The spec's other option, skipping recalibration by source, is added too, so a blank row reaching `recalibrateFromTopSet` by any route stops there. The `w-blank` fixture has targets set on purpose: real blank sets have null targets and `pickTopSet` would skip them anyway, so without targets this test could not fail.

Create `src/lib/actions/__tests__/blank-session.helpers.test.ts`:

````ts
import { describe, expect, it } from 'vitest'
import {
    computeBlankCompletion,
    escapeIlike,
    isLocalDate,
    normalizeMovementName,
    parseNumberInput,
} from '../blank-session.helpers'

describe('parseNumberInput', () => {
    it.each([
        ['62.5', 62.5],
        ['62,5', 62.5],
        [' 100 ', 100],
        ['0', 0],
        ['.5', 0.5],
        ['62.', 62],
    ])('reads %s', (raw, expected) => {
        expect(parseNumberInput(raw)).toBe(expected)
    })

    it('reads empty as null, meaning bodyweight', () => {
        expect(parseNumberInput('   ')).toBeNull()
    })

    it.each(['abc', '1,2,3', '6 2', '-5', '1e3'])('rejects %s', raw => {
        expect(parseNumberInput(raw)).toBe('invalid')
    })
})

describe('computeBlankCompletion', () => {
    const base = { createdAt: '2026-11-02T18:00:00.000Z', scheduledDate: '2026-11-02' }

    it('ends at the last logged set, whatever order sets arrive in', () => {
        expect(computeBlankCompletion({
            ...base,
            setLoggedAts: ['2026-11-02T18:50:00.000Z', '2026-11-02T18:10:00.000Z'],
        })).toEqual({
            completedAtIso: '2026-11-02T18:50:00.000Z',
            completedDate: '2026-11-02',
            durationMinutes: 50,
        })
    })

    it('reports at least one minute for a single quick set', () => {
        expect(computeBlankCompletion({ ...base, setLoggedAts: [base.createdAt] }).durationMinutes).toBe(1)
    })
})

describe('small helpers', () => {
    it('normalizes movement names', () => {
        expect(normalizeMovementName('  Back   Squat ')).toBe('Back Squat')
    })

    it('escapes LIKE wildcards', () => {
        expect(escapeIlike('50%_a\\b')).toBe('50\\%\\_a\\\\b')
    })

    it('validates local dates', () => {
        expect(isLocalDate('2026-11-02')).toBe(true)
        expect(isLocalDate('02/11/2026')).toBe(false)
    })
})
````

Create `src/lib/actions/__tests__/blank-session.actions.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current, setTrainingMax, advanceBlockPointer, recalibrateFromTopSet } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    setTrainingMax: vi.fn(),
    advanceBlockPointer: vi.fn(),
    recalibrateFromTopSet: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('../training-maxes.actions', () => ({ setTrainingMax }))
vi.mock('../block-pointer.actions', () => ({ advanceBlockPointer }))
vi.mock('../recalibrate-from-top-set.actions', () => ({ recalibrateFromTopSet }))

import {
    acceptMaxChange,
    addBlankSet,
    deleteBlankSet,
    discardBlankSession,
    endBlankSession,
    getOpenBlankSession,
    startBlankSession,
} from '../blank-session.actions'

const openWorkout = {
    id: 'b1', user_id: 'u1', source: 'blank', modality: 'LIFTING', microcycle_id: null,
    session_inventory_id: null, is_completed: false, scheduled_date: '2026-11-02',
    created_at: '2026-11-02T18:00:00.000Z', name: 'Blank session',
}
const setInput = {
    clientSetId: 'set-1', workoutId: 'b1', exerciseName: 'Back Squat',
    actualReps: 5, actualWeightKg: 100, rirActual: 2,
}
const loggedSet = (over: Record<string, unknown> = {}) => ({
    id: 's1', workout_id: 'b1', user_id: 'u1', exercise_name: 'Back Squat', set_number: 1,
    actual_reps: 5, actual_weight_kg: 100, rir_actual: 2, logged_at: '2026-11-02T18:40:00.000Z',
    ...over,
})

function seed(tables: Record<string, Record<string, unknown>[]> = {}, userId?: string | null) {
    current.fake = createFakeSupabase({
        userId,
        tables: { workouts: [], exercise_sets: [], profiles: [{ id: 'u1', training_maxes: {} }], ...tables },
    })
    return current.fake
}

beforeEach(() => {
    vi.clearAllMocks()
    seed()
})

describe('startBlankSession', () => {
    it('creates a blank workout with no block link, on the client local date', async () => {
        const res = await startBlankSession('2026-11-02')
        expect(res.success).toBe(true)
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            source: 'blank', microcycle_id: null, session_inventory_id: null,
            modality: 'LIFTING', scheduled_date: '2026-11-02', is_completed: false,
        })
    })

    it('resumes the open session instead of opening a second', async () => {
        seed({ workouts: [openWorkout] })
        expect(await startBlankSession('2026-11-03')).toEqual({ success: true, data: { workoutId: 'b1' } })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })

    it('surfaces a failed insert', async () => {
        current.fake.failNext('workouts', 'insert', { message: 'db down' })
        expect(await startBlankSession('2026-11-02')).toEqual({ success: false, error: 'db down' })
    })

    it('surfaces a failed open-session read rather than opening a duplicate', async () => {
        current.fake.failNext('workouts', 'select', { message: 'read failed' })
        expect(await startBlankSession('2026-11-02')).toEqual({ success: false, error: 'read failed' })
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it('rejects a malformed date', async () => {
        expect((await startBlankSession('tomorrow')).success).toBe(false)
    })

    it('refuses an unauthenticated caller', async () => {
        seed({}, null)
        expect(await startBlankSession('2026-11-02')).toEqual({ success: false, error: 'Not authenticated' })
    })
})

describe('getOpenBlankSession', () => {
    it('ignores finished sessions and programmed workouts', async () => {
        seed({
            workouts: [
                { ...openWorkout, id: 'done', is_completed: true },
                { ...openWorkout, id: 'prog', source: 'programmed', microcycle_id: 'm1' },
            ],
        })
        expect(await getOpenBlankSession()).toEqual({ success: true, data: null })
    })

    it('returns the open session with its sets', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        const res = await getOpenBlankSession()
        expect(res.success && res.data?.exercise_sets).toHaveLength(1)
    })
})

describe('addBlankSet', () => {
    beforeEach(() => { seed({ workouts: [openWorkout] }) })

    it('inserts actuals only, leaving every target null', async () => {
        const res = await addBlankSet(setInput)
        expect(res.success).toBe(true)
        const row = current.fake.rows('exercise_sets')[0]
        expect(row).toMatchObject({
            id: 'set-1', exercise_name: 'Back Squat', set_number: 1,
            actual_reps: 5, actual_weight_kg: 100, rir_actual: 2,
        })
        expect(row.logged_at).toBeTruthy()
        for (const col of ['target_reps', 'target_weight_kg', 'target_rir', 'notes']) {
            expect(row[col] ?? null).toBeNull()
        }
    })

    it('numbers sets per movement', async () => {
        await addBlankSet(setInput)
        await addBlankSet({ ...setInput, clientSetId: 'set-2' })
        await addBlankSet({ ...setInput, clientSetId: 'set-3', exerciseName: 'Row' })
        expect(current.fake.rows('exercise_sets').map(s => s.set_number)).toEqual([1, 2, 1])
    })

    it('marks a heaviest-ever weight as a PR and a repeat as not', async () => {
        await addBlankSet(setInput)
        await addBlankSet({ ...setInput, clientSetId: 'set-2' })
        expect(current.fake.rows('exercise_sets').map(s => s.is_pr)).toEqual([true, false])
    })

    it('never marks a bodyweight set as a PR', async () => {
        await addBlankSet({ ...setInput, exerciseName: 'Pull-up', actualWeightKg: null })
        expect(current.fake.rows('exercise_sets')[0].is_pr).toBe(false)
    })

    it('joins existing history whatever the casing, and inherits its muscle group', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [
                loggedSet({ id: 'old', workout_id: 'other', exercise_name: 'Bench Press', muscle_group: 'chest' }),
            ],
        })
        await addBlankSet({ ...setInput, exerciseName: '  bench   press ' })
        expect(current.fake.rows('exercise_sets')[1]).toMatchObject({
            exercise_name: 'Bench Press', muscle_group: 'chest',
        })
    })

    it('treats LIKE wildcards in a name literally', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [loggedSet({ id: 'old', workout_id: 'other', exercise_name: 'Bench Press' })],
        })
        await addBlankSet({ ...setInput, exerciseName: 'Bench%' })
        expect(current.fake.rows('exercise_sets')[1].exercise_name).toBe('Bench%')
    })

    it('leaves muscle group null for a new movement', async () => {
        await addBlankSet({ ...setInput, exerciseName: 'Sled Drag' })
        expect(current.fake.rows('exercise_sets')[0].muscle_group).toBeNull()
    })

    it('is idempotent: a retry after a lost response neither duplicates nor fails', async () => {
        const first = await addBlankSet(setInput)
        const retry = await addBlankSet(setInput)
        expect(retry).toEqual(first)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it('returns the failure so the client can keep the set and offer retry', async () => {
        current.fake.failNext('exercise_sets', 'insert', { message: 'network' })
        expect(await addBlankSet(setInput)).toEqual({ success: false, error: 'network' })
    })

    it('still saves the set when the PR read fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        current.fake.failNext('exercise_sets', 'select')
        await addBlankSet(setInput)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it.each([
        ['zero reps', { actualReps: 0 }],
        ['fractional reps', { actualReps: 2.5 }],
        ['negative weight', { actualWeightKg: -5 }],
        ['an empty movement', { exerciseName: '   ' }],
    ])('rejects %s without writing', async (_label, over) => {
        const res = await addBlankSet({ ...setInput, ...over })
        expect(res.success).toBe(false)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('refuses to add to a programmed workout', async () => {
        seed({ workouts: [{ ...openWorkout, source: 'programmed', microcycle_id: 'm1' }] })
        expect((await addBlankSet(setInput)).success).toBe(false)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('refuses to add to a finished session', async () => {
        seed({ workouts: [{ ...openWorkout, is_completed: true }] })
        expect(await addBlankSet(setInput)).toEqual({ success: false, error: 'This session has already ended' })
    })
})

describe('deleteBlankSet', () => {
    it('deletes the mistaken set', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        expect((await deleteBlankSet('b1', 's1')).success).toBe(true)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it('leaves sets of a finished session alone', async () => {
        seed({ workouts: [{ ...openWorkout, is_completed: true }], exercise_sets: [loggedSet()] })
        expect((await deleteBlankSet('b1', 's1')).success).toBe(false)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it('surfaces a failed delete', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        current.fake.failNext('exercise_sets', 'delete', { message: 'nope' })
        expect(await deleteBlankSet('b1', 's1')).toEqual({ success: false, error: 'nope' })
    })
})

describe('endBlankSession', () => {
    const withSets = (maxes = {}) => seed({
        workouts: [openWorkout],
        exercise_sets: [loggedSet({ actual_weight_kg: 120, actual_reps: 3 })],
        profiles: [{ id: 'u1', training_maxes: maxes }],
        session_inventory: [{ id: 'inv1', user_id: 'u1', status: 'pending' }],
        block_pointer: [{ id: 'p1', user_id: 'u1', next_training_day: 2 }],
    })

    it('saves completion', async () => {
        withSets()
        expect((await endBlankSession('b1')).success).toBe(true)
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            is_completed: true,
            completed_date: '2026-11-02',
            completed_at: '2026-11-02T18:40:00.000Z',
            actual_duration_minutes: 40,
        })
    })

    it('NO TRAINING MAX WRITE: suggests a raise but changes nothing', async () => {
        withSets({ back_squat: { trainingMaxKg: 100 } })
        const res = await endBlankSession('b1')
        expect(res.success && res.data.maxSuggestions).toHaveLength(1)
        expect(setTrainingMax).not.toHaveBeenCalled()
        expect(recalibrateFromTopSet).not.toHaveBeenCalled()
        expect(current.fake.wrote('profiles')).toBe(false)
        expect(current.fake.wrote('athlete_capabilities')).toBe(false)
        expect(current.fake.rows('profiles')[0].training_maxes).toEqual({ back_squat: { trainingMaxKg: 100 } })
    })

    it('BLOCK UNTOUCHED: no pointer advance, inventory or intervention writes', async () => {
        withSets()
        await endBlankSession('b1')
        expect(advanceBlockPointer).not.toHaveBeenCalled()
        expect(current.fake.wrote('session_inventory')).toBe(false)
        expect(current.fake.wrote('block_pointer')).toBe(false)
        expect(current.fake.wrote('ai_coach_interventions')).toBe(false)
        expect(current.fake.rows('session_inventory')[0].status).toBe('pending')
    })

    it('uses the last logged set, so a session left open overnight stays sane', async () => {
        seed({
            workouts: [openWorkout],
            exercise_sets: [loggedSet()],
        })
        vi.useFakeTimers({ now: new Date('2026-11-03T09:00:00.000Z') })
        await endBlankSession('b1')
        vi.useRealTimers()
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            actual_duration_minutes: 40, completed_date: '2026-11-02',
        })
    })

    it('refuses to end a session with no sets and leaves it open', async () => {
        seed({ workouts: [openWorkout] })
        const res = await endBlankSession('b1')
        expect(res).toEqual({ success: false, error: 'No sets logged. Add a set, or discard this session.' })
        expect(current.fake.rows('workouts')[0].is_completed).toBe(false)
    })

    it('a double tap succeeds without rewriting the saved session', async () => {
        withSets()
        await endBlankSession('b1')
        const writes = current.fake.writes.length
        expect((await endBlankSession('b1')).success).toBe(true)
        expect(current.fake.writes.length).toBe(writes)
    })

    it('surfaces a failed completion write', async () => {
        withSets()
        current.fake.failNext('workouts', 'update', { message: 'write failed' })
        expect(await endBlankSession('b1')).toEqual({ success: false, error: 'write failed' })
    })

    it('stays saved if the suggestion read fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        withSets()
        current.fake.failNext('profiles', 'select')
        const res = await endBlankSession('b1')
        expect(res.success && res.data.maxSuggestions).toEqual([])
        expect(current.fake.rows('workouts')[0].is_completed).toBe(true)
    })

    it('refuses a programmed workout', async () => {
        seed({ workouts: [{ ...openWorkout, source: 'programmed', microcycle_id: 'm1' }] })
        expect((await endBlankSession('b1')).success).toBe(false)
    })
})

describe('discardBlankSession', () => {
    it('deletes the workout and its sets', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        expect((await discardBlankSession('b1')).success).toBe(true)
        expect(current.fake.rows('workouts')).toHaveLength(0)
        expect(current.fake.rows('exercise_sets')).toHaveLength(0)
    })

    it.each([
        ['a finished session', { is_completed: true }],
        ['a programmed workout', { source: 'programmed', microcycle_id: 'm1' }],
    ])('refuses %s', async (_label, over) => {
        seed({ workouts: [{ ...openWorkout, ...over }], exercise_sets: [loggedSet()] })
        expect((await discardBlankSession('b1')).success).toBe(false)
        expect(current.fake.rows('workouts')).toHaveLength(1)
        expect(current.fake.rows('exercise_sets')).toHaveLength(1)
    })

    it('stops if the set delete fails, leaving the session resumable', async () => {
        seed({ workouts: [openWorkout], exercise_sets: [loggedSet()] })
        current.fake.failNext('exercise_sets', 'delete', { message: 'nope' })
        expect(await discardBlankSession('b1')).toEqual({ success: false, error: 'nope' })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })
})

describe('acceptMaxChange', () => {
    it('calls setTrainingMax once with the accepted value', async () => {
        setTrainingMax.mockResolvedValue({ trainingMaxKg: 119, updatedAt: 'now', source: 'intervention_response' })
        expect((await acceptMaxChange('Back Squat', 119)).success).toBe(true)
        expect(setTrainingMax).toHaveBeenCalledExactlyOnceWith({
            exercise: 'Back Squat', trainingMaxKg: 119, source: 'intervention_response',
        })
    })

    it('reports a lift that carries no max', async () => {
        setTrainingMax.mockResolvedValue(null)
        expect((await acceptMaxChange('Curl', 20)).success).toBe(false)
    })

    it('turns a thrown write into a visible failure', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        setTrainingMax.mockRejectedValue(new Error('db'))
        expect(await acceptMaxChange('Back Squat', 119)).toEqual({ success: false, error: 'Could not update the training max' })
    })

    it('rejects a nonsense value without writing', async () => {
        expect((await acceptMaxChange('Back Squat', 0)).success).toBe(false)
        expect(setTrainingMax).not.toHaveBeenCalled()
    })
})
````

Patch `src/lib/actions/__tests__/recalibrate-from-top-set.test.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/__tests__/recalibrate-from-top-set.test.ts
+++ b/src/lib/actions/__tests__/recalibrate-from-top-set.test.ts
@@ -45,6 +45,16 @@
                     { exercise_name: 'Bench', set_number: 1,
                       target_weight_kg: 80, target_reps: 5,
                       actual_weight_kg: 80, actual_reps: 5, rpe_actual: 8 }
+                ]
+            }],
+            ['w-blank', {
+                id: 'w-blank', user_id: 'u1', modality: 'LIFTING', source: 'blank',
+                microcycle_id: null, session_inventory_id: null,
+                exercise_sets: [
+                    // Targets set on purpose: only the source guard can stop this one.
+                    { exercise_name: 'Back Squat', set_number: 1,
+                      target_weight_kg: 100, target_reps: 5,
+                      actual_weight_kg: 120, actual_reps: 5, rpe_actual: 8 }
                 ]
             }],
             ['w-cardio', {
@@ -146,6 +156,13 @@
         setTrainingMaxCalls.length = 0
         tierOverride.value = 'logged'
         vi.clearAllMocks()
+    })
+
+    it('never recalibrates a blank session, even with usable sets', async () => {
+        const summary = await recalibrateFromTopSet('w-blank')
+        expect(summary).toEqual([])
+        expect(recalibrationCalls).toEqual([])
+        expect(setTrainingMaxCalls).toEqual([])
     })
 
     it('fires one evaluateRecalibration per distinct exercise in a LIFTING workout', async () => {
PATCH
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/actions/__tests__/blank-session src/lib/actions/__tests__/recalibrate-from-top-set.test.ts`
Expected: FAIL: unresolved `../blank-session.actions` and `../blank-session.helpers`; `never recalibrates a blank session` fails with a non-empty summary

- [ ] **Step 3: Write the helpers**

Create `src/lib/actions/blank-session.helpers.ts`:

````ts
/**
 * Sync helpers and types for blank-session.actions.ts. 'use server' files may
 * only export async functions, so everything else lives here.
 */

const MAX_REPS = 1000
const MAX_WEIGHT_KG = 9999.99 // exercise_sets.actual_weight_kg is NUMERIC(6,2)

export interface AddBlankSetInput {
    /** Client-generated UUID. Makes a retry after a lost response idempotent. */
    clientSetId: string
    workoutId: string
    exerciseName: string
    actualReps: number
    actualWeightKg: number | null
    rirActual: number | null
}

export function isLocalDate(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
}

/** Trims and collapses whitespace. Returns '' for a blank name. */
export function normalizeMovementName(raw: string): string {
    return raw.trim().replace(/\s+/g, ' ')
}

/** Escapes LIKE wildcards so `ilike` is a case-insensitive exact match. */
export function escapeIlike(value: string): string {
    return value.replace(/[\\%_]/g, c => `\\${c}`)
}

/**
 * Reads a number typed on a phone. Portuguese keyboards produce "62,5" from
 * inputMode="decimal", so a comma is a decimal point here. Empty is null, which
 * for weight means bodyweight.
 */
export function parseNumberInput(raw: string): number | null | 'invalid' {
    const text = raw.trim().replace(',', '.')
    if (text === '') return null
    if (!/^\d*\.?\d+$|^\d+\.$/.test(text)) return 'invalid'
    return Number(text)
}

export function validateSetInput(input: AddBlankSetInput): string | null {
    if (!normalizeMovementName(input.exerciseName)) return 'Enter a movement name'
    if (!Number.isInteger(input.actualReps) || input.actualReps < 1 || input.actualReps > MAX_REPS) {
        return 'Reps must be a whole number of at least 1'
    }
    if (input.actualWeightKg != null) {
        if (!Number.isFinite(input.actualWeightKg) || input.actualWeightKg < 0 || input.actualWeightKg > MAX_WEIGHT_KG) {
            return 'Weight is out of range'
        }
    }
    if (input.rirActual != null && (input.rirActual < 0 || input.rirActual > 10)) {
        return 'RIR is out of range'
    }
    return null
}

export interface BlankCompletion {
    completedAtIso: string
    completedDate: string
    durationMinutes: number
}

/**
 * A session left open overnight must not read as a 14-hour workout, so the session
 * ends at its last logged set, on the day it was scheduled, not when End was tapped.
 */
export function computeBlankCompletion(args: {
    createdAt: string
    scheduledDate: string
    setLoggedAts: string[]
}): BlankCompletion {
    const started = Date.parse(args.createdAt)
    const last = Math.max(...args.setLoggedAts.map(t => Date.parse(t)))
    return {
        completedAtIso: new Date(last).toISOString(),
        completedDate: args.scheduledDate,
        durationMinutes: Math.max(1, Math.round((last - started) / 60_000)),
    }
}
````

- [ ] **Step 4: Extract PR detection**

`updateExerciseSet` and `addBlankSet` must agree. One deliberate change: a bodyweight set is no longer a "first logged" PR. `is_pr` readers filter on weight, so nothing visible changes on the programmed path, and the old unchecked read is now checked.

Create `src/lib/actions/pr-detection.helpers.ts`:

````ts
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * True when `weightKg` beats every previously logged weight for this exact
 * exercise_name. First logged weight counts as a PR. Bodyweight sets (null or 0)
 * never do: there is no load to compare, and `is_pr` readers filter on weight.
 *
 * A failed read returns false rather than blocking the athlete's set: the set
 * matters more than the badge.
 */
export async function isWeightPR(
    supabase: SupabaseClient,
    userId: string,
    exerciseName: string,
    weightKg: number | null,
): Promise<boolean> {
    if (weightKg == null || weightKg <= 0) return false

    const { data, error } = await supabase
        .from('exercise_sets')
        .select('actual_weight_kg')
        .eq('user_id', userId)
        .eq('exercise_name', exerciseName)
        .not('actual_weight_kg', 'is', null)
        .order('actual_weight_kg', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) {
        console.error('[isWeightPR] read failed', error)
        return false
    }
    return data ? weightKg > (data.actual_weight_kg ?? 0) : true
}
````

Patch `src/lib/actions/logging.actions.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/logging.actions.ts
+++ b/src/lib/actions/logging.actions.ts
@@ -5,6 +5,7 @@
 import type { ExerciseSet, CardioLog, RuckingLog, ConditioningLog } from '@/lib/types/database.types'
 import { revalidatePath } from 'next/cache'
 import { calculateRPVolumeLandmarks, calculateWeeklyVolumeTarget } from '@/lib/training/methodology-helpers'
+import { isWeightPR } from './pr-detection.helpers'
 
 // ─── Update Pre-Scaffolded Set ───────────────────────────────────────────────
 
@@ -46,20 +47,7 @@
         return { success: false, error: fetchError?.message ?? 'Set not found' }
     }
 
-    // PR detection: check if this is the heaviest weight logged for this exercise
-    const { data: prCheck } = await supabase
-        .from('exercise_sets')
-        .select('actual_weight_kg')
-        .eq('user_id', user.id)
-        .eq('exercise_name', existingSet.exercise_name)
-        .not('actual_weight_kg', 'is', null)
-        .order('actual_weight_kg', { ascending: false })
-        .limit(1)
-        .maybeSingle()
-
-    const isPR = prCheck
-        ? (input.actualWeightKg ?? 0) > (prCheck.actual_weight_kg ?? 0)
-        : true // First logged set is always a PR
+    const isPR = await isWeightPR(supabase, user.id, existingSet.exercise_name, input.actualWeightKg)
 
     const { data: updatedSet, error } = await supabase
         .from('exercise_sets')
PATCH
````

- [ ] **Step 5: Write the actions**

Create `src/lib/actions/blank-session.actions.ts`:

````ts
'use server'

/**
 * Blank sessions: off-programme lifting built set by set.
 *
 * A blank workout has source='blank', no microcycle and no session_inventory row.
 * This file deliberately never imports completeWorkout, advanceBlockPointer or
 * recalibrateFromTopSet: finishing a blank session must not touch block progress,
 * pending sessions or a training max.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult, WorkoutWithSets } from '@/lib/types/training.types'
import type { ExerciseSet } from '@/lib/types/database.types'
import { suggestMaxChanges, type MaxSuggestion } from '@/lib/training/max-suggestion'
import { setTrainingMax, type TrainingMaxEntry } from './training-maxes.actions'
import { isWeightPR } from './pr-detection.helpers'
import {
    computeBlankCompletion,
    escapeIlike,
    isLocalDate,
    normalizeMovementName,
    validateSetInput,
    type AddBlankSetInput,
} from './blank-session.helpers'

type Supabase = Awaited<ReturnType<typeof createClient>>

const UNIQUE_VIOLATION = '23505'

async function getAuthed(): Promise<{ supabase: Supabase; userId: string } | null> {
    const supabase = await createClient()
    const { data: { user }, error } = await supabase.auth.getUser()
    if (error || !user) return null
    return { supabase, userId: user.id }
}

/** Loads a workout only if it is this user's open blank session. */
async function loadOpenBlank(
    supabase: Supabase,
    userId: string,
    workoutId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
    const { data, error } = await supabase
        .from('workouts')
        .select('id, source, is_completed')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (error) return { ok: false, error: error.message }
    if (!data || data.source !== 'blank') return { ok: false, error: 'Blank session not found' }
    if (data.is_completed) return { ok: false, error: 'This session has already ended' }
    return { ok: true }
}

export async function getOpenBlankSession(): Promise<ActionResult<WorkoutWithSets | null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }

    const { data, error } = await auth.supabase
        .from('workouts')
        .select('*, exercise_sets (*)')
        .eq('user_id', auth.userId)
        .eq('source', 'blank')
        .eq('modality', 'LIFTING')
        .eq('is_completed', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) return { success: false, error: error.message }
    return { success: true, data: data as WorkoutWithSets | null }
}

/**
 * Opens a blank lifting session, or returns the one already open: a second tap,
 * or a stale tab, must resume rather than strand a session.
 * `localDate` comes from the client, which knows the athlete's timezone.
 */
export async function startBlankSession(
    localDate: string,
): Promise<ActionResult<{ workoutId: string }>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    if (!isLocalDate(localDate)) return { success: false, error: 'Invalid session date' }

    const open = await getOpenBlankSession()
    if (!open.success) return open
    if (open.data) return { success: true, data: { workoutId: open.data.id } }

    const { data, error } = await auth.supabase
        .from('workouts')
        .insert({
            user_id: auth.userId,
            source: 'blank',
            microcycle_id: null,
            session_inventory_id: null,
            modality: 'LIFTING',
            name: 'Blank session',
            scheduled_date: localDate,
            is_allocated: true,
            is_completed: false,
        })
        .select('id')
        .single()

    if (error || !data) {
        return { success: false, error: error?.message ?? 'Could not start the session' }
    }

    revalidatePath('/dashboard')
    return { success: true, data: { workoutId: data.id } }
}

/**
 * Finds the spelling this athlete already uses, so "bench press" joins the
 * "Bench Press" history (PRs key on exact name), and the muscle group of its most
 * recent logged use. A failed lookup keeps the set with the name as typed.
 */
async function lookupMovement(
    supabase: Supabase,
    userId: string,
    name: string,
): Promise<{ name: string; muscleGroup: string | null }> {
    const { data, error } = await supabase
        .from('exercise_sets')
        .select('exercise_name, muscle_group')
        .eq('user_id', userId)
        .ilike('exercise_name', escapeIlike(name))
        .not('logged_at', 'is', null)
        .order('logged_at', { ascending: false })
        .limit(1)
        .maybeSingle()

    if (error) {
        console.error('[addBlankSet] movement lookup failed', error)
        return { name, muscleGroup: null }
    }
    return { name: data?.exercise_name ?? name, muscleGroup: data?.muscle_group ?? null }
}

export async function addBlankSet(input: AddBlankSetInput): Promise<ActionResult<ExerciseSet>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const invalid = validateSetInput(input)
    if (invalid) return { success: false, error: invalid }

    const open = await loadOpenBlank(supabase, userId, input.workoutId)
    if (!open.ok) return { success: false, error: open.error }

    const movement = await lookupMovement(supabase, userId, normalizeMovementName(input.exerciseName))

    const { data: lastSet, error: lastErr } = await supabase
        .from('exercise_sets')
        .select('set_number')
        .eq('workout_id', input.workoutId)
        .eq('user_id', userId)
        .eq('exercise_name', movement.name)
        .order('set_number', { ascending: false })
        .limit(1)
        .maybeSingle()
    if (lastErr) return { success: false, error: lastErr.message }

    const isPr = await isWeightPR(supabase, userId, movement.name, input.actualWeightKg)

    const { data: inserted, error: insertErr } = await supabase
        .from('exercise_sets')
        .insert({
            id: input.clientSetId,
            workout_id: input.workoutId,
            user_id: userId,
            exercise_name: movement.name,
            muscle_group: movement.muscleGroup,
            set_number: (lastSet?.set_number ?? 0) + 1,
            actual_reps: input.actualReps,
            actual_weight_kg: input.actualWeightKg,
            rir_actual: input.rirActual,
            is_pr: isPr,
            logged_at: new Date().toISOString(),
        })
        .select()
        .single()

    if (insertErr?.code === UNIQUE_VIOLATION) {
        // The earlier attempt reached the database and only its response was lost.
        const { data: existing, error: readErr } = await supabase
            .from('exercise_sets')
            .select('*')
            .eq('id', input.clientSetId)
            .eq('user_id', userId)
            .single()
        if (readErr || !existing) {
            return { success: false, error: readErr?.message ?? 'Could not confirm the set' }
        }
        return { success: true, data: existing }
    }
    if (insertErr || !inserted) {
        return { success: false, error: insertErr?.message ?? 'Could not save the set' }
    }
    return { success: true, data: inserted }
}

export async function deleteBlankSet(
    workoutId: string,
    setId: string,
): Promise<ActionResult<null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const open = await loadOpenBlank(supabase, userId, workoutId)
    if (!open.ok) return { success: false, error: open.error }

    const { error } = await supabase
        .from('exercise_sets')
        .delete()
        .eq('id', setId)
        .eq('workout_id', workoutId)
        .eq('user_id', userId)

    if (error) return { success: false, error: error.message }
    return { success: true, data: null }
}

export interface EndBlankSessionResult {
    durationMinutes: number
    maxSuggestions: MaxSuggestion[]
}

/**
 * Saves the session as complete, then reads current maxes to build suggestions.
 * Suggestions are best-effort: a failed read must not undo a saved session.
 * A second call (double tap, retry) reports the saved session and changes nothing.
 */
export async function endBlankSession(
    workoutId: string,
): Promise<ActionResult<EndBlankSessionResult>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const { data: workout, error: readErr } = await supabase
        .from('workouts')
        .select('*, exercise_sets (*)')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (readErr) return { success: false, error: readErr.message }
    if (!workout || workout.source !== 'blank') {
        return { success: false, error: 'Blank session not found' }
    }
    if (workout.is_completed) {
        return {
            success: true,
            data: { durationMinutes: workout.actual_duration_minutes ?? 0, maxSuggestions: [] },
        }
    }

    const sets = (workout.exercise_sets ?? []) as ExerciseSet[]
    const logged = sets.filter(s => s.actual_reps != null && s.logged_at != null)
    if (logged.length === 0) {
        return { success: false, error: 'No sets logged. Add a set, or discard this session.' }
    }

    const completion = computeBlankCompletion({
        createdAt: workout.created_at,
        scheduledDate: workout.scheduled_date,
        setLoggedAts: logged.map(s => s.logged_at as string),
    })

    const { error: updateErr } = await supabase
        .from('workouts')
        .update({
            is_completed: true,
            completed_at: completion.completedAtIso,
            completed_date: completion.completedDate,
            actual_duration_minutes: completion.durationMinutes,
        })
        .eq('id', workoutId)
        .eq('user_id', userId)
        .eq('source', 'blank')
        .eq('is_completed', false)
    if (updateErr) return { success: false, error: updateErr.message }

    let maxSuggestions: MaxSuggestion[] = []
    const { data: profile, error: profileErr } = await supabase
        .from('profiles')
        .select('training_maxes')
        .eq('id', userId)
        .maybeSingle()
    if (profileErr) {
        console.error('[endBlankSession] training max read failed', profileErr)
    } else {
        maxSuggestions = suggestMaxChanges(
            logged,
            (profile?.training_maxes ?? {}) as Record<string, { trainingMaxKg: number }>,
        )
    }

    revalidatePath('/dashboard')
    revalidatePath('/data')
    return { success: true, data: { durationMinutes: completion.durationMinutes, maxSuggestions } }
}

/** Deletes an open blank session. A finished one is history and cannot be discarded. */
export async function discardBlankSession(workoutId: string): Promise<ActionResult<null>> {
    const auth = await getAuthed()
    if (!auth) return { success: false, error: 'Not authenticated' }
    const { supabase, userId } = auth

    const open = await loadOpenBlank(supabase, userId, workoutId)
    if (!open.ok) return { success: false, error: open.error }

    const { error: setsErr } = await supabase
        .from('exercise_sets')
        .delete()
        .eq('workout_id', workoutId)
        .eq('user_id', userId)
    if (setsErr) return { success: false, error: setsErr.message }

    const { error } = await supabase
        .from('workouts')
        .delete()
        .eq('id', workoutId)
        .eq('user_id', userId)
        .eq('source', 'blank')
        .eq('is_completed', false)
    if (error) return { success: false, error: error.message }

    revalidatePath('/dashboard')
    return { success: true, data: null }
}

/**
 * The only path from a blank session to a training max, reached only when the
 * athlete taps accept. `intervention_response` is the existing source for an
 * athlete-confirmed change.
 */
export async function acceptMaxChange(
    exercise: string,
    trainingMaxKg: number,
): Promise<ActionResult<TrainingMaxEntry>> {
    if (!Number.isFinite(trainingMaxKg) || trainingMaxKg <= 0) {
        return { success: false, error: 'Invalid training max' }
    }
    try {
        const entry = await setTrainingMax({ exercise, trainingMaxKg, source: 'intervention_response' })
        if (!entry) return { success: false, error: `${exercise} does not carry a training max` }
        revalidatePath('/dashboard')
        return { success: true, data: entry }
    } catch (err) {
        console.error('[acceptMaxChange]', err)
        return { success: false, error: 'Could not update the training max' }
    }
}
````

- [ ] **Step 6: Guard recalibration**

Patch `src/lib/actions/recalibrate-from-top-set.actions.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/recalibrate-from-top-set.actions.ts
+++ b/src/lib/actions/recalibrate-from-top-set.actions.ts
@@ -77,7 +77,7 @@
     const { data: workout, error: workoutErr } = await supabase
         .from('workouts')
         .select(`
-            id, modality, microcycle_id, session_inventory_id,
+            id, modality, source, microcycle_id, session_inventory_id,
             exercise_sets (
                 id, exercise_name, set_number,
                 target_weight_kg, target_reps,
@@ -93,6 +93,8 @@
         return summary
     }
     if (!workout || workout.modality !== 'LIFTING') return summary
+    // Blank sessions never move a training max automatically: the athlete is asked.
+    if (workout.source === 'blank') return summary
 
     // Look up mesocycle_id + week_number from session_inventory (if linked)
     let mesocycleId: string | undefined
PATCH
````

- [ ] **Step 7: Run the tests**

Run: `npx vitest run src/lib/actions`
Expected: PASS, including the existing `prescription-ownership`, `recalibrate-from-top-set` and `log-off-plan` suites

- [ ] **Step 8: Commit**

````bash
git add src/lib/actions/blank-session.actions.ts \
  src/lib/actions/blank-session.helpers.ts \
  src/lib/actions/pr-detection.helpers.ts \
  src/lib/actions/logging.actions.ts \
  src/lib/actions/recalibrate-from-top-set.actions.ts \
  src/lib/actions/__tests__/blank-session.actions.test.ts \
  src/lib/actions/__tests__/blank-session.helpers.test.ts \
  src/lib/actions/__tests__/recalibrate-from-top-set.test.ts
git commit -m "feat(session): blank session actions, never touching block or training max" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 5: Movement suggestions

**Files:**
- Modify: `src/lib/actions/blank-session.actions.ts`, `src/lib/actions/blank-session.helpers.ts`
- Test: `src/lib/actions/__tests__/blank-session-suggestions.test.ts`

**Interfaces:**
- Consumes: `createFakeSupabase`; `getAuthed` inside `blank-session.actions.ts`.
- Produces: `getMovementSuggestions(): ActionResult<MovementSuggestion[]>`; `MovementSuggestion { name: string; muscleGroup: string | null }`, exported from `blank-session.helpers.ts`.

- [ ] **Step 1: Write the failing test**

Create `src/lib/actions/__tests__/blank-session-suggestions.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { getMovementSuggestions } from '../blank-session.actions'

const loggedSet = (over: Record<string, unknown>) => ({
    workout_id: 'b1', user_id: 'u1', actual_reps: 5, logged_at: '2026-11-02T18:40:00.000Z', ...over,
})

function seed(tables: Record<string, Record<string, unknown>[]>) {
    current.fake = createFakeSupabase({ tables })
}

beforeEach(() => seed({ exercise_sets: [] }))

describe('getMovementSuggestions', () => {
    it('returns distinct names, most recent first, collapsing case variants', async () => {
        seed({
            exercise_sets: [
                loggedSet({ id: '1', exercise_name: 'Squat', logged_at: '2026-10-01T00:00:00Z', muscle_group: 'legs' }),
                loggedSet({ id: '2', exercise_name: 'Bench Press', logged_at: '2026-10-03T00:00:00Z', muscle_group: 'chest' }),
                loggedSet({ id: '3', exercise_name: 'bench press', logged_at: '2026-10-02T00:00:00Z' }),
                loggedSet({ id: '4', exercise_name: 'Planned Only', actual_reps: null }),
            ],
        })
        expect(await getMovementSuggestions()).toEqual({
            success: true,
            data: [
                { name: 'Bench Press', muscleGroup: 'chest' },
                { name: 'Squat', muscleGroup: 'legs' },
            ],
        })
    })

    it('surfaces a failed read', async () => {
        current.fake.failNext('exercise_sets', 'select', { message: 'nope' })
        expect(await getMovementSuggestions()).toEqual({ success: false, error: 'nope' })
    })
})
````

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/lib/actions/__tests__/blank-session-suggestions.test.ts`
Expected: FAIL: `getMovementSuggestions is not a function`

- [ ] **Step 3: Implement**

Patch `src/lib/actions/blank-session.helpers.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/blank-session.helpers.ts
+++ b/src/lib/actions/blank-session.helpers.ts
@@ -14,6 +14,11 @@
     actualReps: number
     actualWeightKg: number | null
     rirActual: number | null
+}
+
+export interface MovementSuggestion {
+    name: string
+    muscleGroup: string | null
 }
 
 export function isLocalDate(value: string): boolean {
PATCH
````

Patch `src/lib/actions/blank-session.actions.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/blank-session.actions.ts
+++ b/src/lib/actions/blank-session.actions.ts
@@ -23,6 +23,7 @@
     normalizeMovementName,
     validateSetInput,
     type AddBlankSetInput,
+    type MovementSuggestion,
 } from './blank-session.helpers'
 
 type Supabase = Awaited<ReturnType<typeof createClient>>
@@ -334,6 +335,34 @@
     return { success: true, data: null }
 }
 
+/** The athlete's distinct movements, most recent first. Case variants collapse to one. */
+export async function getMovementSuggestions(): Promise<ActionResult<MovementSuggestion[]>> {
+    const auth = await getAuthed()
+    if (!auth) return { success: false, error: 'Not authenticated' }
+
+    // 1000 is PostgREST's default row cap; roughly the last 50 sessions of sets.
+    const { data, error } = await auth.supabase
+        .from('exercise_sets')
+        .select('exercise_name, muscle_group')
+        .eq('user_id', auth.userId)
+        .not('actual_reps', 'is', null)
+        .not('logged_at', 'is', null)
+        .order('logged_at', { ascending: false })
+        .limit(1000)
+
+    if (error) return { success: false, error: error.message }
+
+    const seen = new Set<string>()
+    const suggestions: MovementSuggestion[] = []
+    for (const row of data ?? []) {
+        const key = row.exercise_name.toLowerCase()
+        if (seen.has(key)) continue
+        seen.add(key)
+        suggestions.push({ name: row.exercise_name, muscleGroup: row.muscle_group })
+    }
+    return { success: true, data: suggestions }
+}
+
 /**
  * The only path from a blank session to a training max, reached only when the
  * athlete taps accept. `intervention_response` is the existing source for an
PATCH
````

- [ ] **Step 4: Run the test**

Run: `npx vitest run src/lib/actions/__tests__/blank-session-suggestions.test.ts`
Expected: PASS, 2 tests

- [ ] **Step 5: Commit**

````bash
git add src/lib/actions/blank-session.actions.ts \
  src/lib/actions/blank-session.helpers.ts \
  src/lib/actions/__tests__/blank-session-suggestions.test.ts
git commit -m "feat(session): movement suggestions from own history" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 6: Ranking AI and persistence

**Files:**
- Create: `src/lib/ai/schemas/session-ranking.ts`, `src/lib/ai/prompts/session-ranking.ts`, `src/lib/ai/session-ranking.ts`, `src/lib/actions/session-ranking.actions.ts`
- Test: `src/lib/ai/__tests__/session-ranking.test.ts`, `src/lib/actions/__tests__/session-ranking.actions.test.ts`

**Interfaces:**
- Consumes: `generateStructuredResponse` from `@/lib/ai/client`; `garminSevenDayTrends`; columns from Task 1.
- Produces: `SessionRankingSchema`, `SessionRanking { score, verdict, weekFit }`.
- Produces: `loadRankingContext(supabase, userId, workoutId): Promise<RankingContext>` (throws on a failed read); `scoreSession(ctx, now?): ActionResult<SessionRanking & { model }>`.
- Produces: `rankSession(workoutId): ActionResult<SessionRankingView>`, also the retry entry point; `getSessionRanking(workoutId): ActionResult<SessionRankingView | null>`; `SessionRankingView { score, verdict, weekFit, rankedAt }`.

- [ ] **Step 1: Write the failing tests**

Review Focus 4 lives here. `weekFit` is forced to null in code, not just requested in the prompt. Scoring uses the default model in `client.ts`, one schema retry and 600 tokens, to stay inside the page's 60s. `rankSession` reads and writes only `session_assessments`, which is what makes a failure harmless, and its `upsert` carries only ranking columns, so existing athlete feedback on the row survives.

Create `src/lib/ai/__tests__/session-ranking.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { generateStructuredResponse, garminSevenDayTrends } = vi.hoisted(() => ({
    generateStructuredResponse: vi.fn(),
    garminSevenDayTrends: vi.fn(),
}))
vi.mock('@/lib/ai/client', () => ({ generateStructuredResponse }))
vi.mock('@/lib/analytics/health/garmin-trends', () => ({ garminSevenDayTrends }))

import { loadRankingContext, scoreSession } from '../session-ranking'
import { buildRankingSystemPrompt, buildRankingUserPrompt, type RankingContext } from '../prompts/session-ranking'
import { SessionRankingSchema } from '../schemas/session-ranking'

const lifting = {
    id: 'b1', user_id: 'u1', name: 'Blank session', modality: 'LIFTING', source: 'blank',
    scheduled_date: '2026-11-02', is_completed: true,
}
const set = (over: Record<string, unknown>) => ({
    id: 's', workout_id: 'b1', user_id: 'u1', exercise_name: 'Back Squat', set_number: 1,
    actual_reps: 5, actual_weight_kg: 100, rir_actual: 2, is_pr: false,
    logged_at: '2026-11-02T18:00:00.000Z', ...over,
})
const activeBlock = {
    mesocycles: [{ id: 'm1', user_id: 'u1', name: 'Block 7', goal: 'STRENGTH', week_count: 6, is_active: true }],
    microcycles: [{
        id: 'mc3', user_id: 'u1', mesocycle_id: 'm1', week_number: 3, is_deload: false,
        start_date: '2026-10-29', end_date: '2026-11-04',
    }],
    session_inventory: [
        { user_id: 'u1', mesocycle_id: 'm1', week_number: 3, status: 'completed' },
        { user_id: 'u1', mesocycle_id: 'm1', week_number: 3, status: 'pending' },
    ],
}
const ctxBase: RankingContext = {
    workoutName: 'Blank session', modality: 'LIFTING', sessionDate: '2026-11-02',
    sets: [{ exerciseName: 'Back Squat', setNumber: 1, reps: 5, weightKg: 100, rirActual: 2, isPr: false }],
    cardio: null, history: [], recovery: null, block: null,
}

beforeEach(() => {
    vi.clearAllMocks()
    garminSevenDayTrends.mockResolvedValue({ last_synced: null, sleep_trend: 'flat', hrv_trend: 'flat', rhr_trend: 'flat' })
})

describe('SessionRankingSchema', () => {
    it('accepts a null weekFit', () => {
        expect(SessionRankingSchema.safeParse({ score: 7, verdict: 'Solid.', weekFit: null }).success).toBe(true)
    })

    it.each([[0], [11], [7.5]])('rejects a score of %s', score => {
        expect(SessionRankingSchema.safeParse({ score, verdict: 'x', weekFit: null }).success).toBe(false)
    })
})

describe('loadRankingContext', () => {
    it('collects the session, dated own history and the active week', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [lifting],
                exercise_sets: [
                    set({ id: 's1' }),
                    set({ id: 'old', workout_id: 'p1', logged_at: '2026-10-20T18:00:00.000Z', actual_weight_kg: 90 }),
                    set({ id: 'stale', workout_id: 'p2', logged_at: '2026-08-01T18:00:00.000Z' }),
                    set({ id: 'other', workout_id: 'p1', exercise_name: 'Curl', logged_at: '2026-10-20T18:00:00.000Z' }),
                    set({ id: 'planned', workout_id: 'p3', actual_reps: null, logged_at: '2026-10-21T18:00:00.000Z' }),
                ],
                ...activeBlock,
            },
        })
        const ctx = await loadRankingContext(client as never, 'u1', 'b1')
        expect(ctx.sets).toHaveLength(1)
        expect(ctx.history).toEqual([
            { date: '2026-10-20', label: 'Back Squat', detail: '1 sets, 5 total reps, top 90kg' },
        ])
        expect(ctx.block).toMatchObject({
            blockName: 'Block 7', weekNumber: 3, sessionsThisWeek: 2, completedThisWeek: 1,
        })
    })

    it('has no block when none is active', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).block).toBeNull()
    })

    it('has no block when the session date falls outside every week of the active block', async () => {
        const { client } = createFakeSupabase({
            tables: { workouts: [{ ...lifting, scheduled_date: '2025-01-01' }], exercise_sets: [set({})], ...activeBlock },
        })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).block).toBeNull()
    })

    it('reads cardio from the log and history from other logs', async () => {
        const { client } = createFakeSupabase({
            tables: {
                workouts: [{ ...lifting, modality: 'CARDIO' }],
                cardio_logs: [
                    {
                        workout_id: 'b1', user_id: 'u1', duration_minutes: 30, distance_km: 5, avg_pace_sec_per_km: 360,
                        avg_heart_rate_bpm: null, max_heart_rate_bpm: null, perceived_effort_rpe: null,
                        logged_at: '2026-11-02T08:00:00.000Z',
                        raw_data_json: { sport: 'running', laps: [{}, {}] },
                    },
                    {
                        workout_id: 'p1', user_id: 'u1', duration_minutes: 40, distance_km: 7, avg_pace_sec_per_km: 342.9,
                        avg_heart_rate_bpm: 150, logged_at: '2026-10-25T08:00:00.000Z',
                    },
                ],
            },
        })
        const ctx = await loadRankingContext(client as never, 'u1', 'b1')
        expect(ctx.cardio).toMatchObject({ sport: 'running', distanceKm: 5, avgHeartRateBpm: null, lapCount: 2 })
        expect(ctx.history).toEqual([
            { date: '2026-10-25', label: 'Cardio', detail: '40 min, 7 km, 343 s/km, avg HR 150' },
        ])
    })

    it('refuses an unfinished session', async () => {
        const { client } = createFakeSupabase({ tables: { workouts: [{ ...lifting, is_completed: false }] } })
        await expect(loadRankingContext(client as never, 'u1', 'b1')).rejects.toThrow('not finished')
    })

    it('throws on a failed read rather than scoring with half the context', async () => {
        const fake = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        fake.failNext('mesocycles', 'select', { message: 'down' })
        await expect(loadRankingContext(fake.client as never, 'u1', 'b1')).rejects.toThrow('down')
    })

    it('scores without recovery data when Garmin fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        garminSevenDayTrends.mockRejectedValue(new Error('no garmin'))
        const { client } = createFakeSupabase({ tables: { workouts: [lifting], exercise_sets: [set({})] } })
        expect((await loadRankingContext(client as never, 'u1', 'b1')).recovery).toBeNull()
    })
})

describe('scoreSession', () => {
    const ai = (weekFit: string | null) => generateStructuredResponse.mockResolvedValue({
        success: true,
        data: { score: 8, verdict: 'Up on last week.', weekFit },
        metadata: { model: 'test-model' },
    })

    it('returns null weekFit with no active block, even if the model supplies one', async () => {
        ai('Sits well with the week.')
        const res = await scoreSession(ctxBase)
        expect(res.success && res.data.weekFit).toBeNull()
    })

    it('keeps weekFit when a block is active', async () => {
        ai('Sits well with the week.')
        const res = await scoreSession({
            ...ctxBase,
            block: {
                blockName: 'B', goal: 'STRENGTH', weekNumber: 1, totalWeeks: 4, isDeload: false,
                sessionsThisWeek: 2, completedThisWeek: 1,
            },
        })
        expect(res.success && res.data.weekFit).toBe('Sits well with the week.')
    })

    it('passes a model failure through as a failure', async () => {
        generateStructuredResponse.mockResolvedValue({ success: false, error: 'overloaded' })
        expect(await scoreSession(ctxBase)).toEqual({ success: false, error: 'overloaded' })
    })
})

describe('ranking prompts', () => {
    const now = new Date('2026-11-02T20:00:00.000Z')

    it('tells the model to leave weekFit null with no block', () => {
        expect(buildRankingUserPrompt(ctxBase, now)).toContain('No active training block. weekFit must be null.')
    })

    it('date-stamps the prompt and every history line', () => {
        const text = buildRankingUserPrompt({
            ...ctxBase,
            history: [{ date: '2026-10-20', label: 'Back Squat', detail: '3 sets' }],
        }, now)
        expect(text).toContain('Today is 2026-11-02.')
        expect(text).toContain('2026-10-20 Back Squat: 3 sets')
    })

    it('says heart rate is absent instead of inventing it', () => {
        const text = buildRankingUserPrompt({
            ...ctxBase,
            modality: 'CARDIO',
            sets: [],
            cardio: {
                sport: 'running', durationMinutes: 30, distanceKm: 5, avgPaceSecPerKm: 360,
                avgHeartRateBpm: null, maxHeartRateBpm: null, perceivedEffortRpe: null, lapCount: 3,
            },
        }, now)
        expect(text).toContain('Heart rate: not recorded in this file')
        expect(text).toContain('6:00/km')
    })

    it('demands intent, with no sample verdict to copy', () => {
        const system = buildRankingSystemPrompt()
        expect(system).not.toMatch(/for example|e\.g\.|such as/i)
    })
})
````

Create `src/lib/actions/__tests__/session-ranking.actions.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current, loadRankingContext, scoreSession } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    loadRankingContext: vi.fn(),
    scoreSession: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('@/lib/ai/session-ranking', () => ({ loadRankingContext, scoreSession }))

import { getSessionRanking, rankSession } from '../session-ranking.actions'

const scored = { score: 8, verdict: 'Up on last week.', weekFit: null, model: 'test-model' }

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    current.fake = createFakeSupabase({
        tables: { workouts: [{ id: 'b1', user_id: 'u1', is_completed: true }], session_assessments: [] },
        unique: { session_assessments: [['workout_id']] },
    })
    loadRankingContext.mockResolvedValue({})
    scoreSession.mockResolvedValue({ success: true, data: scored })
})

describe('rankSession', () => {
    it('stores score, verdict, week fit, time and model', async () => {
        expect((await rankSession('b1')).success).toBe(true)
        expect(current.fake.rows('session_assessments')[0]).toMatchObject({
            workout_id: 'b1', user_id: 'u1', score: 8, verdict: 'Up on last week.',
            week_fit: null, ranking_model: 'test-model',
        })
        expect(current.fake.rows('session_assessments')[0].ranked_at).toBeTruthy()
    })

    it('RANKING FAILURE LEAVES THE SESSION SAVED: model failure writes nothing', async () => {
        scoreSession.mockResolvedValue({ success: false, error: 'overloaded' })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'overloaded' })
        expect(current.fake.wrote('workouts')).toBe(false)
        expect(current.fake.rows('workouts')[0].is_completed).toBe(true)
        expect(current.fake.rows('session_assessments')).toHaveLength(0)
    })

    it('turns a thrown context failure into a retryable result', async () => {
        loadRankingContext.mockRejectedValue(new Error('history read failed'))
        expect(await rankSession('b1')).toEqual({ success: false, error: 'history read failed' })
        expect(current.fake.wrote('workouts')).toBe(false)
    })

    it('surfaces a failed save', async () => {
        current.fake.failNext('session_assessments', 'upsert', { message: 'nope' })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'nope' })
    })

    it('a retry replaces the score without adding a row or wiping athlete feedback', async () => {
        current.fake.rows('session_assessments').push({
            id: 'a1', workout_id: 'b1', user_id: 'u1', overall_feeling: 'great', score: 3,
        })
        await rankSession('b1')
        expect(current.fake.rows('session_assessments')).toHaveLength(1)
        expect(current.fake.rows('session_assessments')[0]).toMatchObject({ overall_feeling: 'great', score: 8 })
    })

    it('refuses an unauthenticated caller', async () => {
        current.fake = createFakeSupabase({ userId: null })
        expect(await rankSession('b1')).toEqual({ success: false, error: 'Not authenticated' })
    })
})

describe('getSessionRanking', () => {
    it('is null for a session not yet ranked', async () => {
        expect(await getSessionRanking('b1')).toEqual({ success: true, data: null })
    })

    it('is null for an assessment row with no score', async () => {
        current.fake.rows('session_assessments').push({ workout_id: 'b1', user_id: 'u1', overall_feeling: 'great' })
        expect(await getSessionRanking('b1')).toEqual({ success: true, data: null })
    })

    it('returns the stored ranking', async () => {
        current.fake.rows('session_assessments').push({
            workout_id: 'b1', user_id: 'u1', score: 7, verdict: 'Fine.', week_fit: 'Good.', ranked_at: '2026-11-02T20:00:00Z',
        })
        expect(await getSessionRanking('b1')).toEqual({
            success: true,
            data: { score: 7, verdict: 'Fine.', weekFit: 'Good.', rankedAt: '2026-11-02T20:00:00Z' },
        })
    })

    it('surfaces a failed read', async () => {
        current.fake.failNext('session_assessments', 'select', { message: 'nope' })
        expect(await getSessionRanking('b1')).toEqual({ success: false, error: 'nope' })
    })
})
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/ai/__tests__ src/lib/actions/__tests__/session-ranking.actions.test.ts`
Expected: FAIL: unresolved `../session-ranking`, `../session-ranking.actions`

- [ ] **Step 3: Implement schema and prompts**

Create `src/lib/ai/schemas/session-ranking.ts`:

````ts
import { z } from 'zod'

export const SessionRankingSchema = z.object({
    score: z.number().int().min(1).max(10),
    verdict: z.string().trim().min(1).max(400),
    weekFit: z.string().trim().min(1).max(240).nullable(),
})

export type SessionRanking = z.infer<typeof SessionRankingSchema>
````

Create `src/lib/ai/prompts/session-ranking.ts`:

````ts
/**
 * Prompt for scoring one off-programme session against the athlete's own history.
 *
 * States intent only, no sample verdicts: literal examples in a directive get
 * reproduced (the 2026-07-26 conditioning-variety bug). Every history line carries
 * a date so the model never treats old training as current.
 */

export interface RankedSet {
    exerciseName: string
    setNumber: number
    reps: number | null
    weightKg: number | null
    rirActual: number | null
    isPr: boolean
}

export interface RankedCardio {
    sport: string
    durationMinutes: number
    distanceKm: number | null
    avgPaceSecPerKm: number | null
    avgHeartRateBpm: number | null
    maxHeartRateBpm: number | null
    perceivedEffortRpe: number | null
    lapCount: number
}

export interface HistoryLine {
    date: string
    label: string
    detail: string
}

export interface ActiveBlockSummary {
    blockName: string
    goal: string
    weekNumber: number
    totalWeeks: number
    isDeload: boolean
    sessionsThisWeek: number
    completedThisWeek: number
}

export interface RecoverySignals {
    lastSynced: string
    sleepTrend: string
    hrvTrend: string
    restingHrTrend: string
}

export interface RankingContext {
    workoutName: string
    modality: 'LIFTING' | 'CARDIO'
    sessionDate: string
    sets: RankedSet[]
    cardio: RankedCardio | null
    history: HistoryLine[]
    recovery: RecoverySignals | null
    block: ActiveBlockSummary | null
}

export function buildRankingSystemPrompt(): string {
    return `You score a single training session for one athlete, out of 10, against that athlete's own recent history. There is no league table and no comparison with anyone else.

Scoring intent:
- Judge the work done relative to what this athlete has recently done for the same movements or the same modality: load, volume, pace, heart rate cost, and effort reported.
- If the history is thin, say so in the verdict and score conservatively around the middle. Never invent history.
- Use only the numbers supplied. If a measure is absent, do not guess it. If heart rate is absent, do not comment on heart rate.

Verdict: one or two plain sentences on how the session compares, naming the specific measure that drove the score.

weekFit: one line on how this session sits with the current training week. It must be null when no active block is supplied.

Respond with ONLY a JSON object:
{ "score": integer 1-10, "verdict": string, "weekFit": string or null }`
}

function pace(secPerKm: number): string {
    const m = Math.floor(secPerKm / 60)
    const s = Math.round(secPerKm % 60)
    return `${m}:${String(s).padStart(2, '0')}/km`
}

function setLine(s: RankedSet): string {
    const load = s.weightKg ? `${s.weightKg}kg` : 'bodyweight'
    const rir = s.rirActual != null ? `, RIR ${s.rirActual}` : ''
    return `  ${s.exerciseName} set ${s.setNumber}: ${s.reps ?? '?'} reps @ ${load}${rir}${s.isPr ? ' (heaviest ever for this movement)' : ''}`
}

function cardioLines(c: RankedCardio): string[] {
    return [
        `  Sport: ${c.sport}`,
        `  Duration: ${c.durationMinutes.toFixed(0)} min`,
        `  Distance: ${c.distanceKm != null ? `${c.distanceKm} km` : 'not recorded'}`,
        `  Pace: ${c.avgPaceSecPerKm != null ? pace(c.avgPaceSecPerKm) : 'not recorded'}`,
        c.avgHeartRateBpm != null
            ? `  Heart rate: avg ${c.avgHeartRateBpm}, max ${c.maxHeartRateBpm ?? '?'} bpm`
            : '  Heart rate: not recorded in this file',
        `  Reported effort: ${c.perceivedEffortRpe != null ? `RPE ${c.perceivedEffortRpe}/10` : 'not reported'}`,
        `  Laps: ${c.lapCount}`,
    ]
}

export function buildRankingUserPrompt(ctx: RankingContext, now: Date = new Date()): string {
    const body = ctx.modality === 'LIFTING' ? ctx.sets.map(setLine) : ctx.cardio ? cardioLines(ctx.cardio) : []

    const history = ctx.history.length > 0
        ? ctx.history.map(h => `  ${h.date} ${h.label}: ${h.detail}`).join('\n')
        : '  None on record in the last 8 weeks.'

    const recovery = ctx.recovery
        ? `Garmin 7-day trends, last synced ${ctx.recovery.lastSynced}: sleep ${ctx.recovery.sleepTrend}, HRV ${ctx.recovery.hrvTrend}, resting HR ${ctx.recovery.restingHrTrend}.`
        : 'No recovery data available.'

    const block = ctx.block
        ? `${ctx.block.blockName} (${ctx.block.goal}), week ${ctx.block.weekNumber} of ${ctx.block.totalWeeks}${ctx.block.isDeload ? ', deload week' : ''}. ${ctx.block.completedThisWeek} of ${ctx.block.sessionsThisWeek} programmed sessions done this week.`
        : 'No active training block. weekFit must be null.'

    return `Today is ${now.toISOString().slice(0, 10)}.

── SESSION (${ctx.sessionDate}) ──
${ctx.workoutName} [${ctx.modality}], off-programme
${body.join('\n')}

── OWN HISTORY, LAST 8 WEEKS ──
${history}

── RECOVERY ──
${recovery}

── CURRENT WEEK ──
${block}`
}
````

- [ ] **Step 4: Implement ranking**

Create `src/lib/ai/session-ranking.ts`:

````ts
/**
 * Scores one completed session: build context, call the model, validate.
 * Persistence belongs to session-ranking.actions.ts.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { subWeeks } from 'date-fns'
import { generateStructuredResponse } from '@/lib/ai/client'
import { SessionRankingSchema, type SessionRanking } from '@/lib/ai/schemas/session-ranking'
import {
    buildRankingSystemPrompt,
    buildRankingUserPrompt,
    type ActiveBlockSummary,
    type HistoryLine,
    type RankedCardio,
    type RankedSet,
    type RankingContext,
    type RecoverySignals,
} from '@/lib/ai/prompts/session-ranking'
import { garminSevenDayTrends } from '@/lib/analytics/health/garmin-trends'
import type { ActionResult } from '@/lib/types/training.types'

const HISTORY_WEEKS = 8
/** Single call on a page capped at 60s: one schema retry, no more. */
const RANKING_MAX_RETRIES = 1
const RANKING_MAX_TOKENS = 600

interface SetRow {
    workout_id: string
    exercise_name: string
    set_number: number
    actual_reps: number | null
    actual_weight_kg: number | null
    rir_actual: number | null
    is_pr: boolean | null
    logged_at: string | null
}

function summarizeSets(rows: SetRow[]): HistoryLine[] {
    const groups = new Map<string, SetRow[]>()
    for (const r of rows) {
        if (!r.logged_at) continue
        const key = `${r.logged_at.slice(0, 10)}|${r.exercise_name}`
        groups.set(key, [...(groups.get(key) ?? []), r])
    }
    return [...groups.entries()]
        .map(([key, sets]) => {
            const [date, label] = key.split('|')
            const top = Math.max(...sets.map(s => s.actual_weight_kg ?? 0))
            const reps = sets.reduce((a, s) => a + (s.actual_reps ?? 0), 0)
            const load = top > 0 ? `top ${top}kg` : 'bodyweight'
            return { date, label, detail: `${sets.length} sets, ${reps} total reps, ${load}` }
        })
        .sort((a, b) => b.date.localeCompare(a.date))
}

async function loadBlockSummary(
    supabase: SupabaseClient,
    userId: string,
    sessionDate: string,
): Promise<ActiveBlockSummary | null> {
    const { data: block, error } = await supabase
        .from('mesocycles')
        .select('id, name, goal, week_count')
        .eq('user_id', userId)
        .eq('is_active', true)
        .maybeSingle()
    if (error) throw new Error(`Could not read active block: ${error.message}`)
    if (!block) return null

    const { data: week, error: weekErr } = await supabase
        .from('microcycles')
        .select('week_number, is_deload')
        .eq('mesocycle_id', block.id)
        .eq('user_id', userId)
        .lte('start_date', sessionDate)
        .gte('end_date', sessionDate)
        .maybeSingle()
    if (weekErr) throw new Error(`Could not read current week: ${weekErr.message}`)
    // The block is active but this session falls outside it (an old .fit upload):
    // there is no week for it to fit.
    if (!week) return null

    const { data: sessions, error: invErr } = await supabase
        .from('session_inventory')
        .select('status')
        .eq('mesocycle_id', block.id)
        .eq('week_number', week.week_number)
        .eq('user_id', userId)
    if (invErr) throw new Error(`Could not read week sessions: ${invErr.message}`)

    return {
        blockName: block.name,
        goal: block.goal,
        weekNumber: week.week_number,
        totalWeeks: block.week_count,
        isDeload: week.is_deload,
        sessionsThisWeek: sessions?.length ?? 0,
        // Never completed_at: it is null on older rows (see CLAUDE.md gotchas).
        completedThisWeek: (sessions ?? []).filter(s => s.status === 'completed').length,
    }
}

async function loadRecovery(userId: string): Promise<RecoverySignals | null> {
    try {
        const t = await garminSevenDayTrends(userId)
        if (!t.last_synced) return null
        return {
            lastSynced: t.last_synced,
            sleepTrend: t.sleep_trend,
            hrvTrend: t.hrv_trend,
            restingHrTrend: t.rhr_trend,
        }
    } catch (err) {
        console.error('[session-ranking] recovery read failed', err)
        return null
    }
}

export async function loadRankingContext(
    supabase: SupabaseClient,
    userId: string,
    workoutId: string,
): Promise<RankingContext> {
    const { data: workout, error } = await supabase
        .from('workouts')
        .select('id, name, modality, scheduled_date, is_completed')
        .eq('id', workoutId)
        .eq('user_id', userId)
        .maybeSingle()
    if (error) throw new Error(`Could not read session: ${error.message}`)
    if (!workout) throw new Error('Session not found')
    if (!workout.is_completed) throw new Error('Session is not finished')
    if (workout.modality !== 'LIFTING' && workout.modality !== 'CARDIO') {
        throw new Error(`Cannot rank a ${workout.modality} session`)
    }

    const since = subWeeks(new Date(`${workout.scheduled_date}T00:00:00.000Z`), HISTORY_WEEKS).toISOString()
    let sets: RankedSet[] = []
    let cardio: RankedCardio | null = null
    let history: HistoryLine[] = []

    if (workout.modality === 'LIFTING') {
        const { data: rows, error: setErr } = await supabase
            .from('exercise_sets')
            .select('workout_id, exercise_name, set_number, actual_reps, actual_weight_kg, rir_actual, is_pr, logged_at')
            .eq('workout_id', workoutId)
            .eq('user_id', userId)
            .order('logged_at', { ascending: true })
        if (setErr) throw new Error(`Could not read sets: ${setErr.message}`)

        sets = (rows ?? []).map(r => ({
            exerciseName: r.exercise_name,
            setNumber: r.set_number,
            reps: r.actual_reps,
            weightKg: r.actual_weight_kg,
            rirActual: r.rir_actual,
            isPr: r.is_pr === true,
        }))

        const names = [...new Set(sets.map(s => s.exerciseName))]
        const { data: past, error: pastErr } = await supabase
            .from('exercise_sets')
            .select('workout_id, exercise_name, set_number, actual_reps, actual_weight_kg, rir_actual, is_pr, logged_at')
            .eq('user_id', userId)
            .in('exercise_name', names)
            .not('actual_reps', 'is', null)
            .gte('logged_at', since)
            .order('logged_at', { ascending: false })
            .limit(500)
        if (pastErr) throw new Error(`Could not read history: ${pastErr.message}`)

        history = summarizeSets(((past ?? []) as SetRow[]).filter(r => r.workout_id !== workoutId))
    } else {
        const { data: log, error: logErr } = await supabase
            .from('cardio_logs')
            .select('duration_minutes, distance_km, avg_pace_sec_per_km, avg_heart_rate_bpm, max_heart_rate_bpm, perceived_effort_rpe, raw_data_json')
            .eq('workout_id', workoutId)
            .eq('user_id', userId)
            .maybeSingle()
        if (logErr) throw new Error(`Could not read cardio log: ${logErr.message}`)
        if (log) {
            const raw = (log.raw_data_json ?? {}) as { sport?: string; laps?: unknown[] }
            cardio = {
                sport: raw.sport ?? 'cardio',
                durationMinutes: Number(log.duration_minutes),
                distanceKm: log.distance_km != null ? Number(log.distance_km) : null,
                avgPaceSecPerKm: log.avg_pace_sec_per_km != null ? Number(log.avg_pace_sec_per_km) : null,
                avgHeartRateBpm: log.avg_heart_rate_bpm,
                maxHeartRateBpm: log.max_heart_rate_bpm,
                perceivedEffortRpe: log.perceived_effort_rpe != null ? Number(log.perceived_effort_rpe) : null,
                lapCount: raw.laps?.length ?? 0,
            }
        }

        const { data: past, error: pastErr } = await supabase
            .from('cardio_logs')
            .select('workout_id, logged_at, duration_minutes, distance_km, avg_pace_sec_per_km, avg_heart_rate_bpm')
            .eq('user_id', userId)
            .gte('logged_at', since)
            .order('logged_at', { ascending: false })
            .limit(50)
        if (pastErr) throw new Error(`Could not read history: ${pastErr.message}`)

        history = (past ?? [])
            .filter(p => p.workout_id !== workoutId)
            .map(p => ({
                date: String(p.logged_at).slice(0, 10),
                label: 'Cardio',
                detail: [
                    `${Number(p.duration_minutes).toFixed(0)} min`,
                    p.distance_km != null ? `${Number(p.distance_km)} km` : null,
                    p.avg_pace_sec_per_km != null ? `${Math.round(Number(p.avg_pace_sec_per_km))} s/km` : null,
                    p.avg_heart_rate_bpm != null ? `avg HR ${p.avg_heart_rate_bpm}` : null,
                ].filter(Boolean).join(', '),
            }))
    }

    return {
        workoutName: workout.name,
        modality: workout.modality,
        sessionDate: workout.scheduled_date,
        sets,
        cardio,
        history,
        recovery: await loadRecovery(userId),
        block: await loadBlockSummary(supabase, userId, workout.scheduled_date),
    }
}

export async function scoreSession(
    ctx: RankingContext,
    now: Date = new Date(),
): Promise<ActionResult<SessionRanking & { model: string }>> {
    const result = await generateStructuredResponse({
        systemPrompt: buildRankingSystemPrompt(),
        userPrompt: buildRankingUserPrompt(ctx, now),
        schema: SessionRankingSchema,
        maxRetries: RANKING_MAX_RETRIES,
        maxTokens: RANKING_MAX_TOKENS,
    })
    if (!result.success) return { success: false, error: result.error }

    return {
        success: true,
        data: {
            ...result.data,
            // Enforced here, not trusted to the prompt: no block means no week to fit.
            weekFit: ctx.block ? result.data.weekFit : null,
            model: result.metadata?.model ?? 'unknown',
        },
    }
}
````

- [ ] **Step 5: Implement persistence**

Create `src/lib/actions/session-ranking.actions.ts`:

````ts
'use server'

/**
 * Persists AI session scores. Best-effort by design: the workout is already saved
 * before this runs, so nothing here touches `workouts`, and every failure comes
 * back as a result for SessionRankingCard to offer a retry.
 */

import { createClient } from '@/lib/supabase/server'
import { loadRankingContext, scoreSession } from '@/lib/ai/session-ranking'
import type { ActionResult } from '@/lib/types/training.types'

export interface SessionRankingView {
    score: number
    verdict: string
    weekFit: string | null
    rankedAt: string
}

export async function getSessionRanking(workoutId: string): Promise<ActionResult<SessionRankingView | null>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    const { data, error } = await supabase
        .from('session_assessments')
        .select('score, verdict, week_fit, ranked_at')
        .eq('workout_id', workoutId)
        .eq('user_id', user.id)
        .maybeSingle()

    if (error) return { success: false, error: error.message }
    if (!data || data.score == null || !data.verdict || !data.ranked_at) {
        return { success: true, data: null }
    }
    return {
        success: true,
        data: { score: data.score, verdict: data.verdict, weekFit: data.week_fit, rankedAt: data.ranked_at },
    }
}

/**
 * Scores a finished session and stores it. Also the retry entry point: the upsert
 * on `workout_id` (UNIQUE since migration 010) overwrites nothing but ranking
 * columns, so a retry cannot duplicate or disturb an existing assessment.
 */
export async function rankSession(workoutId: string): Promise<ActionResult<SessionRankingView>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    let scored: Awaited<ReturnType<typeof scoreSession>>
    try {
        const ctx = await loadRankingContext(supabase, user.id, workoutId)
        scored = await scoreSession(ctx)
    } catch (err) {
        console.error('[rankSession]', err)
        return { success: false, error: err instanceof Error ? err.message : 'Could not score this session' }
    }
    if (!scored.success) return { success: false, error: scored.error }

    const rankedAt = new Date().toISOString()
    const { error } = await supabase
        .from('session_assessments')
        .upsert(
            {
                workout_id: workoutId,
                user_id: user.id,
                score: scored.data.score,
                verdict: scored.data.verdict,
                week_fit: scored.data.weekFit,
                ranked_at: rankedAt,
                ranking_model: scored.data.model,
            },
            { onConflict: 'workout_id' },
        )
    if (error) {
        console.error('[rankSession] save failed', error)
        return { success: false, error: error.message }
    }

    return {
        success: true,
        data: {
            score: scored.data.score,
            verdict: scored.data.verdict,
            weekFit: scored.data.weekFit,
            rankedAt,
        },
    }
}
````

- [ ] **Step 6: Run the tests**

Run: `npx vitest run src/lib/ai/__tests__ src/lib/actions/__tests__/session-ranking.actions.test.ts`
Expected: PASS

- [ ] **Step 7: Commit**

````bash
git add src/lib/ai/schemas/session-ranking.ts \
  src/lib/ai/prompts/session-ranking.ts \
  src/lib/ai/session-ranking.ts \
  src/lib/actions/session-ranking.actions.ts \
  src/lib/ai/__tests__/session-ranking.test.ts \
  src/lib/actions/__tests__/session-ranking.actions.test.ts
git commit -m "feat(ai): score sessions against own history" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 7: Cardio upload action

**Files:**
- Create: `src/lib/actions/cardio-upload.actions.ts`, `src/lib/actions/cardio-upload.helpers.ts`
- Modify: `next.config.ts`
- Test: `src/lib/actions/__tests__/cardio-upload.actions.test.ts`

**Interfaces:**
- Consumes: `parseFitFile`, `FitImportError`, `ParsedActivity` (Task 2); `buildFitFixture` (Task 2); `createFakeSupabase`.
- Produces: `uploadCardioFile(formData: FormData): Promise<UploadResult>`; `UploadResult` is `{ success: true; data: { workoutId; summary: ActivitySummary } }` or `{ success: false; error; existingWorkoutId? }`.
- Produces: `setCardioEffort(workoutId, rpe): ActionResult<null>`; `MAX_FIT_BYTES`, `OVERSIZE_MESSAGE`, `ActivitySummary { name, localDate, durationMinutes, distanceKm, avgHeartRateBpm, lapCount }`.

- [ ] **Step 1: Write the failing tests**

Dedupe has two layers: a read that can link to the first session, and the unique index for two uploads racing. `cardio_type` is `NOT NULL DEFAULT 'ZONE_2'`, but a file says nothing about intent, so uploads store `UNCLASSIFIED`; `ZoneDistributionChart` falls back to the raw key and grey for it.

Create `src/lib/actions/__tests__/cardio-upload.actions.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'
import { buildFitFixture } from '@/lib/ingestion/__tests__/fit-fixture-builder'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { setCardioEffort, uploadCardioFile } from '../cardio-upload.actions'
import { MAX_FIT_BYTES } from '../cardio-upload.helpers'

function form(bytes: Uint8Array | string, name = 'run.fit') {
    const fd = new FormData()
    fd.set('file', new File([bytes as BlobPart], name))
    return fd
}

beforeEach(() => {
    current.fake = createFakeSupabase({
        tables: { workouts: [], cardio_logs: [] },
        unique: { cardio_logs: [['user_id', 'source_file_id']] },
    })
})

describe('uploadCardioFile', () => {
    it('creates a blank completed workout dated from the file, plus one cardio log', async () => {
        const res = await uploadCardioFile(form(buildFitFixture({
            startUtc: new Date('2026-06-15T07:00:00.000Z'),
            utcOffsetHours: 1,
            sessions: [{ sport: 'running', seconds: 1800, metres: 5000, avgHr: 150, maxHr: 170 }],
            hrEverySeconds: 5,
        })))
        expect(res.success).toBe(true)
        expect(current.fake.rows('workouts')[0]).toMatchObject({
            source: 'blank', microcycle_id: null, session_inventory_id: null, modality: 'CARDIO',
            name: 'Run', scheduled_date: '2026-06-15', completed_date: '2026-06-15',
            is_completed: true, actual_duration_minutes: 30,
        })
        const log = current.fake.rows('cardio_logs')[0]
        expect(log).toMatchObject({
            device_source: 'garmin_fit', cardio_type: 'UNCLASSIFIED', duration_minutes: 30,
            distance_km: 5, avg_pace_sec_per_km: 360, avg_heart_rate_bpm: 150, max_heart_rate_bpm: 170,
        })
        expect(log.source_file_id).toBe('garmin:1234567890:2026-06-15T07:00:00.000Z')
        expect(Object.keys(log.raw_data_json)).toEqual(expect.arrayContaining(['laps', 'hr_zones', 'hr_series']))
    })

    it('accepts a file with no heart rate and leaves HR null', async () => {
        const res = await uploadCardioFile(form(buildFitFixture({
            sessions: [{ sport: 'cycling', seconds: 600, metres: 4000 }],
        })))
        expect(res.success).toBe(true)
        expect(current.fake.rows('cardio_logs')[0]).toMatchObject({
            avg_heart_rate_bpm: null, max_heart_rate_bpm: null,
        })
    })

    it('leaves pace null for an activity with no meaningful distance', async () => {
        await uploadCardioFile(form(buildFitFixture({ sessions: [{ sport: 'running', seconds: 600 }] })))
        expect(current.fake.rows('cardio_logs')[0].avg_pace_sec_per_km).toBeNull()
    })

    it('rejects the same file twice and links to the first session', async () => {
        const file = buildFitFixture()
        const first = await uploadCardioFile(form(file))
        const second = await uploadCardioFile(form(file))
        expect(first.success).toBe(true)
        expect(second).toEqual({
            success: false,
            error: 'That file is already uploaded.',
            existingWorkoutId: first.success ? first.data.workoutId : '',
        })
        expect(current.fake.rows('workouts')).toHaveLength(1)
    })

    it('treats a unique-index hit as a duplicate and removes the hollow workout', async () => {
        current.fake.failNext('cardio_logs', 'insert', { message: 'duplicate', code: '23505' })
        const res = await uploadCardioFile(form(buildFitFixture()))
        expect(res).toMatchObject({ success: false, error: 'That file is already uploaded.' })
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it('removes the workout when the cardio log fails, so nothing hollow is left', async () => {
        current.fake.failNext('cardio_logs', 'insert', { message: 'log failed' })
        expect(await uploadCardioFile(form(buildFitFixture()))).toEqual({ success: false, error: 'log failed' })
        expect(current.fake.rows('workouts')).toHaveLength(0)
    })

    it.each([
        ['garbage', 'not a fit file', 'That is not a valid .fit file, or it was cut off during export.'],
    ])('gives a specific error for %s', async (_label, bytes, message) => {
        expect(await uploadCardioFile(form(bytes))).toEqual({ success: false, error: message })
    })

    it('gives a specific error for a strength file', async () => {
        const file = buildFitFixture({ sessions: [{ sport: 'training', strength: true, seconds: 600 }] })
        expect(await uploadCardioFile(form(file))).toEqual({
            success: false, error: 'That is a strength activity. Log lifting as a blank session instead.',
        })
    })

    it('gives a specific error for a file with no activity', async () => {
        expect(await uploadCardioFile(form(buildFitFixture({ fileType: 'course' })))).toEqual({
            success: false, error: 'That .fit file has no recorded activity in it.',
        })
    })

    it('rejects an oversized file before parsing', async () => {
        const res = await uploadCardioFile(form(new Uint8Array(MAX_FIT_BYTES + 1)))
        expect(res.success).toBe(false)
        expect(!res.success && res.error).toContain('3.9 MB')
    })

    it('asks for a file when none was sent', async () => {
        expect(await uploadCardioFile(new FormData())).toEqual({ success: false, error: 'Choose a .fit file to upload.' })
    })

    it('surfaces a failed workout insert', async () => {
        current.fake.failNext('workouts', 'insert', { message: 'down' })
        expect(await uploadCardioFile(form(buildFitFixture()))).toEqual({ success: false, error: 'down' })
    })
})

describe('setCardioEffort', () => {
    beforeEach(() => {
        current.fake.rows('cardio_logs').push({ id: 'c1', workout_id: 'b1', user_id: 'u1' })
    })

    it('stores RPE on the cardio log', async () => {
        expect((await setCardioEffort('b1', 7)).success).toBe(true)
        expect(current.fake.rows('cardio_logs')[0].perceived_effort_rpe).toBe(7)
    })

    it.each([[0], [11], [6.5]])('rejects %s', async rpe => {
        expect((await setCardioEffort('b1', rpe)).success).toBe(false)
    })

    it('surfaces a failed write', async () => {
        current.fake.failNext('cardio_logs', 'update', { message: 'nope' })
        expect(await setCardioEffort('b1', 7)).toEqual({ success: false, error: 'nope' })
    })
})
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/actions/__tests__/cardio-upload.actions.test.ts`
Expected: FAIL: unresolved `../cardio-upload.actions`

- [ ] **Step 3: Implement**

Create `src/lib/actions/cardio-upload.helpers.ts`:

````ts
/**
 * Sync helpers for cardio-upload.actions.ts. Pure row-building and the size limit
 * that the client and server both enforce.
 */

import type { ParsedActivity } from '@/lib/ingestion/fit-import'

/**
 * Below next.config's 4mb bodySizeLimit, which also has to fit the multipart
 * envelope. Over the Next limit the action never runs, so the client checks this
 * first to show a clear message rather than a framework error.
 */
export const MAX_FIT_BYTES = 3.9 * 1024 * 1024

export const OVERSIZE_MESSAGE = 'That file is over 3.9 MB. A single activity .fit is normally under 1 MB.'

/** duration_minutes is NUMERIC(6,2), avg_pace NUMERIC(7,2). */
const MIN_DISTANCE_FOR_PACE_KM = 0.1

/** No intensity is inferred from a file; ZONE_2 here would be a made-up claim. */
export const UPLOADED_CARDIO_TYPE = 'UNCLASSIFIED'

export type UploadResult =
    | { success: true; data: { workoutId: string; summary: ActivitySummary } }
    | { success: false; error: string; existingWorkoutId?: string }

export interface ActivitySummary {
    name: string
    localDate: string
    durationMinutes: number
    distanceKm: number | null
    avgHeartRateBpm: number | null
    lapCount: number
}

const SPORT_NAMES: Record<string, string> = {
    running: 'Run',
    cycling: 'Ride',
    swimming: 'Swim',
    walking: 'Walk',
    hiking: 'Hike',
    rowing: 'Row',
    multisport: 'Multisport',
}

export function activityName(sport: string): string {
    return SPORT_NAMES[sport] ?? 'Cardio session'
}

export function buildCardioWorkoutRow(activity: ParsedActivity, userId: string) {
    return {
        user_id: userId,
        source: 'blank',
        microcycle_id: null,
        session_inventory_id: null,
        modality: 'CARDIO' as const,
        name: activityName(activity.sport),
        scheduled_date: activity.localDate,
        is_allocated: true,
        is_completed: true,
        completed_at: activity.endTimeIso,
        completed_date: activity.localDate,
        actual_duration_minutes: Math.max(1, Math.round(activity.durationSeconds / 60)),
    }
}

export function buildCardioLogRow(activity: ParsedActivity, userId: string, workoutId: string) {
    const paceable = activity.distanceKm != null && activity.distanceKm >= MIN_DISTANCE_FOR_PACE_KM
    return {
        workout_id: workoutId,
        user_id: userId,
        cardio_type: UPLOADED_CARDIO_TYPE,
        duration_minutes: Math.round((activity.durationSeconds / 60) * 100) / 100,
        distance_km: activity.distanceKm,
        avg_pace_sec_per_km: paceable
            ? Math.round((activity.durationSeconds / activity.distanceKm!) * 100) / 100
            : null,
        avg_heart_rate_bpm: activity.avgHeartRateBpm,
        max_heart_rate_bpm: activity.maxHeartRateBpm,
        calories_burned: activity.calories,
        device_source: 'garmin_fit',
        source_file_id: activity.fileId,
        raw_data_json: {
            sport: activity.sport,
            sub_sport: activity.subSport,
            laps: activity.laps,
            hr_zones: activity.hrZones,
            hr_series: activity.hrSeries,
        },
        logged_at: activity.endTimeIso,
    }
}

export function summarizeActivity(activity: ParsedActivity): ActivitySummary {
    return {
        name: activityName(activity.sport),
        localDate: activity.localDate,
        durationMinutes: Math.max(1, Math.round(activity.durationSeconds / 60)),
        distanceKm: activity.distanceKm,
        avgHeartRateBpm: activity.avgHeartRateBpm,
        lapCount: activity.laps.length,
    }
}
````

Create `src/lib/actions/cardio-upload.actions.ts`:

````ts
'use server'

/**
 * .fit upload: validate, parse, dedupe, create the workout and its cardio log.
 * Ranking is triggered by the client after the optional RPE step.
 */

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { FitImportError, parseFitFile, type ParsedActivity } from '@/lib/ingestion/fit-import'
import type { ActionResult } from '@/lib/types/training.types'
import {
    MAX_FIT_BYTES,
    OVERSIZE_MESSAGE,
    buildCardioLogRow,
    buildCardioWorkoutRow,
    summarizeActivity,
    type UploadResult,
} from './cardio-upload.helpers'

const UNIQUE_VIOLATION = '23505'
const DUPLICATE_MESSAGE = 'That file is already uploaded.'

export async function uploadCardioFile(formData: FormData): Promise<UploadResult> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) {
        return { success: false, error: 'Choose a .fit file to upload.' }
    }
    if (file.size > MAX_FIT_BYTES) return { success: false, error: OVERSIZE_MESSAGE }

    let activity: ParsedActivity
    try {
        activity = await parseFitFile(await file.arrayBuffer())
    } catch (err) {
        if (err instanceof FitImportError) return { success: false, error: err.message }
        console.error('[uploadCardioFile] parse failed', err)
        return { success: false, error: 'Could not read that file.' }
    }

    const { data: existing, error: dupErr } = await supabase
        .from('cardio_logs')
        .select('workout_id')
        .eq('user_id', user.id)
        .eq('source_file_id', activity.fileId)
        .maybeSingle()
    if (dupErr) return { success: false, error: dupErr.message }
    if (existing) {
        return { success: false, error: DUPLICATE_MESSAGE, existingWorkoutId: existing.workout_id }
    }

    const { data: workout, error: workoutErr } = await supabase
        .from('workouts')
        .insert(buildCardioWorkoutRow(activity, user.id))
        .select('id')
        .single()
    if (workoutErr || !workout) {
        return { success: false, error: workoutErr?.message ?? 'Could not save the session' }
    }

    const { error: logErr } = await supabase
        .from('cardio_logs')
        .insert(buildCardioLogRow(activity, user.id, workout.id))

    if (logErr) {
        // A workout with no log is a hollow session. Remove it either way.
        const { error: cleanupErr } = await supabase
            .from('workouts')
            .delete()
            .eq('id', workout.id)
            .eq('user_id', user.id)
        if (cleanupErr) console.error('[uploadCardioFile] cleanup failed', cleanupErr)

        if (logErr.code === UNIQUE_VIOLATION) {
            // Two uploads raced past the read above; the index caught the second.
            const { data: winner } = await supabase
                .from('cardio_logs')
                .select('workout_id')
                .eq('user_id', user.id)
                .eq('source_file_id', activity.fileId)
                .maybeSingle()
            return { success: false, error: DUPLICATE_MESSAGE, existingWorkoutId: winner?.workout_id }
        }
        return { success: false, error: logErr.message }
    }

    revalidatePath('/dashboard')
    revalidatePath('/data')
    return { success: true, data: { workoutId: workout.id, summary: summarizeActivity(activity) } }
}

export async function setCardioEffort(
    workoutId: string,
    rpe: number,
): Promise<ActionResult<null>> {
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: 'Not authenticated' }

    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) {
        return { success: false, error: 'RPE must be between 1 and 10' }
    }

    const { error } = await supabase
        .from('cardio_logs')
        .update({ perceived_effort_rpe: rpe })
        .eq('workout_id', workoutId)
        .eq('user_id', user.id)

    if (error) return { success: false, error: error.message }
    return { success: true, data: null }
}
````

- [ ] **Step 4: Raise the body limit**

In Next 16.1.6 this sits under `experimental.serverActions`. It does not reach the proxy buffer: `proxyClientMaxBodySize` defaults to 10 MB, above this limit, so it needs no change.

Patch `next.config.ts`:

````bash
git apply <<'PATCH'
--- a/next.config.ts
+++ b/next.config.ts
@@ -3,6 +3,10 @@
 const nextConfig: NextConfig = {
   /* config options here */
   reactCompiler: true,
+  experimental: {
+    // Blank-session .fit uploads. Default is 1mb; stays under Vercel's 4.5MB request limit.
+    serverActions: { bodySizeLimit: '4mb' },
+  },
 };
 
 export default nextConfig;
PATCH
````

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/lib/actions/__tests__/cardio-upload.actions.test.ts`
Expected: PASS, 17 tests

- [ ] **Step 6: Commit**

````bash
git add src/lib/actions/cardio-upload.actions.ts \
  src/lib/actions/cardio-upload.helpers.ts \
  src/lib/actions/__tests__/cardio-upload.actions.test.ts \
  next.config.ts
git commit -m "feat(session): upload .fit cardio as a blank session" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 8: Client state logic

**Files:**
- Create: `src/components/workout/blank-session.state.ts`, `src/components/workout/max-prompt.state.ts`
- Test: `src/components/workout/__tests__/blank-session.state.test.ts`, `max-prompt.state.test.ts`

**Interfaces:**
- Consumes: `MaxSuggestion` (Task 3).
- Produces: `setsReducer(state: LocalSet[], action: SetAction): LocalSet[]`; `LocalSet { clientSetId, exerciseName, reps, weightKg, rir, status: 'saving' | 'saved' | 'failed', error? }`; `SetAction` of `add | saved | failed | retry | removed`.
- Produces: `fromServerSets(rows)`, `groupByMovement(sets)`, `canEndSession(sets)`, `filterSuggestions(list, query, limit?)`, `localDateString(now?)`.
- Produces: `resolveMaxDecision(decision: 'accept' | 'decline', suggestion, accept): Promise<MaxOutcome>`.

- [ ] **Step 1: Write the failing tests**

Vitest cannot run `.tsx`, so this is where the spec's `MaxChangePrompt` proof and the unsaved-set behaviour are tested. Task 9's components are wiring over these.

Create `src/components/workout/__tests__/blank-session.state.test.ts`:

````ts
import { describe, expect, it } from 'vitest'
import {
    canEndSession,
    filterSuggestions,
    fromServerSets,
    groupByMovement,
    localDateString,
    setsReducer,
    type LocalSet,
} from '../blank-session.state'

const draft = { clientSetId: 'a', exerciseName: 'Squat', reps: 5, weightKg: 100, rir: 2 }
const saved: LocalSet = { ...draft, status: 'saved' }

describe('setsReducer', () => {
    it('shows a set as saving before any network call resolves', () => {
        expect(setsReducer([], { type: 'add', set: draft })).toEqual([{ ...draft, status: 'saving' }])
    })

    it('adopts the stored spelling on save', () => {
        const out = setsReducer([{ ...saved, status: 'saving', exerciseName: 'squat' }], {
            type: 'saved', clientSetId: 'a', exerciseName: 'Squat',
        })
        expect(out[0]).toMatchObject({ exerciseName: 'Squat', status: 'saved' })
    })

    it('keeps a failed set on screen with its values and reason', () => {
        const out = setsReducer([{ ...saved, status: 'saving' }], { type: 'failed', clientSetId: 'a', error: 'network' })
        expect(out).toEqual([{ ...draft, status: 'failed', error: 'network' }])
    })

    it('retries under the same id, so the server can recognise a repeat', () => {
        const out = setsReducer([{ ...saved, status: 'failed', error: 'x' }], { type: 'retry', clientSetId: 'a' })
        expect(out[0]).toMatchObject({ clientSetId: 'a', status: 'saving' })
        expect(out[0].error).toBeUndefined()
    })

    it('removes a set only when told', () => {
        expect(setsReducer([saved], { type: 'removed', clientSetId: 'a' })).toEqual([])
    })
})

describe('fromServerSets', () => {
    it('restores an open session in logged order, using the row id', () => {
        const out = fromServerSets([
            { id: '2', exercise_name: 'Squat', actual_reps: 5, actual_weight_kg: 100, rir_actual: 1, logged_at: '2026-11-02T18:10:00Z' },
            { id: '1', exercise_name: 'Squat', actual_reps: 5, actual_weight_kg: 90, rir_actual: null, logged_at: '2026-11-02T18:05:00Z' },
        ])
        expect(out.map(s => s.clientSetId)).toEqual(['1', '2'])
        expect(out[0].status).toBe('saved')
    })
})

describe('groupByMovement', () => {
    it('groups by movement in first-seen order', () => {
        const out = groupByMovement([saved, { ...saved, clientSetId: 'b', exerciseName: 'Row' }, { ...saved, clientSetId: 'c' }])
        expect(out.map(g => [g.name, g.sets.length])).toEqual([['Squat', 2], ['Row', 1]])
    })
})

describe('canEndSession', () => {
    it('allows ending when every set is saved', () => {
        expect(canEndSession([saved])).toEqual({ ok: true })
    })

    it.each<[LocalSet['status']]>([['saving'], ['failed']])('blocks ending with a %s set', status => {
        expect(canEndSession([{ ...saved, status }]).ok).toBe(false)
    })

    it('blocks ending an empty session', () => {
        expect(canEndSession([]).ok).toBe(false)
    })
})

describe('filterSuggestions', () => {
    const list = [{ name: 'Bench Press' }, { name: 'Back Squat' }, { name: 'Incline Bench' }]

    it('matches any part of the name, ignoring case, in recency order', () => {
        expect(filterSuggestions(list, 'BENCH').map(s => s.name)).toEqual(['Bench Press', 'Incline Bench'])
    })

    it('shows the most recent for an empty query, up to the limit', () => {
        expect(filterSuggestions(list, '', 2).map(s => s.name)).toEqual(['Bench Press', 'Back Squat'])
    })

    it('returns nothing for a new movement, which free text still allows', () => {
        expect(filterSuggestions(list, 'sled')).toEqual([])
    })
})

describe('localDateString', () => {
    it('uses local calendar fields, not UTC', () => {
        expect(localDateString(new Date(2026, 10, 2, 0, 30))).toBe('2026-11-02')
    })
})
````

Create `src/components/workout/__tests__/max-prompt.state.test.ts`:

````ts
import { describe, expect, it, vi } from 'vitest'
import { resolveMaxDecision } from '../max-prompt.state'
import type { MaxSuggestion } from '@/lib/training/max-suggestion'

const suggestion: MaxSuggestion = {
    exercise: 'Back Squat', liftKey: 'back_squat', currentKg: 100, suggestedKg: 119,
    evidence: { weightKg: 120, reps: 3, rirActual: null },
}

describe('resolveMaxDecision', () => {
    it('accept calls the action with the suggested value', async () => {
        const accept = vi.fn(async () => ({ success: true as const, data: null }))
        expect(await resolveMaxDecision('accept', suggestion, accept)).toEqual({ status: 'accepted' })
        expect(accept).toHaveBeenCalledExactlyOnceWith('Back Squat', 119)
    })

    it('decline writes nothing', async () => {
        const accept = vi.fn(async () => ({ success: true as const, data: null }))
        expect(await resolveMaxDecision('decline', suggestion, accept)).toEqual({ status: 'declined' })
        expect(accept).not.toHaveBeenCalled()
    })

    it('reports a failed accept so the prompt can stay open', async () => {
        const accept = vi.fn(async () => ({ success: false as const, error: 'nope' }))
        expect(await resolveMaxDecision('accept', suggestion, accept)).toEqual({ status: 'failed', error: 'nope' })
    })
})
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/components/workout/__tests__`
Expected: FAIL: unresolved `../blank-session.state`, `../max-prompt.state`; existing `auto-suggest` passes

- [ ] **Step 3: Implement**

Create `src/components/workout/blank-session.state.ts`:

````ts
/**
 * Logger state for a blank session, kept out of the .tsx so Vitest can run it.
 * A set enters as 'saving' before the network is touched, so a failed save has
 * something on screen to retry. Only a confirmed delete removes one.
 */

export type LocalSetStatus = 'saving' | 'saved' | 'failed'

export interface LocalSet {
    clientSetId: string
    exerciseName: string
    reps: number
    weightKg: number | null
    rir: number | null
    status: LocalSetStatus
    error?: string
}

export type SetAction =
    | { type: 'add'; set: Omit<LocalSet, 'status'> }
    | { type: 'saved'; clientSetId: string; exerciseName: string }
    | { type: 'failed'; clientSetId: string; error: string }
    | { type: 'retry'; clientSetId: string }
    | { type: 'removed'; clientSetId: string }

export function setsReducer(state: LocalSet[], action: SetAction): LocalSet[] {
    switch (action.type) {
        case 'add':
            return [...state, { ...action.set, status: 'saving' }]
        case 'saved':
            return state.map(s => s.clientSetId === action.clientSetId
                ? { ...s, exerciseName: action.exerciseName, status: 'saved', error: undefined }
                : s)
        case 'failed':
            return state.map(s => s.clientSetId === action.clientSetId
                ? { ...s, status: 'failed', error: action.error }
                : s)
        case 'retry':
            return state.map(s => s.clientSetId === action.clientSetId
                ? { ...s, status: 'saving', error: undefined }
                : s)
        case 'removed':
            return state.filter(s => s.clientSetId !== action.clientSetId)
    }
}

/** Sets already on the server, for resuming an open session. */
export function fromServerSets(rows: Array<{
    id: string
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
    rir_actual: number | null
    logged_at: string | null
}>): LocalSet[] {
    return [...rows]
        .filter(r => r.actual_reps != null)
        .sort((a, b) => (a.logged_at ?? '').localeCompare(b.logged_at ?? ''))
        .map(r => ({
            clientSetId: r.id,
            exerciseName: r.exercise_name,
            reps: r.actual_reps as number,
            weightKg: r.actual_weight_kg,
            rir: r.rir_actual,
            status: 'saved',
        }))
}

export function groupByMovement(sets: LocalSet[]): Array<{ name: string; sets: LocalSet[] }> {
    const groups = new Map<string, LocalSet[]>()
    for (const s of sets) groups.set(s.exerciseName, [...(groups.get(s.exerciseName) ?? []), s])
    return [...groups.entries()].map(([name, grouped]) => ({ name, sets: grouped }))
}

/** Ending with an unsaved set would drop it from the session the coach sees. */
export function canEndSession(sets: LocalSet[]): { ok: true } | { ok: false; reason: string } {
    if (sets.some(s => s.status !== 'saved')) {
        return { ok: false, reason: 'Some sets are not saved yet. Retry them or delete them first.' }
    }
    if (sets.length === 0) return { ok: false, reason: 'No sets logged. Add a set, or discard this session.' }
    return { ok: true }
}

/** Case-insensitive match over suggestions; an empty query shows the most recent. */
export function filterSuggestions<T extends { name: string }>(suggestions: T[], query: string, limit = 6): T[] {
    const q = query.trim().toLowerCase()
    const matches = q ? suggestions.filter(s => s.name.toLowerCase().includes(q)) : suggestions
    return matches.slice(0, limit)
}

/** The athlete's calendar day. Server time is UTC; only the client knows the timezone. */
export function localDateString(now: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
````

Create `src/components/workout/max-prompt.state.ts`:

````ts
import type { MaxSuggestion } from '@/lib/training/max-suggestion'
import type { ActionResult } from '@/lib/types/training.types'

export type MaxDecision = 'accept' | 'decline'

export type MaxOutcome =
    | { status: 'declined' }
    | { status: 'accepted' }
    | { status: 'failed'; error: string }

/**
 * Accept calls the action; decline writes nothing, by not having anything to call.
 * Lives outside the .tsx so that claim has a test.
 */
export async function resolveMaxDecision(
    decision: MaxDecision,
    suggestion: MaxSuggestion,
    accept: (exercise: string, trainingMaxKg: number) => Promise<ActionResult<unknown>>,
): Promise<MaxOutcome> {
    if (decision === 'decline') return { status: 'declined' }
    const result = await accept(suggestion.exercise, suggestion.suggestedKg)
    return result.success ? { status: 'accepted' } : { status: 'failed', error: result.error }
}
````

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/components/workout/__tests__`
Expected: PASS

- [ ] **Step 5: Commit**

````bash
git add src/components/workout/blank-session.state.ts \
  src/components/workout/max-prompt.state.ts \
  src/components/workout/__tests__/blank-session.state.test.ts \
  src/components/workout/__tests__/max-prompt.state.test.ts
git commit -m "feat(session): logger state and max prompt logic" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 9: Blank session UI and routes

**Files:**
- Create: `src/components/workout/{MovementInput,SessionRankingCard,MaxChangePrompt,BlankSessionLogger,CardioUpload,BlankSessionChooser}.tsx`
- Create: `src/app/session/new/page.tsx`, `src/app/session/upload/page.tsx`, `src/app/session/[id]/page.tsx`
- Modify: `src/components/workout/SessionSummary.tsx`
- Modify: `src/middleware.ts:7,54`
- Verify: `tsc`, `eslint`, `next build` (Vitest does not run `.tsx`)

**Interfaces:**
- Consumes: everything from Tasks 4 to 8; existing `RestTimer`, `suggestRestSeconds`, `RIRSlider`, `SessionSummary`, `Button`, `getWorkoutById`.
- Produces: routes `/session/new`, `/session/upload`, `/session/[id]`. `/session/[id]?rank=1` scores on arrival if not yet scored.
- Produces: `SessionSummary` gains optional `children`, replacing the strength-signal block. `WorkoutLogger`'s use of it is unchanged.

- [ ] **Step 1: Extend SessionSummary and protect the route**

Without the `children` slot, `SessionSummary` tells a blank session that "Training maxes update from completed main-lift sets", which is false here, and it has nowhere to put the ranking card. Without the middleware change `/session` would be reachable signed out.

Patch `src/components/workout/SessionSummary.tsx`:

````bash
git apply <<'PATCH'
--- a/src/components/workout/SessionSummary.tsx
+++ b/src/components/workout/SessionSummary.tsx
@@ -1,5 +1,6 @@
 "use client"
 
+import type { ReactNode } from "react"
 import { Button } from "@/components/ui/button"
 import { TrendingUp, TrendingDown, Minus } from "lucide-react"
 import type { RecalibrationSummaryEntry } from "@/lib/actions/recalibrate-from-top-set.actions"
@@ -18,10 +19,13 @@
     entries,
     durationMinutes,
     onDone,
+    children,
 }: {
     entries: RecalibrationSummaryEntry[]
     durationMinutes: number
     onDone: () => void
+    /** Replaces the strength-signal section. Blank sessions never auto-update a max. */
+    children?: ReactNode
 }) {
     return (
         <div className="min-h-screen bg-black text-white flex flex-col">
@@ -36,7 +40,7 @@
                     {durationMinutes} min under the bar.
                 </p>
 
-                {entries.length === 0 ? (
+                {children ?? (entries.length === 0 ? (
                     <div className="border border-[#222222] bg-[#0a0a0a] p-5">
                         <p className="text-sm font-inter text-neutral-400">
                             No new strength signal this session.
@@ -121,7 +125,7 @@
                             })}
                         </div>
                     </>
-                )}
+                ))}
 
                 <Button
                     onClick={onDone}
PATCH
````

Patch `src/middleware.ts`:

````bash
git apply <<'PATCH'
--- a/src/middleware.ts
+++ b/src/middleware.ts
@@ -4,7 +4,7 @@
 /**
  * Middleware for session refresh, route protection, and onboarding enforcement.
  *
- * Protected routes: /dashboard/*, /onboarding/*, /workout/*, /coach/*, /profile/*
+ * Protected routes: /dashboard/*, /onboarding/*, /workout/*, /session/*, /coach/*, /profile/*
  * Public routes:    /, /login, /signup, /about, /pricing, etc.
  *
  * Onboarding gate:
@@ -50,7 +50,7 @@
     const { pathname } = request.nextUrl
 
     // Protected route prefixes — must be authenticated to access
-    const protectedPrefixes = ['/dashboard', '/onboarding', '/workout', '/coach', '/profile', '/admin', '/data']
+    const protectedPrefixes = ['/dashboard', '/onboarding', '/workout', '/session', '/coach', '/profile', '/admin', '/data']
     const isProtectedRoute = protectedPrefixes.some((prefix) =>
         pathname.startsWith(prefix)
     )
PATCH
````

- [ ] **Step 2: Create the components**

Create `src/components/workout/MovementInput.tsx`:

````tsx
"use client"

import { useState } from "react"
import { filterSuggestions } from "@/components/workout/blank-session.state"
import type { MovementSuggestion } from "@/lib/actions/blank-session.helpers"

/** Typeahead over the athlete's own movements. Free text is always allowed. */
export function MovementInput({
    value,
    onChange,
    suggestions,
    disabled,
}: {
    value: string
    onChange: (value: string) => void
    suggestions: MovementSuggestion[]
    disabled?: boolean
}) {
    const [open, setOpen] = useState(false)
    const matches = filterSuggestions(suggestions, value)

    return (
        <div className="relative">
            <input
                type="text"
                value={value}
                onChange={(e) => { onChange(e.target.value); setOpen(true) }}
                onFocus={() => setOpen(true)}
                // Delayed so a tap on a suggestion lands before the list closes.
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                disabled={disabled}
                placeholder="Movement"
                autoCapitalize="words"
                className="w-full bg-[#111] border border-[#2a2a2a] px-3 h-12 text-base font-inter text-white focus:border-cyan-500/50 focus:outline-none"
            />
            {open && matches.length > 0 && (
                <ul className="absolute z-20 left-0 right-0 mt-1 bg-[#0c0c0c] border border-[#2a2a2a] max-h-60 overflow-y-auto">
                    {matches.map(s => (
                        <li key={s.name}>
                            <button
                                type="button"
                                onClick={() => { onChange(s.name); setOpen(false) }}
                                className="w-full text-left px-3 h-11 text-sm font-inter text-neutral-200 hover:bg-white/5"
                            >
                                {s.name}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
````

Create `src/components/workout/SessionRankingCard.tsx`:

````tsx
"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { rankSession, type SessionRankingView } from "@/lib/actions/session-ranking.actions"

/**
 * Score, verdict, week fit, retry. The session is already saved when this renders,
 * so a failure here is an offer to retry and never an error about the workout.
 */
export function SessionRankingCard({
    workoutId,
    initial,
    autoRank,
}: {
    workoutId: string
    initial: SessionRankingView | null
    /** True right after a session ends. False when revisiting, to avoid a paid call per view. */
    autoRank: boolean
}) {
    const [ranking, setRanking] = useState(initial)
    const [error, setError] = useState<string | null>(null)
    const [isPending, startTransition] = useTransition()
    const started = useRef(false)

    const run = () => {
        setError(null)
        startTransition(async () => {
            try {
                const result = await rankSession(workoutId)
                if (result.success) setRanking(result.data)
                else setError(result.error)
            } catch {
                // A timed-out server action rejects instead of returning a result.
                setError("The scoring request did not finish.")
            }
        })
    }

    useEffect(() => {
        if (!autoRank || ranking || started.current) return
        started.current = true
        run()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    if (ranking) {
        return (
            <div className="border border-[#222222] bg-[#0a0a0a] p-5">
                <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Session Score</p>
                <p className="text-4xl font-space-grotesk font-bold text-cyan-300">
                    {ranking.score}<span className="text-lg text-cyan-500/60"> / 10</span>
                </p>
                <p className="text-sm font-inter text-neutral-300 mt-3">{ranking.verdict}</p>
                {ranking.weekFit && (
                    <p className="text-xs font-inter text-neutral-500 mt-2">{ranking.weekFit}</p>
                )}
            </div>
        )
    }

    return (
        <div className="border border-[#222222] bg-[#0a0a0a] p-5">
            <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Session Score</p>
            {isPending ? (
                <p className="text-sm font-inter text-neutral-400">Scoring against your history…</p>
            ) : (
                <>
                    <p className="text-sm font-inter text-neutral-400 mb-3">
                        {error ? `Not scored yet. Your session is saved. ${error}` : "Not scored yet."}
                    </p>
                    <Button variant="outline" onClick={run} className="h-11 w-full">
                        {error ? "Retry score" : "Score this session"}
                    </Button>
                </>
            )}
        </div>
    )
}
````

Create `src/components/workout/MaxChangePrompt.tsx`:

````tsx
"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { acceptMaxChange } from "@/lib/actions/blank-session.actions"
import { resolveMaxDecision, type MaxDecision, type MaxOutcome } from "@/components/workout/max-prompt.state"
import type { MaxSuggestion } from "@/lib/training/max-suggestion"

/** Old to new, per lift. A training max changes here or not at all. */
export function MaxChangePrompt({ suggestions }: { suggestions: MaxSuggestion[] }) {
    const [outcomes, setOutcomes] = useState<Record<string, MaxOutcome>>({})
    const [isPending, startTransition] = useTransition()

    const decide = (decision: MaxDecision, suggestion: MaxSuggestion) => {
        startTransition(async () => {
            const outcome = await resolveMaxDecision(decision, suggestion, acceptMaxChange)
            setOutcomes(prev => ({ ...prev, [suggestion.liftKey]: outcome }))
        })
    }

    if (suggestions.length === 0) return null

    return (
        <div className="border border-amber-500/30 bg-[#0c0a06] p-5 space-y-4">
            <p className="text-[10px] font-mono text-amber-400 uppercase tracking-widest">Training Max</p>
            {suggestions.map(s => {
                const outcome = outcomes[s.liftKey]
                const settled = outcome?.status === "accepted" || outcome?.status === "declined"
                return (
                    <div key={s.liftKey}>
                        <p className="font-space-grotesk font-bold">{s.exercise}</p>
                        <p className="text-sm font-inter text-neutral-300">
                            {s.currentKg} kg → {s.suggestedKg} kg
                        </p>
                        <p className="text-[11px] font-mono text-neutral-500">
                            From {s.evidence.weightKg} kg × {s.evidence.reps}
                            {s.evidence.rirActual != null ? ` @ RIR ${s.evidence.rirActual}` : ""}
                        </p>
                        {outcome?.status === "failed" && (
                            <p className="text-xs font-inter text-red-400 mt-1">{outcome.error}</p>
                        )}
                        {settled ? (
                            <p className="text-xs font-mono text-neutral-500 mt-2">
                                {outcome.status === "accepted" ? "Updated." : "Kept as it was."}
                            </p>
                        ) : (
                            <div className="flex gap-2 mt-2">
                                <Button className="flex-1 h-11" disabled={isPending} onClick={() => decide("accept", s)}>
                                    Accept
                                </Button>
                                <Button variant="outline" className="flex-1 h-11" disabled={isPending} onClick={() => decide("decline", s)}>
                                    Decline
                                </Button>
                            </div>
                        )}
                    </div>
                )
            })}
        </div>
    )
}
````

Create `src/components/workout/BlankSessionLogger.tsx`:

````tsx
"use client"

import { useReducer, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { RIRSlider } from "@/components/ui/slider"
import { RestTimer, suggestRestSeconds } from "@/components/workout/RestTimer"
import { SessionSummary } from "@/components/workout/SessionSummary"
import { MovementInput } from "@/components/workout/MovementInput"
import { SessionRankingCard } from "@/components/workout/SessionRankingCard"
import { MaxChangePrompt } from "@/components/workout/MaxChangePrompt"
import {
    canEndSession,
    fromServerSets,
    groupByMovement,
    setsReducer,
    type LocalSet,
} from "@/components/workout/blank-session.state"
import {
    addBlankSet,
    deleteBlankSet,
    discardBlankSession,
    endBlankSession,
    type EndBlankSessionResult,
} from "@/lib/actions/blank-session.actions"
import { parseNumberInput, type MovementSuggestion } from "@/lib/actions/blank-session.helpers"
import type { WorkoutWithSets } from "@/lib/types/training.types"

export function BlankSessionLogger({
    workout,
    suggestions,
}: {
    workout: WorkoutWithSets
    suggestions: MovementSuggestion[]
}) {
    const router = useRouter()
    const [sets, dispatch] = useReducer(setsReducer, workout.exercise_sets, fromServerSets)
    const [movement, setMovement] = useState("")
    const [reps, setReps] = useState("")
    const [weight, setWeight] = useState("")
    const [rir, setRir] = useState<number | null>(null)
    const [restSeconds, setRestSeconds] = useState<number | null>(null)
    const [formError, setFormError] = useState<string | null>(null)
    const [ended, setEnded] = useState<EndBlankSessionResult | null>(null)
    const [isPending, startTransition] = useTransition()

    const save = async (set: Omit<LocalSet, "status">) => {
        try {
            const result = await addBlankSet({
                clientSetId: set.clientSetId,
                workoutId: workout.id,
                exerciseName: set.exerciseName,
                actualReps: set.reps,
                actualWeightKg: set.weightKg,
                rirActual: set.rir,
            })
            if (result.success) {
                dispatch({ type: "saved", clientSetId: set.clientSetId, exerciseName: result.data.exercise_name })
            } else {
                dispatch({ type: "failed", clientSetId: set.clientSetId, error: result.error })
            }
        } catch {
            // No signal: the server action rejects rather than returning a result.
            dispatch({ type: "failed", clientSetId: set.clientSetId, error: "No connection" })
        }
    }

    const addSet = () => {
        const parsedReps = parseNumberInput(reps)
        const parsedWeight = parseNumberInput(weight)
        if (!movement.trim()) return setFormError("Enter a movement.")
        if (parsedReps === null || parsedReps === "invalid" || !Number.isInteger(parsedReps) || parsedReps < 1) {
            return setFormError("Enter reps as a whole number.")
        }
        if (parsedWeight === "invalid") return setFormError("Weight must be a number. Leave it empty for bodyweight.")

        setFormError(null)
        const set = {
            clientSetId: crypto.randomUUID(),
            exerciseName: movement.trim(),
            reps: parsedReps,
            weightKg: parsedWeight,
            rir,
        }
        dispatch({ type: "add", set })
        setRestSeconds(suggestRestSeconds(null, null))
        void save(set)
    }

    const retry = (set: LocalSet) => {
        dispatch({ type: "retry", clientSetId: set.clientSetId })
        void save(set)
    }

    const remove = (set: LocalSet) => {
        // Never reached the server, so there is nothing to delete there.
        if (set.status === "failed") return dispatch({ type: "removed", clientSetId: set.clientSetId })
        startTransition(async () => {
            const result = await deleteBlankSet(workout.id, set.clientSetId)
            if (result.success) dispatch({ type: "removed", clientSetId: set.clientSetId })
            else setFormError(result.error)
        })
    }

    const end = () => {
        const check = canEndSession(sets)
        if (!check.ok) return setFormError(check.reason)
        startTransition(async () => {
            const result = await endBlankSession(workout.id)
            if (result.success) setEnded(result.data)
            else setFormError(result.error)
        })
    }

    const discard = () => {
        if (!window.confirm("Discard this session? Its sets will be deleted.")) return
        startTransition(async () => {
            const result = await discardBlankSession(workout.id)
            if (result.success) router.push("/dashboard")
            else setFormError(result.error)
        })
    }

    if (ended) {
        return (
            <SessionSummary
                entries={[]}
                durationMinutes={ended.durationMinutes}
                onDone={() => router.push("/dashboard")}
            >
                <div className="space-y-4">
                    <SessionRankingCard workoutId={workout.id} initial={null} autoRank />
                    <MaxChangePrompt suggestions={ended.maxSuggestions} />
                </div>
            </SessionSummary>
        )
    }

    return (
        <div className="min-h-screen bg-black text-white pb-44">
            {restSeconds != null && (
                <RestTimer suggestedSeconds={restSeconds} onDismiss={() => setRestSeconds(null)} />
            )}

            <div className="max-w-lg mx-auto px-4 py-6 space-y-6">
                <div className="flex items-center justify-between">
                    <h1 className="text-xl font-space-grotesk font-bold">Blank Session</h1>
                    <button
                        type="button"
                        onClick={discard}
                        disabled={isPending}
                        className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 hover:text-red-400 h-11 px-2"
                    >
                        Discard
                    </button>
                </div>

                {groupByMovement(sets).map(group => (
                    <div key={group.name} className="border border-[#222222] bg-[#0a0a0a]">
                        <p className="px-4 pt-3 font-space-grotesk font-bold">{group.name}</p>
                        <ul className="p-2">
                            {group.sets.map((set, i) => (
                                <li key={set.clientSetId} className="flex items-center gap-3 px-2 min-h-11">
                                    <span className="text-[11px] font-mono text-neutral-600 w-5">{i + 1}</span>
                                    <span className="flex-1 text-sm font-inter text-neutral-200">
                                        {set.reps} × {set.weightKg ? `${set.weightKg} kg` : "BW"}
                                        {set.rir != null ? ` · RIR ${set.rir}` : ""}
                                    </span>
                                    {set.status === "saving" && (
                                        <span className="text-[10px] font-mono text-neutral-500">Saving</span>
                                    )}
                                    {set.status === "failed" && (
                                        <button
                                            type="button"
                                            onClick={() => retry(set)}
                                            className="text-[11px] font-mono text-amber-400 border border-amber-500/40 px-2 h-9"
                                        >
                                            Unsaved · Retry
                                        </button>
                                    )}
                                    {set.status !== "saving" && (
                                        <button
                                            type="button"
                                            onClick={() => remove(set)}
                                            aria-label="Delete set"
                                            className="text-neutral-600 hover:text-red-400 w-9 h-9 flex items-center justify-center"
                                        >
                                            <Trash2 className="w-4 h-4" />
                                        </button>
                                    )}
                                </li>
                            ))}
                        </ul>
                        <button
                            type="button"
                            onClick={() => setMovement(group.name)}
                            className="w-full text-[11px] font-mono uppercase tracking-wider text-cyan-500 h-10 border-t border-[#1a1a1a]"
                        >
                            Add another set
                        </button>
                    </div>
                ))}

                <div className="border border-[#222222] bg-[#0a0a0a] p-4 space-y-3">
                    <MovementInput value={movement} onChange={setMovement} suggestions={suggestions} />
                    <div className="grid grid-cols-2 gap-3">
                        <input
                            inputMode="numeric"
                            value={reps}
                            onChange={(e) => setReps(e.target.value)}
                            placeholder="Reps"
                            aria-label="Reps"
                            className="bg-[#111] border border-[#2a2a2a] px-3 h-12 text-base font-inter text-white focus:border-cyan-500/50 focus:outline-none"
                        />
                        <input
                            inputMode="decimal"
                            value={weight}
                            onChange={(e) => setWeight(e.target.value)}
                            placeholder="kg (empty = BW)"
                            aria-label="Weight in kilograms"
                            className="bg-[#111] border border-[#2a2a2a] px-3 h-12 text-base font-inter text-white focus:border-cyan-500/50 focus:outline-none"
                        />
                    </div>
                    <RIRSlider value={rir ?? -1} onChange={setRir} />
                    {formError && <p className="text-xs font-inter text-red-400">{formError}</p>}
                </div>
            </div>

            <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black via-black/90 to-transparent">
                <div className="max-w-lg mx-auto flex gap-3">
                    <Button onClick={addSet} className="flex-1 h-14">Add Set</Button>
                    <Button onClick={end} variant="outline" disabled={isPending} className="flex-1 h-14">
                        End Protocol
                    </Button>
                </div>
            </div>
        </div>
    )
}
````

Create `src/components/workout/CardioUpload.tsx`:

````tsx
"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { setCardioEffort, uploadCardioFile } from "@/lib/actions/cardio-upload.actions"
import { MAX_FIT_BYTES, OVERSIZE_MESSAGE, type ActivitySummary } from "@/lib/actions/cardio-upload.helpers"

export function CardioUpload() {
    const router = useRouter()
    const [error, setError] = useState<string | null>(null)
    const [existingId, setExistingId] = useState<string | null>(null)
    const [uploaded, setUploaded] = useState<{ workoutId: string; summary: ActivitySummary } | null>(null)
    const [isPending, startTransition] = useTransition()

    const onFile = (file: File | undefined) => {
        if (!file) return
        setError(null)
        setExistingId(null)
        // Over Next's body limit the action never runs, so this check must be here.
        if (file.size > MAX_FIT_BYTES) return setError(OVERSIZE_MESSAGE)

        const form = new FormData()
        form.set("file", file)
        startTransition(async () => {
            try {
                const result = await uploadCardioFile(form)
                if (result.success) {
                    setUploaded(result.data)
                } else {
                    setError(result.error)
                    setExistingId(result.existingWorkoutId ?? null)
                }
            } catch {
                setError("The upload did not finish. Check your connection and try again.")
            }
        })
    }

    /** Ranking runs on the session page, after the RPE so the score can use it. */
    const finish = (rpe: number | null) => {
        if (!uploaded) return
        startTransition(async () => {
            if (rpe != null) {
                const result = await setCardioEffort(uploaded.workoutId, rpe)
                if (!result.success) return setError(result.error)
            }
            router.push(`/session/${uploaded.workoutId}?rank=1`)
        })
    }

    if (uploaded) {
        const { summary } = uploaded
        return (
            <div className="space-y-5">
                <div className="border border-[#222222] bg-[#0a0a0a] p-5">
                    <p className="font-space-grotesk font-bold text-lg">{summary.name}</p>
                    <p className="text-[11px] font-mono text-neutral-500">{summary.localDate}</p>
                    <p className="text-sm font-inter text-neutral-300 mt-2">
                        {summary.durationMinutes} min
                        {summary.distanceKm != null ? ` · ${summary.distanceKm} km` : ""}
                        {summary.avgHeartRateBpm != null ? ` · avg HR ${summary.avgHeartRateBpm}` : ""}
                        {` · ${summary.lapCount} laps`}
                    </p>
                </div>
                <div>
                    <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">
                        How hard was it? (optional)
                    </p>
                    <div className="grid grid-cols-5 gap-2">
                        {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                            <button
                                key={n}
                                type="button"
                                disabled={isPending}
                                onClick={() => finish(n)}
                                className="h-12 border border-[#333333] bg-[#111] text-sm font-mono text-neutral-200 hover:border-cyan-500/50"
                            >
                                {n}
                            </button>
                        ))}
                    </div>
                </div>
                {error && <p className="text-xs font-inter text-red-400">{error}</p>}
                <Button variant="outline" disabled={isPending} onClick={() => finish(null)} className="w-full h-12">
                    Skip
                </Button>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <label className="flex items-center justify-center border border-dashed border-[#333333] h-32 text-sm font-inter text-neutral-300 cursor-pointer">
                {isPending ? "Reading file…" : "Choose a .fit file"}
                <input
                    type="file"
                    accept=".fit"
                    className="hidden"
                    disabled={isPending}
                    onChange={(e) => onFile(e.target.files?.[0])}
                />
            </label>
            {error && (
                <p className="text-xs font-inter text-red-400">
                    {error}{" "}
                    {existingId && (
                        <Link href={`/session/${existingId}`} className="underline">Open that session</Link>
                    )}
                </p>
            )}
        </div>
    )
}
````

Create `src/components/workout/BlankSessionChooser.tsx`:

````tsx
"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { localDateString } from "@/components/workout/blank-session.state"
import { startBlankSession } from "@/lib/actions/blank-session.actions"

export function BlankSessionChooser() {
    const router = useRouter()
    const [error, setError] = useState<string | null>(null)
    const [isPending, startTransition] = useTransition()

    const start = () => {
        setError(null)
        startTransition(async () => {
            const result = await startBlankSession(localDateString())
            if (result.success) router.push(`/session/${result.data.workoutId}`)
            else setError(result.error)
        })
    }

    return (
        <div className="space-y-3">
            <Button onClick={start} disabled={isPending} className="w-full h-14">Start lifting</Button>
            <Button asChild variant="outline" className="w-full h-14">
                <Link href="/session/upload">Upload cardio .fit</Link>
            </Button>
            {error && <p className="text-xs font-inter text-red-400">{error}</p>}
        </div>
    )
}
````

Notes for review: `RIRSlider` takes a number, so `rir ?? -1` renders nothing selected and RIR stays optional. `addSet` dispatches before calling the server, which is what keeps a set on screen when the save fails. `CardioUpload` ranks only after the RPE step, so the score can use the RPE.

- [ ] **Step 3: Create the routes**

Create `src/app/session/new/page.tsx`:

````tsx
import { redirect } from "next/navigation"
import { getOpenBlankSession } from "@/lib/actions/blank-session.actions"
import { BlankSessionChooser } from "@/components/workout/BlankSessionChooser"

export default async function NewBlankSessionPage() {
    const open = await getOpenBlankSession()
    if (open.success && open.data) redirect(`/session/${open.data.id}`)

    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10">
                <h1 className="text-xl font-space-grotesk font-bold mb-6">Blank Session</h1>
                <BlankSessionChooser />
            </div>
        </div>
    )
}
````

Create `src/app/session/upload/page.tsx`:

````tsx
import { CardioUpload } from "@/components/workout/CardioUpload"

export default function UploadCardioPage() {
    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10">
                <h1 className="text-xl font-space-grotesk font-bold mb-6">Upload Cardio</h1>
                <CardioUpload />
            </div>
        </div>
    )
}
````

Create `src/app/session/[id]/page.tsx`:

````tsx
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getWorkoutById } from "@/lib/actions/workout.actions"
import { getMovementSuggestions } from "@/lib/actions/blank-session.actions"
import { getSessionRanking } from "@/lib/actions/session-ranking.actions"
import { BlankSessionLogger } from "@/components/workout/BlankSessionLogger"
import { SessionRankingCard } from "@/components/workout/SessionRankingCard"

// Ranking runs as a Server Action from this page: one Claude call, 60s target.
export const maxDuration = 60

export default async function BlankSessionPage({
    params,
    searchParams,
}: {
    params: Promise<{ id: string }>
    searchParams: Promise<{ rank?: string }>
}) {
    const { id } = await params
    const { rank } = await searchParams
    const result = await getWorkoutById(id)
    if (!result.success) notFound()

    const workout = result.data
    if (workout.source !== "blank") redirect(`/workout/${id}`)

    if (!workout.is_completed) {
        const suggestions = await getMovementSuggestions()
        return <BlankSessionLogger workout={workout} suggestions={suggestions.success ? suggestions.data : []} />
    }

    const ranking = await getSessionRanking(id)

    return (
        <div className="min-h-screen bg-black text-white">
            <div className="max-w-lg mx-auto px-4 py-10 space-y-4">
                <div>
                    <p className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest">{workout.scheduled_date}</p>
                    <h1 className="text-xl font-space-grotesk font-bold">{workout.name}</h1>
                    {workout.actual_duration_minutes != null && (
                        <p className="text-sm font-inter text-neutral-400">{workout.actual_duration_minutes} min</p>
                    )}
                </div>
                <SessionRankingCard
                    workoutId={id}
                    initial={ranking.success ? ranking.data : null}
                    autoRank={rank === "1"}
                />
                <Link href="/dashboard" className="block text-center text-[11px] font-mono uppercase tracking-wider text-neutral-500 h-11 leading-[44px]">
                    Return to Command Center
                </Link>
            </div>
        </div>
    )
}
````

`maxDuration = 60` is on the page because Server Actions take it from the page that invokes them. A completed session shows no max prompt: suggestions appear once, in the post-End flow, so a decline does not come back on revisit.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit 2>&1 | grep -c 'error TS'`
Expected: 24, unchanged from baseline

Run: `npx eslint src/components/workout src/app/session 2>&1 | tail -3`
Expected: no errors in the new files (existing `WorkoutLogger.tsx` findings are baseline)

- [ ] **Step 5: Commit**

````bash
git add src/components/workout/MovementInput.tsx \
  src/components/workout/SessionRankingCard.tsx \
  src/components/workout/MaxChangePrompt.tsx \
  src/components/workout/BlankSessionLogger.tsx \
  src/components/workout/CardioUpload.tsx \
  src/components/workout/BlankSessionChooser.tsx \
  src/app/session/new/page.tsx \
  src/app/session/upload/page.tsx \
  'src/app/session/[id]/page.tsx' \
  src/components/workout/SessionSummary.tsx \
  src/middleware.ts
git commit -m "feat(session): blank session logger, upload and routes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 10: Entry points and ad-hoc retirement

**Files:**
- Create: `src/components/dashboard/BlankSessionEntry.tsx`
- Modify: `src/app/dashboard/page.tsx`, `src/app/data/page.tsx`, `src/app/workout/[id]/page.tsx`
- Modify: `src/components/dashboard/TrainingDayList.tsx`, `src/components/dashboard/SessionPoolClient.tsx:535`
- Modify: `src/lib/actions/inventory.actions.ts:1102-1295` (delete `logAdhocWorkout`)
- Delete: `src/components/dashboard/AdhocSessionModal.tsx`
- Verify: `grep`, `tsc`, `npm test`, `next build`

**Interfaces:**
- Consumes: `getOpenBlankSession` (Task 4); routes from Task 9.
- Produces: `<BlankSessionEntry />`, an async server component that links to `/session/new`, or to the open session as a resume link. Mounted on the dashboard and `/data`, including both no-active-block states.
- Removes: `logAdhocWorkout`, `AdhocSessionModal`, and the `mesocycleId` and `weekNumber` props of `TrainingDayList`.

- [ ] **Step 1: Confirm nothing else uses the ad-hoc path**

Run: `grep -rn 'logAdhocWorkout\|AdhocSessionModal' src tests`
Expected: only `AdhocSessionModal.tsx`, `TrainingDayList.tsx` and `inventory.actions.ts`. If anything else appears, keep `logAdhocWorkout` and tell Steven.

- [ ] **Step 2: Create the entry point**

Create `src/components/dashboard/BlankSessionEntry.tsx`:

````tsx
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { getOpenBlankSession } from "@/lib/actions/blank-session.actions"

/** Entry to off-programme training, or the way back into a session left open. */
export async function BlankSessionEntry() {
    const open = await getOpenBlankSession()
    const session = open.success ? open.data : null

    return (
        <Link
            href={session ? `/session/${session.id}` : "/session/new"}
            className={`flex items-center justify-between px-4 h-12 my-3 border text-[12px] font-mono uppercase tracking-wider transition-colors ${session
                ? "border-amber-500/50 text-amber-400"
                : "border-neutral-700 text-neutral-300 hover:text-white hover:border-neutral-500"
                }`}
        >
            {session ? `Resume blank session (${session.exercise_sets.length} sets)` : "Blank session"}
            <ArrowRight className="w-3 h-3" />
        </Link>
    )
}
````

- [ ] **Step 3: Mount it and route blank sessions away from the programmed logger**

Dashboard and `/data` both return early with no active block, so the entry goes in those branches too. The old modal only rendered when training days existed, which is why it could not serve as the entry. Historic ad-hoc rows stay readable: they are ordinary inventory-linked workouts.

Patch `src/app/dashboard/page.tsx`:

````bash
git apply <<'PATCH'
--- a/src/app/dashboard/page.tsx
+++ b/src/app/dashboard/page.tsx
@@ -11,6 +11,7 @@
 import { OverrunSignalBanner } from "@/components/reality-check/OverrunSignalBanner"
 import { CheckInBanner } from "@/components/dashboard/CheckInBanner"
 import { getDueCheckIn } from "@/lib/actions/check-in.actions"
+import { BlankSessionEntry } from "@/components/dashboard/BlankSessionEntry"
 
 // Lazy next-week generation (generateNextWeekPool / regenerateCurrentWeekPool)
 // runs as a Server Action on this route and makes a single large Claude call
@@ -41,7 +42,12 @@
 
     // No active block — empty state with link to last retrospective
     if (!data.currentMesocycle) {
-        return <DashboardNoActiveBlockEmpty />
+        return (
+            <>
+                <DashboardNoActiveBlockEmpty />
+                <div className="max-w-md mx-auto"><BlankSessionEntry /></div>
+            </>
+        )
     }
 
     // Compute nudge condition (end_date passed OR all sessions resolved)
@@ -120,6 +126,8 @@
                 </div>
             </div>
 
+            <BlankSessionEntry />
+
             {dueCheckIn?.due && !dueCheckIn.alreadyReported && (
                 <CheckInBanner weekNumber={dueCheckIn.weekNumber} />
             )}
PATCH
````

Patch `src/app/data/page.tsx`:

````bash
git apply <<'PATCH'
--- a/src/app/data/page.tsx
+++ b/src/app/data/page.tsx
@@ -2,6 +2,7 @@
 import { getTrainingOverview, getHealthSnapshot, getTrainingAdherence } from "@/lib/actions/data.actions"
 import { TrainingOverview } from "@/components/data/TrainingOverview"
 import { HealthSnapshotTile } from "@/components/data/overview/HealthSnapshotTile"
+import { BlankSessionEntry } from "@/components/dashboard/BlankSessionEntry"
 
 export default async function DataPage() {
     const [trainingRes, healthRes, adherenceRes] = await Promise.all([
@@ -45,6 +46,19 @@
                         Start a mesocycle to see your training data here.
                     </p>
                 </div>
+                <BlankSessionEntry />
+                {data.recentSessions.length > 0 && (
+                    <div className="mb-4">
+                        <h3 className="text-[10px] font-mono text-neutral-500 uppercase tracking-widest mb-2">Recent Activity</h3>
+                        <ul className="space-y-1">
+                            {data.recentSessions.map(s => (
+                                <li key={s.id} className="text-xs font-inter text-neutral-300">
+                                    {s.scheduledDate} · {s.name}{s.keyMetric ? ` · ${s.keyMetric}` : ""}
+                                </li>
+                            ))}
+                        </ul>
+                    </div>
+                )}
                 {healthTile}
             </div>
         )
@@ -52,6 +66,7 @@
 
     return (
         <div className="animate-in fade-in duration-500">
+            <div className="px-4"><BlankSessionEntry /></div>
             <TrainingOverview data={data} adherence={adherence} healthTile={healthTile} />
         </div>
     )
PATCH
````

Patch `src/app/workout/[id]/page.tsx`:

````bash
git apply <<'PATCH'
--- a/src/app/workout/[id]/page.tsx
+++ b/src/app/workout/[id]/page.tsx
@@ -2,6 +2,7 @@
 import { getProfile } from "@/lib/actions/onboarding.actions"
 import type { WorkoutWithSets } from "@/lib/types/training.types"
 import { AlertTriangle } from "lucide-react"
+import { redirect } from "next/navigation"
 import { WorkoutLogger } from "@/components/workout/WorkoutLogger"
 import { createClient } from "@/lib/supabase/server"
 import { getTrainingMax } from "@/lib/actions/training-maxes.actions"
@@ -23,6 +24,9 @@
             </div>
         )
     }
+
+    // WorkoutLogger is built around pre-scaffolded sets; a blank session has its own screen.
+    if (result.data.source === "blank") redirect(`/session/${id}`)
 
     const displayWeightsAsPercentages = profileResult.success && profileResult.data?.display_weights_as_percentages === true
 
PATCH
````

- [ ] **Step 4: Retire the ad-hoc entry**

Patch `src/components/dashboard/TrainingDayList.tsx`:

````bash
git apply <<'PATCH'
--- a/src/components/dashboard/TrainingDayList.tsx
+++ b/src/components/dashboard/TrainingDayList.tsx
@@ -1,7 +1,6 @@
 'use client'
 
 import { TrainingDayCard } from './TrainingDayCard'
-import { AdhocSessionModal } from './AdhocSessionModal'
 import type { SessionInventory } from '@/lib/types/inventory.types'
 import type { WorkoutWithSets } from '@/lib/types/training.types'
 
@@ -14,15 +13,11 @@
 interface TrainingDayListProps {
     trainingDays: TrainingDay[]
     sessionPool: WorkoutWithSets[]
-    mesocycleId: string | undefined
-    weekNumber: number | undefined
 }
 
 export function TrainingDayList({
     trainingDays,
     sessionPool,
-    mesocycleId,
-    weekNumber,
 }: TrainingDayListProps) {
     const allDayNumbers = trainingDays.map(d => d.dayNumber)
 
@@ -63,14 +58,6 @@
                         />
                     ))}
             </div>
-
-            {/* Ad-hoc session button — shown if we have context */}
-            {mesocycleId && weekNumber != null && (
-                <AdhocSessionModal
-                    mesocycleId={mesocycleId}
-                    weekNumber={weekNumber}
-                />
-            )}
         </div>
     )
 }
PATCH
````

Patch `src/components/dashboard/SessionPoolClient.tsx`:

````bash
git apply <<'PATCH'
--- a/src/components/dashboard/SessionPoolClient.tsx
+++ b/src/components/dashboard/SessionPoolClient.tsx
@@ -535,8 +535,6 @@
             <TrainingDayList
                 trainingDays={data.trainingDays}
                 sessionPool={sessionPool}
-                mesocycleId={currentMesocycle?.id}
-                weekNumber={currentWeek?.week_number}
             />
 
             {/* Upcoming weeks: unallocated inventory */}
PATCH
````

Patch `src/lib/actions/inventory.actions.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/inventory.actions.ts
+++ b/src/lib/actions/inventory.actions.ts
@@ -1100,198 +1100,6 @@
 }
 
 /**
- * Log an ad-hoc workout that was not part of the original session inventory.
- *
- * Creates a session_inventory entry (priority = 3, optional) and a linked workout.
- * If trainingDay is omitted the next available day in the week is used.
- */
-export async function logAdhocWorkout(
-    mesocycleId: string,
-    weekNumber: number,
-    data: {
-        name: string
-        modality: string
-        notes?: string
-        trainingDay?: number
-    }
-): Promise<ActionResult<{ sessionId: string; workoutId: string }>> {
-    const supabase = await createClient()
-
-    const { data: { user }, error: authError } = await supabase.auth.getUser()
-    if (authError || !user) {
-        return { success: false, error: 'Not authenticated' }
-    }
-
-    // Verify the mesocycle belongs to this user
-    const { data: mesocycle, error: mesoError } = await supabase
-        .from('mesocycles')
-        .select('id')
-        .eq('id', mesocycleId)
-        .eq('user_id', user.id)
-        .single()
-
-    if (mesoError || !mesocycle) {
-        return { success: false, error: 'Mesocycle not found' }
-    }
-
-    // Load athlete two-a-day preference
-    const { data: profile } = await supabase
-        .from('profiles')
-        .select('two_a_day, available_days')
-        .eq('id', user.id)
-        .single()
-
-    const twoADay: TwoADayWillingness = (profile?.two_a_day as TwoADayWillingness) ?? 'no'
-    const availableDays: number = profile?.available_days ?? 7
-
-    // Determine training day + slot
-    let resolvedDay: number
-    let resolvedSlot: 1 | 2
-
-    if (data.trainingDay !== undefined) {
-        resolvedDay = data.trainingDay
-    } else {
-        // Find the next day that has a free slot
-        const { data: existingSessions } = await supabase
-            .from('session_inventory')
-            .select('training_day, session_slot')
-            .eq('mesocycle_id', mesocycleId)
-            .eq('user_id', user.id)
-            .eq('week_number', weekNumber)
-            .not('training_day', 'is', null)
-
-        const occupancy = new Map<number, Set<number>>()
-        for (const s of existingSessions ?? []) {
-            if (s.training_day === null) continue
-            if (!occupancy.has(s.training_day)) occupancy.set(s.training_day, new Set())
-            if (s.session_slot !== null) occupancy.get(s.training_day)!.add(s.session_slot)
-        }
-
-        // Find first day that has an empty slot 1 (prefer empty days)
-        let found = false
-        for (let d = 1; d <= availableDays + 3; d++) {
-            const slots = occupancy.get(d) ?? new Set()
-            if (!slots.has(1)) {
-                resolvedDay = d
-                found = true
-                break
-            }
-        }
-
-        if (!found) {
-            // All days up to availableDays+3 have slot 1 occupied; try slot 2 if allowed
-            if (twoADay !== 'no') {
-                for (let d = 1; d <= availableDays + 3; d++) {
-                    const slots = occupancy.get(d) ?? new Set()
-                    if (!slots.has(2)) {
-                        resolvedDay = d
-                        found = true
-                        break
-                    }
-                }
-            }
-        }
-
-        if (!found) {
-            // Fallback: append beyond current max day
-            const maxDay = Math.max(0, ...Array.from(occupancy.keys()))
-            resolvedDay = maxDay + 1
-        }
-    }
-
-    // Determine slot for the resolved day
-    const { data: dayOccupants } = await supabase
-        .from('session_inventory')
-        .select('session_slot')
-        .eq('mesocycle_id', mesocycleId)
-        .eq('user_id', user.id)
-        .eq('week_number', weekNumber)
-        .eq('training_day', resolvedDay!)
-
-    const takenSlots = new Set((dayOccupants ?? []).map(s => s.session_slot))
-
-    if (!takenSlots.has(1)) {
-        resolvedSlot = 1
-    } else if (!takenSlots.has(2) && twoADay !== 'no') {
-        resolvedSlot = 2
-    } else {
-        // Day is full — append to next available day
-        resolvedDay = resolvedDay! + 1
-        resolvedSlot = 1
-    }
-
-    // Create session_inventory entry
-    const { data: newSession, error: sessionInsertError } = await supabase
-        .from('session_inventory')
-        .insert({
-            mesocycle_id: mesocycleId,
-            user_id: user.id,
-            week_number: weekNumber,
-            name: data.name,
-            modality: data.modality,
-            coach_notes: data.notes ?? 'Ad-hoc session',
-            session_priority: 3,
-            training_day: resolvedDay!,
-            session_slot: resolvedSlot,
-            is_approved: true,
-        })
-        .select('id')
-        .single()
-
-    if (sessionInsertError || !newSession) {
-        return { success: false, error: sessionInsertError?.message ?? 'Failed to create session' }
-    }
-
-    // Find microcycle for this week
-    const { data: microcycle } = await supabase
-        .from('microcycles')
-        .select('id, start_date')
-        .eq('mesocycle_id', mesocycleId)
-        .eq('week_number', weekNumber)
-        .eq('user_id', user.id)
-        .maybeSingle()
-
-    if (!microcycle) {
-        // Clean up the session we just inserted
-        await supabase.from('session_inventory').delete().eq('id', newSession.id)
-        return { success: false, error: `No microcycle found for week ${weekNumber}` }
-    }
-
-    // Compute synthetic scheduled_date
-    const offsetDate = new Date(microcycle.start_date)
-    offsetDate.setDate(offsetDate.getDate() + (resolvedDay! - 1))
-    const syntheticDate = offsetDate.toISOString().split('T')[0]
-
-    // Create workout entry
-    const { data: workout, error: workoutInsertError } = await supabase
-        .from('workouts')
-        .insert({
-            user_id: user.id,
-            microcycle_id: microcycle.id,
-            modality: data.modality,
-            name: data.name,
-            coach_notes: data.notes ?? 'Ad-hoc session',
-            scheduled_date: syntheticDate,
-            is_completed: false,
-            is_allocated: true,
-            session_inventory_id: newSession.id,
-        })
-        .select('id')
-        .single()
-
-    if (workoutInsertError || !workout) {
-        // Clean up the orphaned session_inventory row
-        await supabase.from('session_inventory').delete().eq('id', newSession.id)
-        return { success: false, error: workoutInsertError?.message ?? 'Failed to create workout' }
-    }
-
-    return {
-        success: true,
-        data: { sessionId: newSession.id, workoutId: workout.id }
-    }
-}
-
-/**
  * Deallocate an entire week - clears scheduled dates and deletes workouts.
  * Use this to reset a week's schedule and re-allocate with different dates.
  */
PATCH
````

````bash
git rm src/components/dashboard/AdhocSessionModal.tsx
````

- [ ] **Step 5: Verify**

Run: `npm test && npx tsc --noEmit 2>&1 | grep -c 'error TS'`
Expected: all pass; 24

Run: `NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x SUPABASE_SERVICE_ROLE_KEY=x ANTHROPIC_API_KEY=x npm run build`
Expected: success, with `/session/[id]`, `/session/new` and `/session/upload` listed

- [ ] **Step 6: Commit**

````bash
git add src/components/dashboard/BlankSessionEntry.tsx \
  src/app/dashboard/page.tsx \
  src/app/data/page.tsx \
  'src/app/workout/[id]/page.tsx' \
  src/components/dashboard/TrainingDayList.tsx \
  src/components/dashboard/SessionPoolClient.tsx \
  src/lib/actions/inventory.actions.ts
git commit -m "feat(session): blank session entry points, retire ad-hoc modal" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 11: Coach context

**Files:**
- Create: `src/lib/engine/_shared/recent-blank-sessions.ts`
- Modify: `src/lib/ai/prompts/athlete-history.ts`, `src/lib/ai/prompts/programming.ts`, `src/lib/ai/prompts/recovery-coach.ts`
- Modify: `src/lib/types/coach-context.ts`, `src/lib/engine/mesocycle/context.ts`, `src/lib/engine/microcycle/generate-pool.ts`, `src/lib/engine/session/regenerate.ts`
- Test: `src/lib/engine/_shared/__tests__/recent-blank-sessions.test.ts`, `src/lib/ai/prompts/__tests__/blank-session-context.test.ts`, `src/lib/engine/mesocycle/__tests__/build-athlete-context-extended.test.ts`

**Interfaces:**
- Consumes: `workouts.source`, `session_assessments.score` (Task 1).
- Produces: `loadRecentBlankSessions(userId, since): Promise<RecentBlankSession[]>`, best-effort; `blankSessionsSince(weekStart, now?): string`.
- Produces: `RecentBlankSession { date, name, modality, durationMinutes, movements[], cardio, score }` and `formatRecentBlankSessions(sessions, now): string | null`, both in `athlete-history.ts`.
- Produces: `recentBlankSessions?` on `AthleteContextPacket` and `ProgrammingContext`.

- [ ] **Step 1: Write the failing tests**

The spec's null-target fix is done by shape, not by patching the lines. `targetReps: s.target_reps ?? 0` (`context.ts:282`, also `generate-pool.ts:243` and `session/regenerate.ts:271`) and `missedCount` (`context.ts:333`) only see rows queried by microcycle, and a blank row has none. Blank sessions travel in their own field with no target in the type, so `3×0` and `MISSED` cannot arise. The tests pin that.

The call sits in `buildAthleteContext`, not `loadPreviousWeekData` as the spec says, because that function only runs for week 2 onward, and a new block's week 1 is when off-programme work matters most.

Create `src/lib/engine/_shared/__tests__/recent-blank-sessions.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { blankSessionsSince, loadRecentBlankSessions } from '../recent-blank-sessions'

const blank = {
    id: 'b1', user_id: 'u1', source: 'blank', is_completed: true, name: 'Blank session', modality: 'LIFTING',
    scheduled_date: '2026-11-02', actual_duration_minutes: 45,
}

function seed(tables: Record<string, unknown[]>) {
    current.fake = createFakeSupabase({ tables: tables as never })
}

beforeEach(() => seed({ workouts: [], exercise_sets: [], cardio_logs: [], session_assessments: [] }))

describe('blankSessionsSince', () => {
    it('reaches back one week from the week start', () => {
        expect(blankSessionsSince('2026-11-09')).toBe('2026-11-02')
    })

    it('falls back to a week before now with no week start', () => {
        expect(blankSessionsSince(null, new Date('2026-11-09T12:00:00.000Z'))).toBe('2026-11-02')
    })
})

describe('loadRecentBlankSessions', () => {
    it('summarizes lifting per movement, with its score', async () => {
        seed({
            workouts: [blank],
            exercise_sets: [
                { workout_id: 'b1', exercise_name: 'Sled Drag', actual_reps: 10, actual_weight_kg: 60 },
                { workout_id: 'b1', exercise_name: 'Sled Drag', actual_reps: 10, actual_weight_kg: 80 },
            ],
            cardio_logs: [],
            session_assessments: [{ workout_id: 'b1', user_id: 'u1', score: 7 }],
        })
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([{
            date: '2026-11-02', name: 'Blank session', modality: 'LIFTING', durationMinutes: 45,
            movements: [{ name: 'Sled Drag', sets: 2, topWeightKg: 80, totalReps: 20 }],
            cardio: null, score: 7,
        }])
    })

    it('reads cardio from its log, with no sets', async () => {
        seed({
            workouts: [{ ...blank, modality: 'CARDIO', name: 'Run' }],
            exercise_sets: [],
            cardio_logs: [{ workout_id: 'b1', distance_km: 5, avg_heart_rate_bpm: null, perceived_effort_rpe: 6 }],
            session_assessments: [],
        })
        const [row] = await loadRecentBlankSessions('u1', '2026-11-01')
        expect(row.cardio).toEqual({ distanceKm: 5, avgHeartRateBpm: null, rpe: 6 })
    })

    it('skips open sessions, programmed workouts and anything before the window', async () => {
        seed({
            workouts: [
                { ...blank, id: 'open', is_completed: false },
                { ...blank, id: 'prog', source: 'programmed' },
                { ...blank, id: 'old', scheduled_date: '2026-09-01' },
            ],
            exercise_sets: [], cardio_logs: [], session_assessments: [],
        })
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([])
    })

    it('degrades to none on a failed read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        current.fake.failNext('workouts', 'select')
        expect(await loadRecentBlankSessions('u1', '2026-11-01')).toEqual([])
    })
})
````

Create `src/lib/ai/prompts/__tests__/blank-session-context.test.ts`:

````ts
import { describe, expect, it } from 'vitest'
import { formatRecentBlankSessions, type RecentBlankSession } from '../athlete-history'
import { buildProgrammingUserPrompt, buildSingleSessionUserPrompt } from '../programming'
import { buildRecoveryAssessmentUserPrompt } from '../recovery-coach'

const now = new Date('2026-11-05T12:00:00.000Z')
const lift: RecentBlankSession = {
    date: '2026-11-02', name: 'Blank session', modality: 'LIFTING', durationMinutes: 45,
    movements: [{ name: 'Sled Drag', sets: 3, topWeightKg: 80, totalReps: 30 }],
    cardio: null, score: 7,
}
const run: RecentBlankSession = {
    date: '2026-11-04', name: 'Run', modality: 'CARDIO', durationMinutes: 30, movements: [],
    cardio: { distanceKm: 5, avgHeartRateBpm: null, rpe: 6 }, score: null,
}

const profile = { lifting_experience: 'advanced' }
const programmingCtx = {
    profile, injuries: [], benchmarks: [], recentTraining: [], weekNumber: 2, totalWeeks: 6, isDeload: false,
    targetRir: 2, mesocycleGoal: 'STRENGTH', isBenchmarkDiscovery: false,
}

describe('formatRecentBlankSessions', () => {
    it('renders nothing when there are none', () => {
        expect(formatRecentBlankSessions([], now)).toBeNull()
    })

    it('dates every line and shapes it as completed work', () => {
        const text = formatRecentBlankSessions([lift, run], now)!
        expect(text).toContain('2026-11-02, 3 days ago: Blank session [LIFTING], 45 min — Sled Drag 3 sets, 30 reps, top 80kg (self-history score 7/10)')
        expect(text).toContain('2026-11-04, 1 day ago: Run [CARDIO], 30 min — 5 km, RPE 6')
        expect(text).toContain('COMPLETED')
    })

    it('never renders a target and omits absent heart rate', () => {
        const text = formatRecentBlankSessions([lift, run], now)!
        expect(text).not.toMatch(/target:|targetReps|×0|x0/i)
        expect(text).not.toContain('HR')
    })
})

describe('coach prompts', () => {
    it('reach the weekly programming prompt', () => {
        const text = buildProgrammingUserPrompt({ ...programmingCtx, recentBlankSessions: [lift] } as never, now)
        expect(text).toContain('OFF-PROGRAMME WORK ALREADY COMPLETED')
        expect(text).toContain('Sled Drag')
    })

    it('leave the weekly prompt unchanged when there are none', () => {
        const without = buildProgrammingUserPrompt(programmingCtx as never, now)
        expect(without).not.toContain('OFF-PROGRAMME')
    })

    it('reach the single-session prompt', () => {
        const text = buildSingleSessionUserPrompt({
            ...programmingCtx, recentBlankSessions: [lift], mode: 'add', requestedCategory: 'LIFTING', existingPool: [],
            profile: { ...profile, session_duration_minutes: 60 },
        } as never)
        expect(text).toContain('Sled Drag')
    })

    it('reach the recovery prompt as completed work, never MISSED, with counts untouched', () => {
        const text = buildRecoveryAssessmentUserPrompt({
            profile, previousWeekSessions: [], recentBlankSessions: [lift], mesocycleGoal: 'STRENGTH',
            weekNumber: 2, totalWeeks: 6, targetRir: 2, isDeload: false,
            previousWeekLoadSummary: {
                sessionCount: 4, completedCount: 4, missedCount: 0, totalSpinalLoad: 1, totalCnsLoad: 1,
                totalLowerBodySets: 1, totalUpperBodySets: 1, avgDailyLoad: 1, peakDayLoad: 1,
            },
        } as never)
        expect(text).toContain('Sled Drag')
        expect(text).toContain('4 total, 4 completed, 0 missed')
        expect(text).not.toContain('MISSED')
    })
})
````

Patch `src/lib/engine/mesocycle/__tests__/build-athlete-context-extended.test.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/engine/mesocycle/__tests__/build-athlete-context-extended.test.ts
+++ b/src/lib/engine/mesocycle/__tests__/build-athlete-context-extended.test.ts
@@ -1,4 +1,12 @@
 import { describe, expect, it, vi, beforeEach } from 'vitest'
+
+const { loadRecentBlankSessions } = vi.hoisted(() => ({
+    loadRecentBlankSessions: vi.fn(async () => [] as unknown[]),
+}))
+vi.mock('@/lib/engine/_shared/recent-blank-sessions', () => ({
+    loadRecentBlankSessions,
+    blankSessionsSince: () => '2026-10-26',
+}))
 
 const state: { retrospective: any; pendingNotes: any } = {
     retrospective: null,
@@ -95,6 +103,14 @@
         state.pendingNotes = null
     })
 
+    it('carries blank sessions in week 1, where there is no previous week to read', async () => {
+        const session = { date: '2026-10-28', name: 'Blank session', modality: 'LIFTING' }
+        loadRecentBlankSessions.mockResolvedValueOnce([session])
+        const r = await buildAthleteContext('user-1', 'meso-1', 1)
+        expect(r.success && r.data.recentBlankSessions).toEqual([session])
+        expect(r.success && r.data.previousWeekSessions).toBeUndefined()
+    })
+
     it('returns retrospective when present', async () => {
         state.retrospective = {
             schemaVersion: '1.0',
PATCH
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/engine src/lib/ai/prompts`
Expected: FAIL: unresolved `../recent-blank-sessions`; `formatRecentBlankSessions` undefined

- [ ] **Step 3: Add the formatter and loader**

Patch `src/lib/ai/prompts/athlete-history.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/ai/prompts/athlete-history.ts
+++ b/src/lib/ai/prompts/athlete-history.ts
@@ -47,3 +47,46 @@
         })
         .join(separator)
 }
+
+/** A finished off-programme session. Completed work: it has no targets to miss. */
+export interface RecentBlankSession {
+    date: string
+    name: string
+    modality: string
+    durationMinutes: number | null
+    /** Lifting: one entry per movement. */
+    movements: Array<{ name: string; sets: number; topWeightKg: number | null; totalReps: number }>
+    /** Cardio: one line from the log. */
+    cardio: { distanceKm: number | null; avgHeartRateBpm: number | null; rpe: number | null } | null
+    score: number | null
+}
+
+function blankSessionLine(s: RecentBlankSession, now: Date): string {
+    const days = daysAgo(s.date, now)
+    const when = `${s.date}, ${days === 1 ? '1 day' : `${days} days`} ago`
+    const duration = s.durationMinutes != null ? `, ${s.durationMinutes} min` : ''
+    const detail = s.modality === 'LIFTING'
+        ? s.movements
+            .map(m => `${m.name} ${m.sets} sets, ${m.totalReps} reps${m.topWeightKg ? `, top ${m.topWeightKg}kg` : ''}`)
+            .join('; ')
+        : [
+            s.cardio?.distanceKm != null ? `${s.cardio.distanceKm} km` : null,
+            s.cardio?.avgHeartRateBpm != null ? `avg HR ${s.cardio.avgHeartRateBpm}` : null,
+            s.cardio?.rpe != null ? `RPE ${s.cardio.rpe}` : null,
+        ].filter(Boolean).join(', ')
+    const score = s.score != null ? ` (self-history score ${s.score}/10)` : ''
+    return `${when}: ${s.name} [${s.modality}]${duration}${detail ? ` — ${detail}` : ''}${score}`
+}
+
+/**
+ * Off-programme work as completed training. Never shaped as a target or a miss:
+ * these sessions were not prescribed, so "target" and "missed" have no meaning here.
+ */
+export function formatRecentBlankSessions(sessions: RecentBlankSession[], now: Date): string | null {
+    if (sessions.length === 0) return null
+    return `── OFF-PROGRAMME WORK ALREADY COMPLETED ──
+${sessions.map(s => `- ${blankSessionLine(s, now)}`).join('\n')}
+
+OFF-PROGRAMME INSTRUCTION: This is training the athlete chose and finished outside the programme. Count it as completed fatigue and stimulus when setting this week's load. It does not change block progress and is not a missed or partial session.
+`
+}
PATCH
````

Create `src/lib/engine/_shared/recent-blank-sessions.ts`:

````ts
/**
 * Loads finished blank sessions for coach context, by date: they have no
 * microcycle, so every microcycle-scoped read skips them.
 */

import { subDays } from 'date-fns'
import { createClient } from '@/lib/supabase/server'
import type { RecentBlankSession } from '@/lib/ai/prompts/athlete-history'

/** Start of the week before `weekStart` (or before today), as YYYY-MM-DD. */
export function blankSessionsSince(weekStart: string | null | undefined, now: Date = new Date()): string {
    const anchor = weekStart ? new Date(`${weekStart}T00:00:00.000Z`) : now
    return subDays(anchor, 7).toISOString().slice(0, 10)
}

interface SetRow {
    exercise_name: string
    actual_reps: number | null
    actual_weight_kg: number | null
}

function summarizeMovements(sets: SetRow[]): RecentBlankSession['movements'] {
    const byName = new Map<string, RecentBlankSession['movements'][number]>()
    for (const s of sets) {
        if (s.actual_reps == null) continue
        const held = byName.get(s.exercise_name) ?? { name: s.exercise_name, sets: 0, topWeightKg: null, totalReps: 0 }
        held.sets += 1
        held.totalReps += s.actual_reps
        if (s.actual_weight_kg && s.actual_weight_kg > (held.topWeightKg ?? 0)) held.topWeightKg = s.actual_weight_kg
        byName.set(s.exercise_name, held)
    }
    return [...byName.values()]
}

/**
 * Best-effort, like the recent-metcon read in generate-pool: a failed read logs and
 * returns none, because missing colour must not block a week's generation.
 *
 * @param since YYYY-MM-DD, inclusive, compared to scheduled_date
 */
export async function loadRecentBlankSessions(userId: string, since: string): Promise<RecentBlankSession[]> {
    const supabase = await createClient()

    const { data, error } = await supabase
        .from('workouts')
        .select('id, name, modality, scheduled_date, actual_duration_minutes, exercise_sets (exercise_name, actual_reps, actual_weight_kg), cardio_logs (distance_km, avg_heart_rate_bpm, perceived_effort_rpe)')
        .eq('user_id', userId)
        .eq('source', 'blank')
        .eq('is_completed', true)
        .gte('scheduled_date', since)
        .order('scheduled_date', { ascending: false })
        .limit(20)

    if (error) {
        console.error('[loadRecentBlankSessions] read failed', error)
        return []
    }

    const rows = data ?? []
    if (rows.length === 0) return []

    const { data: scores, error: scoreErr } = await supabase
        .from('session_assessments')
        .select('workout_id, score')
        .in('workout_id', rows.map(r => r.id))
        .eq('user_id', userId)
    if (scoreErr) console.error('[loadRecentBlankSessions] score read failed', scoreErr)
    const scoreOf = new Map((scores ?? []).map(s => [s.workout_id, s.score]))

    return rows.map(r => {
        const log = (r.cardio_logs ?? [])[0]
        return {
            date: r.scheduled_date,
            name: r.name,
            modality: r.modality,
            durationMinutes: r.actual_duration_minutes,
            movements: summarizeMovements(r.exercise_sets ?? []),
            cardio: log
                ? {
                    distanceKm: log.distance_km != null ? Number(log.distance_km) : null,
                    avgHeartRateBpm: log.avg_heart_rate_bpm,
                    rpe: log.perceived_effort_rpe != null ? Number(log.perceived_effort_rpe) : null,
                }
                : null,
            score: scoreOf.get(r.id) ?? null,
        }
    })
}
````

- [ ] **Step 4: Wire the context and prompts**

Patch `src/lib/types/coach-context.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/types/coach-context.ts
+++ b/src/lib/types/coach-context.ts
@@ -10,6 +10,7 @@
  * - AdjustmentDirective: Head Coach's targeted modification order
  */
 
+import type { RecentBlankSession } from '@/lib/ai/prompts/athlete-history'
 import type { Profile, AthleteInjury, AthleteBenchmark, RecentTrainingActivity } from './database.types'
 import type { MuscleGroupVolume } from './training.types'
 import type { BlockRetrospectiveSnapshot } from '@/lib/types/block-retrospective.types'
@@ -58,6 +59,9 @@
     // Previous week data (for weekly adjustments)
     previousWeekSessions?: PreviousWeekSummary[]
     previousWeekLoadSummary?: WeeklyLoadSummary
+    /** Off-programme work finished since the start of last week. Separate from
+     *  previousWeekSessions on purpose: those carry targets and a missed count. */
+    recentBlankSessions?: RecentBlankSession[]
 
     // Carryover from prior block (Block N+1 wizard)
     latestBlockRetrospective?: BlockRetrospectiveSnapshot | null
PATCH
````

Patch `src/lib/engine/mesocycle/context.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/engine/mesocycle/context.ts
+++ b/src/lib/engine/mesocycle/context.ts
@@ -28,6 +28,7 @@
 import type { EnduranceMethodologyContext } from '@/lib/ai/prompts/endurance-coach'
 import { computeWeeklyLoadSummary } from '@/lib/scheduling/load-scoring'
 import { getAthleteState } from '@/lib/athlete/get-athlete-state'
+import { blankSessionsSince, loadRecentBlankSessions } from '@/lib/engine/_shared/recent-blank-sessions'
 import {
     calculate531Wave,
     resolveTrainingMaxForExercise,
@@ -193,6 +194,10 @@
         pendingPlannerNotes,
         athleteState,
     }
+
+    // Outside the weekNumber > 1 guard below: week 1 of a new block still needs to
+    // know what the athlete did off-programme just before it.
+    ctx.recentBlankSessions = await loadRecentBlankSessions(userId, blankSessionsSince(microcycle?.start_date))
 
     // Load previous week data if requested
     if (options?.includePreviousWeek && weekNumber > 1) {
PATCH
````

Patch `src/lib/engine/microcycle/generate-pool.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/engine/microcycle/generate-pool.ts
+++ b/src/lib/engine/microcycle/generate-pool.ts
@@ -27,6 +27,7 @@
 import { computeWeeklyLoadSummary } from '@/lib/scheduling/load-scoring'
 import { buildMethodologyContext } from '@/lib/engine/_shared/methodology-context'
 import { deduplicateBenchmarks } from '@/lib/engine/mesocycle/context'
+import { blankSessionsSince, loadRecentBlankSessions } from '@/lib/engine/_shared/recent-blank-sessions'
 import { extractWeekBrief } from '@/lib/engine/mesocycle/strategy'
 import { MesocycleStrategySchema, type MesocycleStrategyValidated } from '@/lib/ai/schemas/week-brief'
 import {
@@ -300,6 +301,9 @@
         }
     }
 
+    // ─── Step 4c-bis: Off-programme work (no microcycle, so read by date) ────
+    const recentBlankSessions = await loadRecentBlankSessions(user.id, blankSessionsSince(microcycle.start_date))
+
     // ─── Step 4d: Load external loads for this week ──────────────────────────
     const { data: externalLoadsRaw } = await supabase
         .from('external_load_logs')
@@ -388,6 +392,7 @@
         mesocycleGoal: mesocycleData.goal,
         isBenchmarkDiscovery,
         previousWeekSessions,
+        recentBlankSessions,
         recentConditioning: recentConditioning.length > 0 ? recentConditioning : undefined,
         coachAdjustments,
         externalLoads: externalLoads.length > 0 ? externalLoads : undefined,
PATCH
````

Patch `src/lib/engine/session/regenerate.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/engine/session/regenerate.ts
+++ b/src/lib/engine/session/regenerate.ts
@@ -16,6 +16,7 @@
 } from '@/lib/ai/prompts/programming'
 import { findOptimalDayForSession } from '@/lib/scheduling/auto-assign'
 import { deduplicateBenchmarks } from '@/lib/engine/mesocycle/context'
+import { blankSessionsSince, loadRecentBlankSessions } from '@/lib/engine/_shared/recent-blank-sessions'
 import {
     insertLiftingSets,
     buildCoachNotes,
@@ -210,6 +211,8 @@
             }
         }
     }
+
+    const recentBlankSessions = await loadRecentBlankSessions(user.id, blankSessionsSince(microcycle.start_date))
 
     // Target session info (for replace mode)
     const targetSession = workoutId
@@ -320,6 +323,7 @@
         mesocycleGoal: mesocycleData.goal,
         isBenchmarkDiscovery,
         previousWeekSessions,
+        recentBlankSessions,
         mode: workoutId ? 'regenerate' : 'add',
         requestedCategory,
         existingPool,
PATCH
````

Patch `src/lib/ai/prompts/programming.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/ai/prompts/programming.ts
+++ b/src/lib/ai/prompts/programming.ts
@@ -15,7 +15,7 @@
  * - Benchmark discovery status (what to test in weeks 1-2)
  */
 
-import { formatInjuries, formatRecentTraining } from './athlete-history'
+import { formatInjuries, formatRecentBlankSessions, formatRecentTraining, type RecentBlankSession } from './athlete-history'
 import {
     HYBRID_MEDIATOR_IDENTITY,
     TRAINING_PHILOSOPHY,
@@ -105,6 +105,8 @@
     mesocycleGoal: string
     isBenchmarkDiscovery: boolean
     previousWeekSessions?: PreviousWeekSession[]
+    /** Off-programme work the athlete finished recently (dated, completed, no targets) */
+    recentBlankSessions?: RecentBlankSession[]
     /** Recent METCON sessions across blocks (most recent first) — drives format rotation */
     recentConditioning?: RecentConditioningSession[]
     coachAdjustments?: CoachAdjustments
@@ -416,7 +418,7 @@
 This Week: Volume at ${ctx.mesocyclePlan.weekVolumePercent ?? '?'}% of MRV, emphasis on "${ctx.mesocyclePlan.weekEmphasis ?? 'general'}"
 Deload Strategy: ${ctx.mesocyclePlan.deloadTiming}
 Key Progressions: ${ctx.mesocyclePlan.keyProgressions.join('; ')}
-` : ''}Generate a complete session pool for this week. Return ONLY the JSON matching the schema.`
+` : ''}${formatRecentBlankSessions(ctx.recentBlankSessions ?? [], now) ?? ''}Generate a complete session pool for this week. Return ONLY the JSON matching the schema.`
 }
 
 // ─── Single Session Context & Prompts ─────────────────────────────────────
@@ -534,6 +536,7 @@
 ${existingPoolStr}
 
 ${prevWeekStr ? `── PREVIOUS WEEK'S SESSIONS ──\n${prevWeekStr}\n\nCONTINUITY: Progress from previous week where applicable.` : ''}
+${formatRecentBlankSessions(ctx.recentBlankSessions ?? [], new Date()) ?? ''}
 
 Generate exactly ONE session for the requested category. Return ONLY the JSON matching the schema.`
 }
PATCH
````

Patch `src/lib/ai/prompts/recovery-coach.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/ai/prompts/recovery-coach.ts
+++ b/src/lib/ai/prompts/recovery-coach.ts
@@ -14,6 +14,7 @@
     JSON_RESPONSE_RULES,
 } from './system'
 import { RECOVERY_ASSESSMENT_SCHEMA_TEXT } from '../schemas/week-brief'
+import { formatRecentBlankSessions } from './athlete-history'
 import type { AthleteContextPacket, PreviousWeekSummary, WeeklyLoadSummary } from '@/lib/types/coach-context'
 
 // ─── Recovery Coach Identity ────────────────────────────────────────────────
@@ -209,5 +210,6 @@
 ── SESSION DETAILS ──
 ${sessionsStr}
 
+${formatRecentBlankSessions(ctx.recentBlankSessions ?? [], new Date()) ?? ''}
 Analyze this training week and produce your GREEN / YELLOW / RED assessment. Be evidence-based — cite specific signals that drive your assessment. Return ONLY the JSON matching the schema.`
 }
PATCH
````

- [ ] **Step 5: Run the tests**

Run: `npx vitest run src/lib/engine src/lib/ai`
Expected: PASS

- [ ] **Step 6: Commit**

````bash
git add src/lib/engine/_shared/recent-blank-sessions.ts \
  src/lib/engine/_shared/__tests__/recent-blank-sessions.test.ts \
  src/lib/ai/prompts/athlete-history.ts \
  src/lib/ai/prompts/programming.ts \
  src/lib/ai/prompts/recovery-coach.ts \
  src/lib/ai/prompts/__tests__/blank-session-context.test.ts \
  src/lib/types/coach-context.ts \
  src/lib/engine/mesocycle/context.ts \
  src/lib/engine/mesocycle/__tests__/build-athlete-context-extended.test.ts \
  src/lib/engine/microcycle/generate-pool.ts \
  src/lib/engine/session/regenerate.ts
git commit -m "feat(coach): show completed off-programme work to the coaches" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 12: Query fixes and analytics

**Files:**
- Create: `src/lib/analytics/blank-workouts.ts`
- Modify: `src/lib/actions/data.actions.ts`
- Modify: `src/lib/analytics/overrun-signal.ts:59`
- Test: `src/lib/analytics/__tests__/blank-workouts.test.ts`, `src/lib/actions/__tests__/data-blank-sessions.test.ts`, `src/lib/analytics/__tests__/overrun-signal.test.ts`, `src/lib/analytics/shared/__tests__/endurance-series.test.ts`

**Interfaces:**
- Consumes: `workouts.source`; `createFakeSupabase`.
- Produces: `blockWindow(microcycles): { start, end } | null`; `assignBlankToMicrocycles(workouts, microcycles): Array<{ id, microcycle_id }>`.
- Behaviour: `getStrengthAnalytics` and `getEnduranceAnalytics` include blank sessions by date; `getTrainingOverview` lists them with no block; compliance stays programmed-only.

- [ ] **Step 1: Write the failing tests**

Each spec item against the code:

- **`data.actions.ts:85`:** left in place, with a comment. It feeds compliance, and a blank session was never scheduled. Blank sessions reach the overview through the unfiltered recent-sessions query at `:90`, which is pinned by a test. The real gap is the no-block early return, fixed here.
- **`generate-pool.ts:126`:** left alone. The `.neq` does exclude NULL, but that query is `modality = 'METCON'` and blank sessions are only `LIFTING` or `CARDIO`, so no row is affected.
- **`endurance-series.ts:76`:** not changed, because the claim cannot hold. The series plots delta against a prescription, a blank session has none, and the file's own contract forbids an on-target dot for a session with no delta. Blank cardio appears through `getEnduranceAnalytics` instead, on the same page. The new test pins the exclusion.
- **`overrun-signal.ts`, not in the spec:** it reads the last 3 completed workouts of any kind and stands down if any lacks an inventory link, so one blank session would mute the overrun banner. Fixed here.

Create `src/lib/analytics/__tests__/blank-workouts.test.ts`:

````ts
import { describe, expect, it } from 'vitest'
import { assignBlankToMicrocycles, blockWindow } from '../blank-workouts'

const weeks = [
    { id: 'w2', start_date: '2026-10-08', end_date: '2026-10-14' },
    { id: 'w1', start_date: '2026-10-01', end_date: '2026-10-07' },
]

describe('blockWindow', () => {
    it('spans first start to last end, whatever the order', () => {
        expect(blockWindow(weeks)).toEqual({ start: '2026-10-01', end: '2026-10-14' })
    })

    it('is null for a block with no weeks', () => {
        expect(blockWindow([])).toBeNull()
    })
})

describe('assignBlankToMicrocycles', () => {
    it('places a session in the week holding its date, boundaries included', () => {
        expect(assignBlankToMicrocycles([
            { id: 'a', scheduled_date: '2026-10-07' },
            { id: 'b', scheduled_date: '2026-10-08' },
        ], weeks)).toEqual([
            { id: 'a', microcycle_id: 'w1' },
            { id: 'b', microcycle_id: 'w2' },
        ])
    })

    it('drops a session in a gap between weeks', () => {
        expect(assignBlankToMicrocycles([{ id: 'a', scheduled_date: '2026-12-25' }], weeks)).toEqual([])
    })
})
````

Create `src/lib/actions/__tests__/data-blank-sessions.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

const { current } = vi.hoisted(() => ({ current: { fake: null as unknown as FakeSupabase } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))

import { getEnduranceAnalytics, getStrengthAnalytics, getTrainingOverview } from '../data.actions'

const today = new Date().toISOString().slice(0, 10)
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10)

const block = {
    mesocycles: [{ id: 'm1', user_id: 'u1', name: 'Block', goal: 'STRENGTH', week_count: 2, is_active: true, start_date: plus(-7), end_date: plus(6) }],
    microcycles: [
        { id: 'w1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, is_deload: false, start_date: plus(-7), end_date: plus(-1) },
        { id: 'w2', user_id: 'u1', mesocycle_id: 'm1', week_number: 2, is_deload: false, start_date: today, end_date: plus(6) },
    ],
}
const programmed = {
    id: 'p1', user_id: 'u1', microcycle_id: 'w1', source: 'programmed', modality: 'LIFTING', name: 'Programmed',
    scheduled_date: plus(-5), is_completed: false, completed_at: null,
}
const blankLift = {
    id: 'b1', user_id: 'u1', microcycle_id: null, source: 'blank', modality: 'LIFTING', name: 'Blank session',
    scheduled_date: today, is_completed: true, completed_at: `${today}T18:00:00.000Z`, actual_duration_minutes: 45,
}
const blankRun = {
    ...blankLift, id: 'b2', modality: 'CARDIO', name: 'Run', scheduled_date: plus(-2),
    completed_at: `${plus(-2)}T08:00:00.000Z`,
}
const blankSet = {
    id: 's1', workout_id: 'b1', user_id: 'u1', exercise_name: 'Sled Drag', muscle_group: null,
    actual_reps: 10, actual_weight_kg: 50, target_reps: null, target_rir: null, is_pr: true, logged_at: `${today}T18:00:00.000Z`,
}
const blankLog = {
    id: 'c1', workout_id: 'b2', user_id: 'u1', cardio_type: 'UNCLASSIFIED', duration_minutes: 30, distance_km: 5,
    avg_pace_sec_per_km: 360, avg_heart_rate_bpm: 150, logged_at: `${plus(-2)}T08:00:00.000Z`,
}

function seed(extra: Record<string, unknown[]> = {}) {
    current.fake = createFakeSupabase({
        tables: {
            ...block,
            workouts: [programmed, blankLift, blankRun],
            exercise_sets: [blankSet],
            cardio_logs: [blankLog],
            rucking_logs: [],
            ...extra,
        } as never,
    })
}

beforeEach(() => seed())

describe('getStrengthAnalytics with blank sessions', () => {
    it('includes blank sets in tonnage for the week their date falls in', async () => {
        const res = await getStrengthAnalytics()
        if (!res.success) throw new Error(res.error)
        expect(res.data.weeklyTonnage.find(w => w.weekNumber === 2)?.tonnageKg).toBe(500)
        expect(res.data.totalSetsLogged).toBe(1)
        expect(res.data.recentPRs[0]).toMatchObject({ exerciseName: 'Sled Drag', weightKg: 50 })
    })

    it('does not read null targets as a RIR miss', async () => {
        const res = await getStrengthAnalytics()
        expect(res.success && res.data.avgRirDeviation).toBeNull()
    })

    it('leaves out a blank session dated outside the block', async () => {
        seed({ workouts: [{ ...blankLift, scheduled_date: plus(-60) }] })
        const res = await getStrengthAnalytics()
        expect(res.success && res.data.totalSetsLogged).toBe(0)
    })
})

describe('getEnduranceAnalytics with blank sessions', () => {
    it('counts blank cardio in totals, weekly volume and recent sessions', async () => {
        const res = await getEnduranceAnalytics()
        if (!res.success) throw new Error(res.error)
        expect(res.data.totalCardioSessions).toBe(1)
        expect(res.data.totalCardioMinutes).toBe(30)
        expect(res.data.weeklyVolume.find(w => w.weekNumber === 1)?.cardioMinutes).toBe(30)
        expect(res.data.recentCardio[0].cardioType).toBe('UNCLASSIFIED')
    })
})

describe('getTrainingOverview with blank sessions', () => {
    it('shows them in recent activity without changing compliance', async () => {
        const res = await getTrainingOverview()
        if (!res.success) throw new Error(res.error)
        expect(res.data.recentSessions.map(s => s.id)).toEqual(['b1', 'b2'])
        expect(res.data.totalScheduled).toBe(1)
        expect(res.data.totalCompleted).toBe(0)
        expect(res.data.complianceRate).toBe(0)
    })

    it('still lists recent sessions when no block is active', async () => {
        seed({ mesocycles: [], microcycles: [] })
        const res = await getTrainingOverview()
        if (!res.success) throw new Error(res.error)
        expect(res.data.mesocycleName).toBeNull()
        expect(res.data.recentSessions.map(s => s.id)).toEqual(['b1', 'b2'])
    })

    it('surfaces a failed read when no block is active', async () => {
        seed({ mesocycles: [], microcycles: [] })
        current.fake.failNext('workouts', 'select', { message: 'nope' })
        expect(await getTrainingOverview()).toEqual({ success: false, error: 'nope' })
    })
})
````

Patch `src/lib/analytics/__tests__/overrun-signal.test.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/analytics/__tests__/overrun-signal.test.ts
+++ b/src/lib/analytics/__tests__/overrun-signal.test.ts
@@ -32,10 +32,12 @@
   return { createClient: vi.fn(async () => client) }
 })
 
+const filters: Array<[string, unknown]> = []
+
 function makeQuery(getRows: () => any[]) {
   const chain: any = {
     select: vi.fn(() => chain),
-    eq: vi.fn(() => chain),
+    eq: vi.fn((col: string, value: unknown) => { filters.push([col, value]); return chain }),
     in: vi.fn(() => chain),
     gte: vi.fn(() => chain),
     lte: vi.fn(() => chain),
@@ -83,6 +85,17 @@
   beforeEach(() => {
     resetFixtures()
     vi.clearAllMocks()
+  })
+
+  it('reads programmed sessions only, so a blank session cannot mute the signal', async () => {
+    seedActive()
+    seedSession('w1', 60, 55)
+    seedSession('w2', 60, 50)
+    seedSession('w3', 60, 58)
+    filters.length = 0
+
+    await evaluateOverrunSignal(USER)
+    expect(filters).toContainEqual(['source', 'programmed'])
   })
 
   it('1: 3 sessions all under-budget → shouldFire false', async () => {
PATCH
````

Patch `src/lib/analytics/shared/__tests__/endurance-series.test.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/analytics/shared/__tests__/endurance-series.test.ts
+++ b/src/lib/analytics/shared/__tests__/endurance-series.test.ts
@@ -95,6 +95,15 @@
     vi.clearAllMocks()
   })
 
+  it('adds no point for blank cardio: with no prescription there is no delta to plot', async () => {
+    fixtures.workouts.push({ id: 'blank', completed_at: '2026-07-04T10:00:00Z', endurance_prescription: null })
+    fixtures.cardioLogs.push({
+      workout_id: 'blank', distance_km: 5, duration_minutes: 30, avg_pace_sec_per_km: 360,
+      avg_heart_rate_bpm: 150, perceived_effort_rpe: null,
+    })
+    expect(await getRecentEnduranceDeltaSeries(USER)).toEqual([])
+  })
+
   it('1: empty array when there are no completed cardio workouts', async () => {
     const points = await getRecentEnduranceDeltaSeries(USER)
     expect(points).toEqual([])
PATCH
````

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/lib/analytics src/lib/actions/__tests__/data-blank-sessions.test.ts`
Expected: FAIL: unresolved `../blank-workouts`; `reads programmed sessions only` fails; the `endurance-series` exclusion test passes straight away, as it pins existing behaviour

- [ ] **Step 3: Implement**

Create `src/lib/analytics/blank-workouts.ts`:

````ts
/**
 * Blank sessions have no microcycle_id, so /data places them in a week by date.
 * Pure, so the date logic is testable without a query.
 */

interface MicrocycleDates {
    id: string
    start_date: string
    end_date: string
}

export function blockWindow(microcycles: MicrocycleDates[]): { start: string; end: string } | null {
    if (microcycles.length === 0) return null
    return {
        start: microcycles.map(m => m.start_date).sort()[0],
        end: microcycles.map(m => m.end_date).sort().at(-1) as string,
    }
}

/** Gives each blank workout the microcycle its date falls in; drops any that fall in none. */
export function assignBlankToMicrocycles(
    workouts: Array<{ id: string; scheduled_date: string }>,
    microcycles: MicrocycleDates[],
): Array<{ id: string; microcycle_id: string }> {
    return workouts.flatMap(w => {
        const week = microcycles.find(m => m.start_date <= w.scheduled_date && m.end_date >= w.scheduled_date)
        return week ? [{ id: w.id, microcycle_id: week.id }] : []
    })
}
````

Patch `src/lib/actions/data.actions.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/actions/data.actions.ts
+++ b/src/lib/actions/data.actions.ts
@@ -5,6 +5,7 @@
 import { latestBloodworkSnapshot } from '@/lib/analytics/health/bloodwork-snapshot'
 import { garminSevenDayTrends } from '@/lib/analytics/health/garmin-trends'
 import { activeSupplementsSnapshot } from '@/lib/analytics/health/supplements-snapshot'
+import { assignBlankToMicrocycles, blockWindow } from '@/lib/analytics/blank-workouts'
 import type {
     TrainingOverviewData,
     WeeklyLoadData,
@@ -32,6 +33,39 @@
     MOBILITY: '#f472b6',    // pink-400
 }
 
+interface RecentWorkoutRow {
+    id: string
+    name: string
+    modality: string
+    scheduled_date: string
+    completed_at: string
+    actual_duration_minutes: number | null
+    exercise_sets: Array<{ id: string }> | null
+}
+
+function toRecentSessions(rows: RecentWorkoutRow[]): RecentSession[] {
+    return rows.map(w => {
+        const setCount = Array.isArray(w.exercise_sets) ? w.exercise_sets.length : 0
+        let keyMetric: string | null = null
+
+        if (w.modality === 'LIFTING' && setCount > 0) {
+            keyMetric = `${setCount} sets logged`
+        } else if (w.actual_duration_minutes) {
+            keyMetric = `${w.actual_duration_minutes} min`
+        }
+
+        return {
+            id: w.id,
+            name: w.name,
+            modality: w.modality,
+            completedAt: w.completed_at,
+            scheduledDate: w.scheduled_date,
+            durationMinutes: w.actual_duration_minutes,
+            keyMetric,
+        }
+    })
+}
+
 export async function getTrainingOverview(): Promise<ActionResult<TrainingOverviewData>> {
     const supabase = await createClient()
 
@@ -49,6 +83,16 @@
         .maybeSingle()
 
     if (!mesocycle) {
+        // Training between blocks still counts: blank sessions stay visible here.
+        const { data: recent, error: recentErr } = await supabase
+            .from('workouts')
+            .select('id, name, modality, scheduled_date, completed_at, actual_duration_minutes, exercise_sets(id)')
+            .eq('user_id', user.id)
+            .eq('is_completed', true)
+            .order('completed_at', { ascending: false })
+            .limit(7)
+        if (recentErr) return { success: false, error: recentErr.message }
+
         return {
             success: true,
             data: {
@@ -63,7 +107,7 @@
                 complianceRate: 0,
                 weeklyData: [],
                 modalityDistribution: [],
-                recentSessions: [],
+                recentSessions: toRecentSessions(recent ?? []),
             },
         }
     }
@@ -77,7 +121,9 @@
             .eq('mesocycle_id', mesocycle.id)
             .order('week_number', { ascending: true }),
 
-        // All workouts for this mesocycle (via microcycle join)
+        // All workouts for this mesocycle (via microcycle join). The not-null is
+        // deliberate: these rows drive compliance, and a blank session was never
+        // scheduled. Blank sessions reach this page through `recentResult` below.
         supabase
             .from('workouts')
             .select('id, microcycle_id, modality, name, scheduled_date, is_completed, completed_at, actual_duration_minutes')
@@ -146,27 +192,7 @@
         }))
         .sort((a, b) => b.count - a.count)
 
-    // Recent sessions
-    const recentSessions: RecentSession[] = (recentResult.data ?? []).map(w => {
-        const setCount = Array.isArray(w.exercise_sets) ? w.exercise_sets.length : 0
-        let keyMetric: string | null = null
-
-        if (w.modality === 'LIFTING' && setCount > 0) {
-            keyMetric = `${setCount} sets logged`
-        } else if (w.actual_duration_minutes) {
-            keyMetric = `${w.actual_duration_minutes} min`
-        }
-
-        return {
-            id: w.id,
-            name: w.name,
-            modality: w.modality,
-            completedAt: w.completed_at,
-            scheduledDate: w.scheduled_date,
-            durationMinutes: w.actual_duration_minutes,
-            keyMetric,
-        }
-    })
+    const recentSessions = toRecentSessions(recentResult.data ?? [])
 
     return {
         success: true,
@@ -187,6 +213,33 @@
     }
 }
 
+/**
+ * Finished blank sessions inside the block's dates, given the microcycle their
+ * date falls in. They have no microcycle_id, so the block-scoped reads miss them.
+ */
+async function loadBlankInBlock(
+    supabase: Awaited<ReturnType<typeof createClient>>,
+    userId: string,
+    modality: 'LIFTING' | 'CARDIO',
+    microcycles: Array<{ id: string; start_date: string; end_date: string }>,
+): Promise<ActionResult<Array<{ id: string; microcycle_id: string }>>> {
+    const window = blockWindow(microcycles)
+    if (!window) return { success: true, data: [] }
+
+    const { data, error } = await supabase
+        .from('workouts')
+        .select('id, scheduled_date')
+        .eq('user_id', userId)
+        .eq('source', 'blank')
+        .eq('modality', modality)
+        .eq('is_completed', true)
+        .gte('scheduled_date', window.start)
+        .lte('scheduled_date', window.end)
+
+    if (error) return { success: false, error: error.message }
+    return { success: true, data: assignBlankToMicrocycles(data ?? [], microcycles) }
+}
+
 // ─── Strength & PRs ──────────────────────────────────────────────────────────
 
 export async function getStrengthAnalytics(): Promise<ActionResult<StrengthAnalyticsData>> {
@@ -244,7 +297,10 @@
         .eq('user_id', user.id)
         .in('microcycle_id', microcycleIds.length > 0 ? microcycleIds : ['__none__'])
 
-    const workoutList = workouts ?? []
+    const blankInBlock = await loadBlankInBlock(supabase, user.id, 'LIFTING', microList)
+    if (!blankInBlock.success) return blankInBlock
+
+    const workoutList = [...(workouts ?? []), ...blankInBlock.data]
     const workoutIds = workoutList.map(w => w.id)
     const workoutToMicro = new Map(workoutList.map(w => [w.id, w.microcycle_id]))
 
@@ -463,7 +519,10 @@
         .eq('user_id', user.id)
         .in('microcycle_id', microcycleIds.length > 0 ? microcycleIds : ['__none__'])
 
-    const workoutList = workouts ?? []
+    const blankInBlock = await loadBlankInBlock(supabase, user.id, 'CARDIO', microList)
+    if (!blankInBlock.success) return blankInBlock
+
+    const workoutList = [...(workouts ?? []), ...blankInBlock.data]
     const workoutIds = workoutList.map(w => w.id)
     const workoutToMicro = new Map(workoutList.map(w => [w.id, w.microcycle_id]))
 
PATCH
````

Patch `src/lib/analytics/overrun-signal.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/analytics/overrun-signal.ts
+++ b/src/lib/analytics/overrun-signal.ts
@@ -59,6 +59,9 @@
     .from('workouts')
     .select('id, session_inventory_id, actual_duration_minutes, completed_at')
     .eq('user_id', userId)
+    // Overrun compares actual to estimated time. A blank session has no estimate,
+    // and one in the window would silently switch this signal off.
+    .eq('source', 'programmed')
     .not('completed_at', 'is', null)
     .not('actual_duration_minutes', 'is', null)
     .order('completed_at', { ascending: false })
PATCH
````

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/lib/analytics src/lib/actions/__tests__/data-blank-sessions.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

````bash
git add src/lib/analytics/blank-workouts.ts \
  src/lib/analytics/__tests__/blank-workouts.test.ts \
  src/lib/analytics/__tests__/overrun-signal.test.ts \
  src/lib/analytics/shared/__tests__/endurance-series.test.ts \
  src/lib/analytics/overrun-signal.ts \
  src/lib/actions/data.actions.ts \
  src/lib/actions/__tests__/data-blank-sessions.test.ts
git commit -m "feat(data): count blank sessions in /data without touching compliance" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

### Task 13: Generation survival

**Files:**
- Modify: `src/lib/engine/session/regenerate.ts:65-69`
- Test: `src/lib/actions/__tests__/blank-survives-generation.test.ts`

**Interfaces:**
- Consumes: `createFakeSupabase`; `generateSessionPool`, `generateWeekInventory`, `regenerateBlockPlan`, `deallocateAllSessions`, `deallocateWeek`, `regenerateSingleSession`.
- Produces: `regenerateSingleSession(workoutId, ...)` returns `{ success: false, error: 'Blank sessions cannot be regenerated' }` for a workout with a null microcycle, before any delete.

- [ ] **Step 1: Write the test**

Each case also proves the path really ran, by asserting the `stale` programmed row was removed or reset. `cleanOrphanWorkouts` is private, so it is reached through `generateWeekInventory({ force: true })`. `generateSessionPool` runs for real with only the model mocked.

Create `src/lib/actions/__tests__/blank-survives-generation.test.ts`:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSupabase, type FakeSupabase } from '@/lib/__tests__/helpers/fake-supabase'

/**
 * Every path that deletes or resets workouts by microcycle, run against rows with a
 * NULL microcycle_id. The fake applies filters as Postgres does, so these prove the
 * real queries miss blank rows.
 */

const { current, generateStructuredResponse } = vi.hoisted(() => ({
    current: { fake: null as unknown as FakeSupabase },
    generateStructuredResponse: vi.fn(),
}))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current.fake.client) }))
vi.mock('@/lib/ai/client', () => ({ generateStructuredResponse }))
vi.mock('@/lib/athlete/get-athlete-state', () => ({ getAthleteState: vi.fn(async () => undefined) }))
vi.mock('@/lib/engine/mesocycle/strategy-generation', () => ({
    runHeadCoachStrategy: vi.fn(async () => ({ success: true, data: {} })),
}))
vi.mock('@/lib/engine/_shared/methodology-context', () => ({
    buildMethodologyContext: vi.fn(async () => undefined),
}))

import { generateSessionPool } from '@/lib/engine/microcycle/generate-pool'
import { deallocateAllSessions } from '@/lib/engine/scheduling/deallocate'
import { regenerateBlockPlan } from '@/lib/engine/mesocycle/regenerate'
import { regenerateSingleSession } from '@/lib/engine/session/regenerate'
import { generateWeekInventory } from '../inventory-generation.actions'
import { deallocateWeek } from '../inventory.actions'

const today = new Date().toISOString().slice(0, 10)
const plus = (d: number) => new Date(Date.parse(today) + d * 86_400_000).toISOString().slice(0, 10)

const meso = {
    id: 'm1', user_id: 'u1', name: 'Block', goal: 'STRENGTH', week_count: 4, is_active: true, ai_context_json: {},
}
const week1 = {
    id: 'mc1', user_id: 'u1', mesocycle_id: 'm1', week_number: 1, start_date: today, end_date: plus(6),
    is_deload: false, target_rir: 2, mesocycles: meso,
}
const openBlank = {
    id: 'open-blank', user_id: 'u1', source: 'blank', microcycle_id: null, session_inventory_id: null,
    modality: 'LIFTING', name: 'Blank session', scheduled_date: today, is_completed: false, is_allocated: true,
}
const doneBlank = { ...openBlank, id: 'done-blank', is_completed: true }
const stale = {
    id: 'stale', user_id: 'u1', source: 'programmed', microcycle_id: 'mc1', session_inventory_id: null,
    modality: 'LIFTING', name: 'Stale', scheduled_date: today, is_completed: false, is_allocated: false,
}
const blankSet = { id: 'bs', workout_id: 'open-blank', user_id: 'u1', exercise_name: 'Squat', actual_reps: 5 }

function seed() {
    current.fake = createFakeSupabase({
        tables: {
            mesocycles: [meso],
            microcycles: [week1],
            profiles: [{ id: 'u1', goal_archetype: 'hybrid_fitness', benchmark_discovery_status: 'done' }],
            workouts: [openBlank, doneBlank, stale],
            exercise_sets: [blankSet],
            cardio_logs: [],
            session_inventory: [],
            athlete_injuries: [],
            athlete_benchmarks: [],
            recent_training_activity: [],
            external_load_logs: [],
        } as never,
    })
}

function expectBlankIntact() {
    const ids = current.fake.rows('workouts').map(w => w.id)
    expect(ids).toEqual(expect.arrayContaining(['open-blank', 'done-blank']))
    const open = current.fake.rows('workouts').find(w => w.id === 'open-blank')
    expect(open).toMatchObject({ scheduled_date: today, is_allocated: true, is_completed: false })
    expect(current.fake.rows('exercise_sets').map(s => s.id)).toContain('bs')
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    generateStructuredResponse.mockResolvedValue({ success: true, data: { sessions: [] } })
    seed()
})

describe('blank workouts survive generation', () => {
    it('generateSessionPool deletes the week but not blank rows', async () => {
        await generateSessionPool('mc1')
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('stale')
        expectBlankIntact()
    })

    it('generateWeekInventory (cleanOrphanWorkouts) removes stale rows, not blank ones', async () => {
        await generateWeekInventory('mc1', { force: true })
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('stale')
        expectBlankIntact()
    })

    it('regenerateBlockPlan removes week-1 orphans, not blank rows', async () => {
        await regenerateBlockPlan('m1')
        expect(current.fake.rows('workouts').map(w => w.id)).not.toContain('stale')
        expectBlankIntact()
    })

    it('deallocateAllSessions resets the week, not blank rows', async () => {
        await deallocateAllSessions('mc1')
        expect(current.fake.rows('workouts').find(w => w.id === 'stale')?.is_allocated).toBe(false)
        expectBlankIntact()
    })

    it('deallocateWeek leaves blank rows alone', async () => {
        await deallocateWeek('m1', 1)
        expectBlankIntact()
    })

    it('regenerateSingleSession refuses an open blank session before deleting anything', async () => {
        const writes = current.fake.writes.length
        expect(await regenerateSingleSession('open-blank', 'LIFTING')).toEqual({
            success: false, error: 'Blank sessions cannot be regenerated',
        })
        expect(current.fake.writes.length).toBe(writes)
        expect(generateStructuredResponse).not.toHaveBeenCalled()
        expectBlankIntact()
    })

    it('regenerateSingleSession in add mode leaves blank rows alone', async () => {
        await regenerateSingleSession(null, 'LIFTING')
        expectBlankIntact()
    })
})
````

- [ ] **Step 2: Run it to verify the one real gap**

Run: `npx vitest run src/lib/actions/__tests__/blank-survives-generation.test.ts`
Expected: 6 pass, proving the existing queries already miss NULL; `regenerateSingleSession refuses an open blank session` FAILS. Replace mode is keyed by workout id, not microcycle, so it would delete the blank session

- [ ] **Step 3: Add the guard**

Patch `src/lib/engine/session/regenerate.ts`:

````bash
git apply <<'PATCH'
--- a/src/lib/engine/session/regenerate.ts
+++ b/src/lib/engine/session/regenerate.ts
@@ -65,6 +65,11 @@
         }
         if (existingWorkout.is_completed) {
             return { success: false, error: 'Cannot regenerate a completed workout' }
+        }
+        // A blank session has no microcycle and was never generated. Without this,
+        // replace mode would delete it and fail to put anything back.
+        if (existingWorkout.microcycle_id == null) {
+            return { success: false, error: 'Blank sessions cannot be regenerated' }
         }
 
         microcycleId = existingWorkout.microcycle_id
PATCH
````

- [ ] **Step 4: Run the test**

Run: `npx vitest run src/lib/actions/__tests__/blank-survives-generation.test.ts`
Expected: PASS, 7 tests

- [ ] **Step 5: Commit**

````bash
git add src/lib/engine/session/regenerate.ts \
  src/lib/actions/__tests__/blank-survives-generation.test.ts
git commit -m "fix(session): refuse to regenerate a blank session; prove survival of generation paths" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_014UUcx23FeTaqUPT3p1Nks1"
````


---

## Final Gate

- [ ] **Step 1: Run the whole gate**

```bash
npm test
npm run lint 2>&1 | tail -3
npx tsc --noEmit 2>&1 | grep -c 'error TS'
NEXT_PUBLIC_SUPABASE_URL=https://x.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x SUPABASE_SERVICE_ROLE_KEY=x ANTHROPIC_API_KEY=x npm run build
```

Expected: 691 passed + 1 todo; lint no worse than 300 errors and 67 warnings; 24; build succeeds.

- [ ] **Step 2: Confirm the constraints held**

```bash
git diff main --stat -- src/components/workout/WorkoutLogger.tsx
grep -nE "^import .*(workout\.actions|block-pointer|recalibrate-from-top-set)" src/lib/actions/blank-session.actions.ts
grep -n "fitsdk" package.json
git log main..HEAD --format=%B | grep -c "Claude-Session"
```

Expected: empty; empty; empty; a count equal to the number of commits on the branch.

- [ ] **Step 3: Simplify**

Run `/simplify` over the changed files (Steven's rule before finishing a branch), rerun Step 1, and commit any result.

- [ ] **Step 4: Stop for Steven**

Do not merge or push. Live behaviour cannot be verified on this branch, because the UI needs the migrated schema. After Steven applies 028 (migration first, then merge), the remaining checks are hands-on: a phone session one-handed end to end, and one of his own Garmin exports, since the spec's assumption that his files carry laps and HR is unverified.

## Self-Review

**Spec coverage:** Decisions 1 to 8: Tasks 4, 10, 11, 12 (1); 6 (2); 5 (3); 2, 7 (4); 4 and 7 use separate paths (5); 3, 4, 8, 9 (6); 1 (7); 10 (8). Data model: Task 1. Every component row: Tasks 2 to 10. Errors section: Tasks 2, 6, 7, 8, 9. Required proofs: no max write and block untouched (Task 4), survival (13), real `.fit` fixture (2), duplicate (7), null `week_fit` (6), ranking failure leaves session saved (6), null targets (11), `MaxChangePrompt` accept and decline (4, 8).

**Gaps deliberately left:** `/data/strength` and `/data/endurance` stay empty with no active block, because the spec's "same date window" has no meaning without a block. Only the overview lists sessions then. A wrongly uploaded file cannot be removed, because the spec gives discard to open sessions only and uploads are born finished. A run logged through the programmed logger and also uploaded counts twice.

**Placeholder scan:** none. **Type consistency:** the plan was replayed from these exact blocks into a clean tree and type-checked. **Review Focus:** all five name tests in their owning tasks.
