/**
 * Garmin Connect's "Export Original" wraps the .fit in a .zip. This returns the .fit
 * bytes either way, so everything after it, the dedupe id included, sees the inner
 * file and a zip and its bare .fit count as one upload.
 *
 * A zip is untrusted input: small on the wire, huge inflated. fflate allocates an
 * entry's declared size up front and never writes past it, so checking that size
 * before inflating bounds memory whether or not the declaration is honest.
 */

import { unzipSync } from 'fflate'
import { FitImportError } from './fit-import'

/** Stated in the zip_too_large message. Far above any single activity. */
export const MAX_INFLATED_FIT_BYTES = 20 * 1024 * 1024

/** An export holds one file. The cap stops a crafted count walking billions of entries. */
const MAX_ZIP_ENTRIES = 256

function isZip(bytes: Uint8Array): boolean {
    return bytes[0] === 0x50 && bytes[1] === 0x4b // "PK"
}

/** Excludes the `__MACOSX/._run.fit` shadow copy that macOS Archive Utility adds. */
function isFitEntry(name: string): boolean {
    const base = name.slice(name.lastIndexOf('/') + 1)
    return base.toLowerCase().endsWith('.fit') && !base.startsWith('._') && !name.startsWith('__MACOSX/')
}

function findFitEntry(bytes: Uint8Array): string {
    const fits: string[] = []
    let entries = 0
    // Returning false inflates nothing: this pass only reads the directory.
    unzipSync(bytes, {
        filter(entry) {
            if (++entries > MAX_ZIP_ENTRIES) throw new FitImportError('zip_unreadable')
            if (isFitEntry(entry.name)) {
                if (entry.originalSize > MAX_INFLATED_FIT_BYTES) throw new FitImportError('zip_too_large')
                fits.push(entry.name)
            }
            return false
        },
    })
    if (fits.length === 0) throw new FitImportError('zip_no_fit')
    if (fits.length > 1) throw new FitImportError('zip_several_fit')
    return fits[0]
}

export function unwrapFitArchive(bytes: Uint8Array): Uint8Array {
    if (!isZip(bytes)) return bytes

    try {
        const name = findFitEntry(bytes)
        return unzipSync(bytes, { filter: entry => entry.name === name })[name]
    } catch (err) {
        if (err instanceof FitImportError) throw err
        throw new FitImportError('zip_unreadable')
    }
}
