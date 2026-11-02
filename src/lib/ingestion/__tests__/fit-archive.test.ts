import { readFileSync } from 'node:fs'
import path from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { FitImportError, parseFitFile } from '../fit-import'
import { MAX_INFLATED_FIT_BYTES, unwrapFitArchive } from '../fit-archive'
import { buildFitFixture } from './fit-fixture-builder'

const fit = new Uint8Array(buildFitFixture())

const codeOf = (run: () => unknown) => {
    try {
        run()
    } catch (err) {
        if (err instanceof FitImportError) return err.code
        throw err
    }
    return 'no error'
}

/** Rewrites the central directory's declared uncompressed size, as a crafted zip would. */
function declareSize(zip: Uint8Array, size: number): Uint8Array {
    const out = zip.slice()
    const view = new DataView(out.buffer)
    for (let i = 0; i < out.length - 4; i++) {
        if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, size, true)
    }
    return out
}

describe('unwrapFitArchive', () => {
    it('passes a plain .fit through untouched', () => {
        expect(unwrapFitArchive(fit)).toBe(fit)
    })

    it('leaves non-zip junk for the FIT parser to reject', () => {
        const junk = strToU8('hello')
        expect(unwrapFitArchive(junk)).toBe(junk)
    })

    it('unwraps the single .fit in a zip, compressed or stored', () => {
        expect(unwrapFitArchive(zipSync({ '12345_ACTIVITY.fit': fit }))).toEqual(fit)
        expect(unwrapFitArchive(zipSync({ 'a.fit': [fit, { level: 0 }] }))).toEqual(fit)
    })

    it('matches the extension in any case, in a folder, among other files', () => {
        expect(unwrapFitArchive(zipSync({ 'notes.txt': strToU8('x'), 'export/RUN.FIT': fit }))).toEqual(fit)
    })

    it('ignores the macOS resource fork that Archive Utility adds', () => {
        expect(unwrapFitArchive(zipSync({ 'run.fit': fit, '__MACOSX/._run.fit': strToU8('x') }))).toEqual(fit)
    })

    it('rejects a zip with no .fit in it', () => {
        expect(codeOf(() => unwrapFitArchive(zipSync({ 'notes.txt': strToU8('x') })))).toBe('zip_no_fit')
    })

    it('rejects an empty zip', () => {
        expect(codeOf(() => unwrapFitArchive(zipSync({})))).toBe('zip_no_fit')
    })

    it('rejects a zip with several .fit files rather than guessing', () => {
        expect(codeOf(() => unwrapFitArchive(zipSync({ 'a.fit': fit, 'b.fit': fit })))).toBe('zip_several_fit')
    })

    it('rejects a truncated zip', () => {
        expect(codeOf(() => unwrapFitArchive(zipSync({ 'a.fit': fit }).slice(0, 30)))).toBe('zip_unreadable')
    })

    it('refuses a highly compressed entry over the cap, before inflating it', () => {
        const bomb = zipSync({ 'bomb.fit': new Uint8Array(MAX_INFLATED_FIT_BYTES + 1) })
        expect(bomb.length).toBeLessThan(100_000)
        expect(codeOf(() => unwrapFitArchive(bomb))).toBe('zip_too_large')
    })

    it('refuses a declared size that would allocate gigabytes', () => {
        const start = performance.now()
        expect(codeOf(() => unwrapFitArchive(declareSize(zipSync({ 'a.fit': fit }), 0xfffffff0)))).toBe('zip_too_large')
        expect(performance.now() - start).toBeLessThan(500)
    })

    it('accepts an entry exactly at the cap', () => {
        const atCap = zipSync({ 'a.fit': new Uint8Array(MAX_INFLATED_FIT_BYTES) })
        expect(unwrapFitArchive(atCap)).toHaveLength(MAX_INFLATED_FIT_BYTES)
    })

    it('cannot be talked past the cap: a size declared too small bounds the output', () => {
        const big = zipSync({ 'a.fit': new Uint8Array(MAX_INFLATED_FIT_BYTES * 2) })
        const liar = declareSize(big, 1024)
        let inflated = 0
        try {
            inflated = unwrapFitArchive(liar).length
        } catch (err) {
            expect(err).toBeInstanceOf(FitImportError)
        }
        expect(inflated).toBeLessThanOrEqual(1024)
    })

    it('stops at an absurd entry count instead of walking it', () => {
        const entries = Object.fromEntries(
            Array.from({ length: 300 }, (_, i) => [`n${i}.txt`, strToU8('x')]),
        )
        expect(codeOf(() => unwrapFitArchive(zipSync(entries)))).toBe('zip_unreadable')
    })
})

describe('a real .fit through a zip', () => {
    const real = readFileSync(path.join(__dirname, 'fixtures/test.fit'))

    it('parses to the same activity, with the same file id, as the bare file', async () => {
        const bare = await parseFitFile(real)
        const zipped = await parseFitFile(Buffer.from(unwrapFitArchive(zipSync({ 'test.fit': new Uint8Array(real) }))))
        expect(zipped).toEqual(bare)
    })

    it('messages name the problem', () => {
        expect(new FitImportError('zip_no_fit').message).toMatch(/no \.fit/i)
        expect(new FitImportError('zip_several_fit').message).toMatch(/one/i)
        expect(new FitImportError('zip_too_large').message).toMatch(/20 MB/)
    })
})
