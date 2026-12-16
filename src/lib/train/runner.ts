import type { Loading } from './loading'
import type {
  Prescription,
  ProgramDefinition,
  ProgramState,
  SessionDef,
  SessionResult,
  StartInputs,
} from './format'
import { advanceLifting, prescribeLifting, startLifting } from './runner-lifting'

export type { Prescription, SessionResult, StartInputs } from './format'

const hasRowerSlots = (def: ProgramDefinition) =>
  [...def.sessions, ...def.optional].some((s) => s.slots.some((x) => x.kind !== 'ramp'))

function assertLifting(def: ProgramDefinition) {
  if (hasRowerSlots(def)) throw new Error('not implemented: rower programs')
}

export function start(def: ProgramDefinition, inputs: StartInputs): ProgramState {
  assertLifting(def)
  return startLifting(def, inputs)
}

export function nextSessionKey(def: ProgramDefinition, state: ProgramState): string {
  return def.sessions[state.cursor % def.sessions.length].key
}

export function prescribe(
  def: ProgramDefinition,
  state: ProgramState,
  opts: { sessionKey?: string; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  assertLifting(def)
  const key = opts.sessionKey ?? nextSessionKey(def, state)
  const core = def.sessions.find((s) => s.key === key)
  const session: SessionDef | undefined = core ?? def.optional.find((s) => s.key === key)
  if (!session) throw new Error(`unknown session "${key}" in ${def.key}`)
  return prescribeLifting(def, state, session, {
    cycle: Math.floor(state.cursor / def.sessions.length) + 1,
    optional: !core,
    variant: opts.variant,
    loading: opts.loading,
  })
}

export function advance(
  def: ProgramDefinition,
  state: ProgramState,
  rx: Prescription,
  result: SessionResult,
  on: string
): { state: ProgramState; reasons: string[] } {
  assertLifting(def)
  return advanceLifting(def, state, rx, result, on)
}
