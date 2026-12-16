import type { ProgramDefinition } from '../format'
import { madcow5x5 } from './madcow-5x5'
import { petePlan } from './pete-plan'

const ALL_VERSIONS: ProgramDefinition[] = [madcow5x5, petePlan]

/** Newest version of each program. */
export const CATALOGUE: ProgramDefinition[] = Object.values(
  ALL_VERSIONS.reduce<Record<string, ProgramDefinition>>((newest, p) => {
    if (!newest[p.key] || newest[p.key].version < p.version) newest[p.key] = p
    return newest
  }, {})
)

export function getProgram(key: string, version?: number): ProgramDefinition | null {
  if (version === undefined) return CATALOGUE.find((p) => p.key === key) ?? null
  return ALL_VERSIONS.find((p) => p.key === key && p.version === version) ?? null
}
