import type { Loading } from './loading'
import type {
  Prescription,
  ProgramDefinition,
  ProgramState,
  SessionDef,
  SessionResult,
  StartInputs,
} from './format'
import { advanceRower, prescribeRower, startRower } from './runner-rower'
import { advanceLifting, prescribeLifting, startLifting } from './runner-lifting'

const hasRowerSlots = (def: ProgramDefinition) =>
  [...def.sessions, ...def.optional].some((s) => s.slots.some((x) => x.kind !== 'ramp'))

const isRower = (session: SessionDef) => session.slots[0].kind !== 'ramp'

/** A session of the program by its key, and whether it is an optional one. */
export function findSession(def: ProgramDefinition, key: string) {
  const core = def.sessions.find((s) => s.key === key)
  const session: SessionDef | undefined = core ?? def.optional.find((s) => s.key === key)
  if (!session) throw new Error(`unknown session "${key}" in ${def.key}`)
  return { session, optional: !core }
}

export function start(def: ProgramDefinition, inputs: StartInputs): ProgramState {
  return hasRowerSlots(def) ? startRower(def, inputs) : startLifting(def, inputs)
}

export function nextSessionKey(def: ProgramDefinition, state: ProgramState): string {
  return def.sessions[state.cursor % def.sessions.length].key
}

export function prescribe(
  def: ProgramDefinition,
  state: ProgramState,
  opts: { sessionKey?: string; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  const { session, optional } = findSession(def, opts.sessionKey ?? nextSessionKey(def, state))
  const meta = {
    cycle: Math.floor(state.cursor / def.sessions.length) + 1,
    optional,
    variant: opts.variant,
    loading: opts.loading,
  }
  return isRower(session)
    ? prescribeRower(def, state, session, meta)
    : prescribeLifting(def, state, session, meta)
}

export function advance(
  def: ProgramDefinition,
  state: ProgramState,
  rx: Prescription,
  result: SessionResult,
  on: string
): { state: ProgramState; reasons: string[] } {
  const { session } = findSession(def, rx.sessionKey)
  if (isRower(session)) return advanceRower(state, rx, result, on)
  return advanceLifting(def, state, rx, result, on)
}
