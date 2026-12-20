/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * In-memory Supabase double that applies filters the way Postgres does, so tests
 * can prove what a query actually matches. NULL is the point: `.neq()`, `.in()`
 * and `.eq()` never match a NULL column, which is what keeps blank workouts out
 * of microcycle-scoped deletes.
 *
 * A dotted filter column (`mesocycles.is_active`) is read from the embedded resource
 * on the row, as PostgREST does for `!inner` joins. A to-many embed matches when any
 * element does; a missing or empty embed matches nothing.
 *
 * Not a test file: Vitest only collects *.test.ts.
 */

type Row = Record<string, any>
type Pred = (row: Row) => boolean
type Op = 'select' | 'insert' | 'update' | 'delete' | 'upsert'
interface FakeError { message: string; code?: string }

/** What an rpc handler may touch: the same tables the client sees, as the signed-in user. */
export interface FakeRpcApi {
    userId: string | null
    rows: (table: string) => Row[]
}
export type FakeRpc = (args: Row, api: FakeRpcApi) => unknown

export interface FakeSupabaseOptions {
    userId?: string | null
    tables?: Record<string, Row[]>
    /** Unique indexes by table: each entry is the columns that must be unique together. */
    unique?: Record<string, string[][]>
    /** Database functions by name. Return the data, or throw an Error to raise: the tables are then put back. */
    rpcs?: Record<string, FakeRpc>
}

