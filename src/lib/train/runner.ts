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
import { advanceCardio, prescribeCardio, startCardio } from './runner-cardio'
import { advanceLifting, prescribeLifting, startLifting } from './runner-lifting'

const hasRowerSlots = (def: ProgramDefinition) =>
  [...def.sessions, ...def.optional].some((s) => s.slots.some((x) => x.kind !== 'ramp'))

const isCardioKind = (kind: string) => kind === 'pieces' || kind === 'test' || kind === 'run-walk'

const isCardio = (session: SessionDef) => session.slots.some((x) => isCardioKind(x.kind))

/** Whether any session is a timed or measured cardio one (pieces, test, run-walk). */
export const usesCardioSlots = (def: ProgramDefinition) => [...def.sessions, ...def.optional].some(isCardio)

/** Whether a first session starts from the rows already on file. */
export const needsRows = (def: ProgramDefinition): boolean => def.startRows ?? def.domain === 'rower'

/** Week of the most recently finished core session; week 1 before any. */
export function currentWeek(def: ProgramDefinition, state: Pick<ProgramState, 'cursor'>): number {
  if (state.cursor <= 0) return 1
  return def.sessions[Math.min(state.cursor, def.sessions.length) - 1].week ?? 1
}

/** Whether the program lets a week be repeated and there is a week worked on to repeat. */
export const canRepeatWeek = (def: ProgramDefinition, state: ProgramState): boolean =>
  !!def.repeatWeek && state.cursor > 0 && !state.finished

/** Back to the first core session of the week just worked on. Changes nothing else. */
export function repeatWeek(def: ProgramDefinition, state: ProgramState): ProgramState {
  if (!def.repeatWeek) throw new Error('this program has no week to repeat')
  if (!canRepeatWeek(def, state)) throw new Error('nothing to repeat')
  const week = currentWeek(def, state)
  return { ...state, cursor: def.sessions.findIndex((s) => (s.week ?? 1) === week) }
}

/** The optional sessions that belong to a week of the program. */
export const optionalForWeek = (def: ProgramDefinition, week: number): SessionDef[] =>
  def.optional.filter((s) => s.week === week)

/** The optional sessions open now: all, or this week's when the program has weeks. None once finished. */
export function optionalNow(def: ProgramDefinition, state: ProgramState): SessionDef[] {
  if (def.weeks === undefined) return def.optional
  if (state.finished) return []
  const week = currentWeek(def, state)
  return optionalForWeek(def, week)
}

const isRower = (session: SessionDef) => session.slots[0].kind !== 'ramp'

/** A session of the program by its key, and whether it is an optional one. */
export function findSession(def: ProgramDefinition, key: string) {
  const core = def.sessions.find((s) => s.key === key)
  const session: SessionDef | undefined = core ?? def.optional.find((s) => s.key === key)
  if (!session) throw new Error(`unknown session "${key}" in ${def.key}`)
  return { session, optional: !core }
}

export function start(def: ProgramDefinition, inputs: StartInputs): ProgramState {
  if (usesCardioSlots(def)) return startCardio(def, inputs)
  return hasRowerSlots(def) ? startRower(def, inputs) : startLifting(def, inputs)
}

export function nextSessionKey(def: ProgramDefinition, state: ProgramState): string {
  if (def.weeks !== undefined) return def.sessions[Math.min(state.cursor, def.sessions.length - 1)].key
  return def.sessions[state.cursor % def.sessions.length].key
}

export function prescribe(
  def: ProgramDefinition,
  state: ProgramState,
  opts: { sessionKey?: string; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  const { session, optional } = findSession(def, opts.sessionKey ?? nextSessionKey(def, state))
  const meta = {
    cycle: def.weeks !== undefined ? 1 : Math.floor(state.cursor / def.sessions.length) + 1,
    optional,
    variant: opts.variant,
    loading: opts.loading,
  }
  if (isCardio(session)) return prescribeCardio(def, state, session, { ...meta, week: session.week })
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
  if (isCardio(session)) return advanceCardio(def, state, rx, result, on)
  if (isRower(session)) return advanceRower(state, rx, result, on)
  return advanceLifting(def, state, rx, result, on)
}
