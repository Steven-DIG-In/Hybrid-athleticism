import type {
  PrescribedItem,
  Prescription,
  ProgramDefinition,
  ProgramState,
  RowedPiece,
  SessionDef,
  SessionResult,
  StartInputs,
} from './format'
import type { Loading } from './loading'
import { metres, round1 } from './numbers'

type Slot = SessionDef['slots'][number]
type DistanceSlot = Extract<Slot, { kind: 'distance' }>

const paceOf = (p: RowedPiece) => round1((p.seconds / p.meters) * 500)

/** 117.3 -> "1:57.3". Rounds to 0.1 first so it never prints 60.0 seconds. */
export function formatPace(sec: number): string {
  const tenths = Math.round(sec * 10)
  const minutes = Math.floor(tenths / 600)
  const rest = (tenths % 600) / 10
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`
}

/** The rowed piece a first pace comes from: shortest at least as long, else the longest. */
function pickPiece(rowed: RowedPiece[], totalMeters: number): RowedPiece {
  const sorted = [...rowed].sort((a, b) => a.meters - b.meters)
  return sorted.find((p) => p.meters >= totalMeters) ?? sorted[sorted.length - 1]
}

export function firstPace(rowed: RowedPiece[], totalMeters: number): number {
  return paceOf(pickPiece(rowed, totalMeters))
}

const workMeters = (session: SessionDef) =>
  session.slots.reduce(
    (sum, s) => (s.kind === 'intervals' ? sum + s.reps.reduce((m, r) => m + r.meters, 0) : sum),
    0
  )

export function startRower(def: ProgramDefinition, inputs: StartInputs): ProgramState {
  if (inputs.rowed.length === 0) {
    throw new Error(`${def.key} needs at least one rowed distance and time to set a first pace`)
  }
  return { cursor: 0, lifts: {}, paces: {}, rowed: inputs.rowed, lastSessionOn: null }
}

function intervalsItem(
  state: ProgramState,
  session: SessionDef,
  slot: Extract<Slot, { kind: 'intervals' }>
): PrescribedItem {
  const stored = state.paces[session.key]
  if (stored !== undefined) {
    return {
      kind: 'intervals',
      reps: slot.reps.map((r) => ({ ...r })),
      targetPace: stored,
      // A pace slowed for time off is not one he has rowed.
      why: state.slowed?.includes(session.key)
        ? `Hold ${formatPace(stored)}, then row the last one as fast as you can. The target is slower than last time because you were away.`
        : `Hold your last average, ${formatPace(stored)}, then row the last one as fast as you can.`,
    }
  }
  const total = workMeters(session)
  const piece = pickPiece(state.rowed, total)
  return {
    kind: 'intervals',
    reps: slot.reps.map((r) => ({ ...r })),
    targetPace: paceOf(piece),
    why: `First time: a pace you know you can hold, from your ${metres(piece.meters)}.`,
  }
}

/** Slowest stored pace of the sessions this one must be slower than, plus the margin. */
function noFasterThan(def: ProgramDefinition, state: ProgramState, slot: DistanceSlot): number | null {
  const rule = slot.slowerThanIntervals
  if (!rule) return null
  const known = rule.sessionKeys.flatMap((k) => (state.paces[k] !== undefined ? [state.paces[k]] : []))
  if (known.length > 0) return round1(Math.max(...known) + rule.seconds)
  // No target yet: the first pace for the first named session's total work.
  const ref = [...def.sessions, ...def.optional].find((s) => s.key === rule.sessionKeys[0])
  return round1(firstPace(state.rowed, ref ? workMeters(ref) : slot.minMeters) + rule.seconds)
}

function distanceItem(def: ProgramDefinition, state: ProgramState, slot: DistanceSlot): PrescribedItem {
  const limit = noFasterThan(def, state, slot)
  const rate = slot.strokeRate ? `, at ${slot.strokeRate[0]} to ${slot.strokeRate[1]} strokes a minute` : ''
  return {
    kind: 'distance',
    minMeters: slot.minMeters,
    maxMeters: slot.maxMeters,
    strokeRate: slot.strokeRate ? [slot.strokeRate[0], slot.strokeRate[1]] : null,
    noFasterThan: limit,
    why: limit === null ? slot.note : `Easy pace: no faster than ${formatPace(limit)}${rate}.`,
  }
}

export function prescribeRower(
  def: ProgramDefinition,
  state: ProgramState,
  session: SessionDef,
  meta: { cycle: number; optional: boolean; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  const short = meta.variant === 'short'
  const items: PrescribedItem[] = short
    ? [{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }]
    : session.slots.map((slot) => {
        if (slot.kind === 'intervals') return intervalsItem(state, session, slot)
        if (slot.kind === 'distance') return distanceItem(def, state, slot)
        throw new Error('a rower session cannot hold a lift')
      })
  return {
    sessionKey: session.key,
    name: session.name,
    cycle: meta.cycle,
    variant: meta.variant,
    hard: short ? false : session.hard,
    optional: meta.optional,
    loading: meta.loading,
    items,
  }
}

/** What an average pace means for the next target. `target` is null when there was none. */
export function paceReason(avg: number, target: number | null): string {
  const shown = formatPace(avg)
  if (target === null) return `Average ${shown}. That is your target next time.`
  const was = formatPace(target)
  if (avg < target) return `Average ${shown}, faster than your ${was} target. That is your new target.`
  if (avg === target) return `Average ${shown}, right on target. Same target next time.`
  return `Average ${shown}, slower than your ${was} target. Next time you aim for ${shown}.`
}

export function advanceRower(
  state: ProgramState,
  rx: Prescription,
  result: SessionResult,
  on: string
): { state: ProgramState; reasons: string[] } {
  const next = structuredClone(state)
  next.lastSessionOn = on

  if (rx.variant === 'short') {
    return { state: next, reasons: ['Easy row done. Your planned session is still next.'] }
  }
  if (rx.optional) {
    return { state: next, reasons: ['Done. It does not move your program or your targets.'] }
  }

  if (rx.items.some((i) => i.kind === 'distance') && !rx.items.some((i) => i.kind === 'intervals')) {
    if (result.kind !== 'untimed') throw new Error('a distance session needs an untimed result')
    next.cursor += 1
    return { state: next, reasons: ['Done. That moves you on to the next session.'] }
  }

  const item = rx.items.find((i) => i.kind === 'intervals')
  if (!item || item.kind !== 'intervals') throw new Error('a core rower session needs an interval item')
  if (result.kind !== 'intervals') throw new Error('an interval session needs an interval result')

  const target = item.targetPace
  if (!result.finished) {
    // Stopped early still counts as done: the plan moves on, and a short session's pace is no fair target.
    next.cursor += 1
    return { state: next, reasons: [`Done. You stopped early, so your target stays at ${formatPace(target)}.`] }
  }
  if (result.avgPace === null) throw new Error('a finished interval session needs an average pace')

  const avg = round1(result.avgPace)
  const hadTarget = state.paces[rx.sessionKey] !== undefined
  next.paces[rx.sessionKey] = avg
  if (next.slowed) next.slowed = next.slowed.filter((key) => key !== rx.sessionKey)
  next.cursor += 1

  const reason = paceReason(avg, hadTarget ? target : null)
  return { state: next, reasons: [reason] }
}
