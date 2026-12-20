import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

describe('Garmin isolation', () => {
  it('nothing in src/lib/train imports @/lib/garmin', () => {
    const scanned = files(join(process.cwd(), 'src/lib/train'))
    // An empty scan would pass for the wrong reason (wrong cwd, moved folder).
    expect(scanned.length).toBeGreaterThan(0)
    const offenders = scanned.filter((f) => {
      const src = readFileSync(f, 'utf8')
      return /from\s+['"](@\/lib\/garmin|(\.\.?\/)+garmin)[^'"]*['"]/.test(src) || /@\/lib\/garmin/.test(src)
    })
    expect(offenders).toEqual([])
  })
})
