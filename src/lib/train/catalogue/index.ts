import type { ProgramDefinition } from '../format'

import { concept2TwoK12 } from './concept2-2k'
import { higdonIntermediate5k } from './higdon-intermediate-5k'
import { madcow5x5 } from './madcow-5x5'
import { nhsCouchTo5k } from './nhs-couch-to-5k'
import { petePlan, petePlanV2 } from './pete-plan'

const ALL_VERSIONS: ProgramDefinition[] = [madcow5x5, petePlan, petePlanV2, concept2TwoK12, nhsCouchTo5k, higdonIntermediate5k]

/** Newest version of each program. */
export const CATALOGUE: ProgramDefinition[] = Object.values(
  ALL_VERSIONS.reduce<Record<string, ProgramDefinition>>((newest, p) => {
    if (!newest[p.key] || newest[p.key].version < p.version) newest[p.key] = p
    return newest
  }, {})
)

/** Every name this movement is logged under: its own, and its aliases when it is a program's lift. */
export function liftNames(name: string): string[] {
  const lifts = ALL_VERSIONS.flatMap((p) => Object.values(p.lifts)).filter((lift) => lift.name === name)
  return [...new Set([name, ...lifts.flatMap((lift) => lift.aliases)])]
}

export function getProgram(key: string, version?: number): ProgramDefinition | null {
  if (version === undefined) return CATALOGUE.find((p) => p.key === key) ?? null
  return ALL_VERSIONS.find((p) => p.key === key && p.version === version) ?? null
}
