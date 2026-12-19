import type {
  Piece,
  PrescribedItem,
  Prescription,
  ProgramDefinition,
  ProgramState,
  SessionDef,
  SessionResult,
  StartInputs,
} from './format'
import type { Loading } from './loading'
import { metres, round1 } from './numbers'
import { formatPace, paceReason } from './runner-rower'

type Slot = SessionDef['slots'][number]
type Memory = NonNullable<ProgramState['shapes']>[string]

/** The pace memory a workout shares: one key for every single piece, else size and rest of the first piece. */
export function shapeKey(pieces: Piece[]): string {
  if (pieces.length === 1) return 'single'
  const p = pieces[0]
  return `${p.meters ? 'm' + p.meters : 't' + p.seconds}/r${p.restSec}`
}

const paceOf = (t: { meters: number; seconds: number }) => round1((t.seconds / t.meters) * 500)

// Same signature as the other starters; a timed program reads no rows or bests.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function startCardio(_def: ProgramDefinition, _inputs: StartInputs): ProgramState {
  return { cursor: 0, lifts: {}, paces: {}, rowed: [], lastSessionOn: null, shapes: {} }
}

const sportOf = (def: ProgramDefinition): 'row' | 'run' => (def.domain === 'rower' ? 'row' : 'run')

function piecesItem(
  def: ProgramDefinition,
  state: ProgramState,
  slot: Extract<Slot, { kind: 'pieces' }>
): PrescribedItem {
  const sport = sportOf(def)
  const base = { kind: 'pieces' as const, sport, pieces: slot.pieces.map((p) => ({ ...p })), note: slot.note }
  // Running shows no pace target.
  if (sport === 'run') return { ...base, targetPace: null, why: slot.note }

  const reps = slot.pieces.length
  const m: Memory | undefined = state.shapes?.[shapeKey(slot.pieces)]
  if (m) {
    const shown = formatPace(m.pace)
    const why =
      reps === 1
        ? `Aim at your average from your last steady row, ${shown}.`
        : reps === m.reps
          ? `Same workout as last time: aim to beat your average, ${shown}.`
          : reps > m.reps
            ? `More pieces than last time: hold your average, ${shown}.`
            : `Aim at your average from last time, ${shown}.`
    return { ...base, targetPace: m.pace, why }
  }
  if (reps > 1 && state.lastTest) {
    const pace = paceOf(state.lastTest)
    return {
      ...base,
      targetPace: pace,
      why: `First time at this workout: your ${metres(state.lastTest.meters)} test pace, ${formatPace(pace)}.`,
    }
  }
  return {
    ...base,
    targetPace: null,
    why: 'First time: row at a pace you can hold to the end. Your average sets the target for next time.',
  }
}

function testItem(
  def: ProgramDefinition,
  state: ProgramState,
  slot: Extract<Slot, { kind: 'test' }>
): PrescribedItem {
  const last = state.lastTest
  const pace = last ? paceOf(last) : null
  return {
    kind: 'test',
    sport: sportOf(def),
    meters: slot.meters,
    label: slot.label,
    lastPace: pace,
    note: slot.note,
    why:
      last && pace !== null
        ? `Last time: ${formatPace(last.seconds)}, ${formatPace(pace)} per 500 m.`
        : 'Your time sets the pace for the interval sessions that follow.',
  }
}

export function prescribeCardio(
  def: ProgramDefinition,
  state: ProgramState,
  session: SessionDef,
  meta: { week?: number; cycle: number; optional: boolean; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  const short = meta.variant === 'short'
  const items: PrescribedItem[] = short
    ? [{ kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }]
    : session.slots.map((slot) => {
        if (slot.kind === 'pieces') return piecesItem(def, state, slot)
        if (slot.kind === 'test') return testItem(def, state, slot)
        throw new Error(`a cardio session cannot hold a ${slot.kind} slot`)
      })
  return {
    sessionKey: session.key,
    name: session.name,
    cycle: meta.cycle,
    variant: meta.variant,
    hard: short ? false : session.hard,
    optional: meta.optional,
    ...(meta.week !== undefined ? { week: meta.week } : {}),
    loading: meta.loading,
    items,
  }
}

export function advanceCardio(
  def: ProgramDefinition,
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
  if (result.kind !== 'cardio') throw new Error('a cardio session needs a cardio result')

  const item = rx.items.find((i) => i.kind === 'pieces' || i.kind === 'test')
  if (!item || (item.kind !== 'pieces' && item.kind !== 'test')) {
    throw new Error('a cardio session needs a pieces or test item')
  }
  const target = item.kind === 'pieces' ? item.targetPace : null

  if (!result.finished) {
    return {
      state: next,
      reasons: [
        target !== null
          ? `Not finished, so this session is still next and your target stays at ${formatPace(target)}.`
          : 'Not finished, so this session is still next.',
      ],
    }
  }

  let reason: string
  if (item.kind === 'test') {
    if (result.seconds === null || result.meters === null) throw new Error('a finished test needs a time and a distance')
    next.lastTest = { meters: result.meters, seconds: result.seconds }
    reason = `${metres(result.meters)} ${item.label}: ${formatPace(result.seconds)}, ${formatPace(paceOf(next.lastTest))} per 500 m.`
  } else if (item.sport === 'row') {
    if (result.avgPace === null) throw new Error('a finished row needs an average pace')
    const avg = round1(result.avgPace)
    next.shapes = { ...next.shapes, [shapeKey(item.pieces)]: { pace: avg, reps: item.pieces.length } }
    reason = paceReason(avg, target)
  } else {
    reason = 'Done. That moves you on to the next session.'
  }

  if (rx.optional) return { state: next, reasons: [`${reason} It does not move your program.`] }

  next.cursor += 1
  const reasons = [reason]
  if (def.weeks !== undefined && next.cursor === def.sessions.length) {
    next.finished = true
    reasons.push(`That was the last session of ${def.name}. Program finished.`)
  }
  return { state: next, reasons }
}