export function createFakeSupabase(options: FakeSupabaseOptions = {}) {
    const tables: Record<string, Row[]> = {}
    for (const [name, rows] of Object.entries(options.tables ?? {})) {
        tables[name] = rows.map(r => ({ ...r }))
    }
    const unique = options.unique ?? {}
    const writes: Array<{ table: string; op: Op; payload?: unknown }> = []
    const failures: Array<{ table: string; op: Op; error: FakeError }> = []
    const rpcCalls: Array<{ name: string; args: Row }> = []
    const userId = options.userId === null ? null : options.userId ?? 'u1'
    let nextId = 1

    const rowsOf = (table: string) => (tables[table] ??= [])

    /** Values a filter on `col` compares: the column itself, or the embedded resource's column for `parent.col`. */
    const valuesAt = (row: Row, col: string): any[] => {
        const dot = col.indexOf('.')
        if (dot === -1) return [row[col]]
        const embedded = row[col.slice(0, dot)]
        if (embedded == null) return [undefined]
        return (Array.isArray(embedded) ? embedded : [embedded]).flatMap(e => valuesAt(e, col.slice(dot + 1)))
    }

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
        const orderBy: { col: string; asc: boolean; nullsFirst: boolean }[] = []
        let max: number | null = null
        let head = false
        let wantCount = false

        const where = (col: string, test: (value: any) => boolean) =>
            preds.push(r => valuesAt(r, col).some(test))

        const withChildren = (row: Row) => {
            const out = { ...row }
            for (const child of ['exercise_sets', 'cardio_logs']) {
                if (columns.includes(child) && out.id) {
                    out[child] = rowsOf(child).filter(c => c.workout_id === out.id)
                }
            }
            // One program session per workout, so PostgREST embeds it as one object, or null.
            if (table === 'workouts' && columns.includes('program_sessions')) {
                out.program_sessions = rowsOf('program_sessions').find(p => p.workout_id === out.id) ?? null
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
                        const existing = rowsOf(table).find(r => onConflict!.split(',').every(c => r[c] === row[c]))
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

            // A read that asks for the parent (`workouts(...)`, `workouts!inner(...)`) gets it joined
            // on workout_id before filtering, so a filter on `workouts.source` is judged against
            // the real parent and a select that never asks for it gets nothing. A parent already
            // seeded on the row is kept as is. `!inner` drops a row whose parent is missing.
            // Asking for `program_sessions` inside it joins those to the parent as well.
            const joinsParent = op === 'select' && /\bworkouts\b/.test(columns) && table !== 'workouts'
            const inner = columns.includes('workouts!inner')
            const parentOf = (r: Row) => {
                const parent = rowsOf('workouts').find(w => w.id === r.workout_id)
                if (!parent) return null
                if (!/\bprogram_sessions\b/.test(columns)) return parent
                return { ...parent, program_sessions: rowsOf('program_sessions').filter(p => p.workout_id === parent.id) }
            }
            const candidates = joinsParent
                ? rowsOf(table).map(r => ('workouts' in r ? r : { ...r, workouts: parentOf(r) }))
                : rowsOf(table)
            const matched = candidates.filter(r => preds.every(p => p(r)) && !(inner && r.workouts == null))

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
            if (orderBy.length > 0) {
                result = [...result].sort((a, b) => {
                    for (const { col, asc, nullsFirst } of orderBy) {
                        const aNull = a[col] == null
                        const bNull = b[col] == null
                        if (aNull && bNull) continue
                        if (aNull || bNull) return aNull === nullsFirst ? -1 : 1
                        if (a[col] === b[col]) continue
                        return (a[col] < b[col] ? -1 : 1) * (asc ? 1 : -1)
                    }
                    return 0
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
            eq(col: string, v: unknown) { where(col, x => x != null && x === v); return chain },
            neq(col: string, v: unknown) { where(col, x => x != null && x !== v); return chain },
            in(col: string, vs: unknown[]) { where(col, x => x != null && vs.includes(x)); return chain },
            is(col: string, v: null) { where(col, x => (x ?? null) === v); return chain },
            not(col: string, operator: string, v: unknown) {
                if (operator !== 'is' || v !== null) throw new Error('fake supports not(col, "is", null) only')
                where(col, x => x != null)
                return chain
            },
            gte(col: string, v: any) { where(col, x => x != null && x >= v); return chain },
            lt(col: string, v: any) { where(col, x => x != null && x < v); return chain },
            lte(col: string, v: any) { where(col, x => x != null && x <= v); return chain },
            ilike(col: string, pattern: string) {
                const literal = pattern.replace(/\\([%_\\])/g, '$1').toLowerCase()
                where(col, x => typeof x === 'string' && x.toLowerCase() === literal)
                return chain
            },
            or() { throw new Error('fake does not support .or()') },
            order(col: string, o?: { ascending?: boolean; nullsFirst?: boolean; referencedTable?: string }) {
                if (!o?.referencedTable) {
                    const asc = o?.ascending ?? true
                    // Postgres default: NULLS LAST when ascending, NULLS FIRST when descending.
                    // Each further call breaks the ties left by the ones before it.
                    orderBy.push({ col, asc, nullsFirst: o?.nullsFirst ?? !asc })
                }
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

    /** One transaction, like a Postgres function: a throw undoes every write it made. */
    async function runRpc(name: string, args: Row): Promise<{ data: any; error: FakeError | null }> {
        const handler = options.rpcs?.[name]
        if (!handler) throw new Error(`fake has no rpc "${name}"`)
        rpcCalls.push({ name, args })
        const before = structuredClone(tables)
        try {
            return { data: (await handler(args, { userId, rows: rowsOf })) ?? null, error: null }
        } catch (e) {
            for (const table of Object.keys(tables)) delete tables[table]
            Object.assign(tables, before)
            // A mistake in the test's own handler, not something a database would raise.
            if (e instanceof TypeError || e instanceof ReferenceError || e instanceof SyntaxError) throw e
            const { message, code } = e as FakeError
            return { data: null, error: { message, ...(code ? { code } : {}) } }
        }
    }

    /** Lazy, like a query: nothing runs or is recorded until it is awaited. */
    function rpc(name: string, args: Row = {}): PromiseLike<{ data: any; error: FakeError | null }> {
        return { then: (resolve, reject) => runRpc(name, args).then(resolve, reject) }
    }

    const client = {
        from: (table: string) => query(table),
        rpc,
        auth: {
            getUser: async () => ({
                data: { user: userId === null ? null : { id: userId } },
                error: null,
            }),
        },
    }

    return {
        client,
        tables,
        writes,
        rpcCalls,
        rows: (table: string) => rowsOf(table),
        failNext(table: string, op: Op, error: FakeError = { message: 'boom' }) {
            failures.push({ table, op, error })
        },
        wrote: (table: string, op?: Op) =>
            writes.some(w => w.table === table && (op == null || w.op === op)),
    }
}

export type FakeSupabase = ReturnType<typeof createFakeSupabase>
