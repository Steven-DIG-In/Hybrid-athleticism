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
import { clock, metres, num, round1 } from './numbers'
import { formatPace, paceReason } from './runner-rower'

type Slot = SessionDef['slots'][number]

/** An item of a session set by pieces, a test or a run-walk. Pete Plan's items are not these. */
export type CardioItem = Extract<PrescribedItem, { kind: 'pieces' | 'test' | 'run-walk' }>
export const isCardioItem = (item: PrescribedItem): item is CardioItem =>
  item.kind === 'pieces' || item.kind === 'test' || item.kind === 'run-walk'
/** The item of a session set by pieces, a test or a run-walk, if it has one. */
export const cardioItem = (rx: Prescription): CardioItem | undefined => rx.items.find(isCardioItem)
type Memory = NonNullable<ProgramState['shapes']>[string]

/** The pace memory a workout shares: one key for every single piece, else size and rest of the first piece. */
export function shapeKey(pieces: Piece[]): string {
  if (pieces.length === 1) return 'single'
  const p = pieces[0]
  const rest = p.recoveryMeters !== undefined ? `rm${p.recoveryMeters}` : `r${p.restSec}`
  return `${p.meters ? 'm' + p.meters : 't' + p.seconds}/${rest}`
}

const paceOf = (t: { meters: number; seconds: number }) => round1((t.seconds / t.meters) * 500)

// Same signature as the other starters; a timed program reads no rows or bests.
export function startCardio(_def: ProgramDefinition, inputs: StartInputs): ProgramState {
  return {
    cursor: 0,
    lifts: {},
    paces: {},
    rowed: [],
    lastSessionOn: null,
    shapes: {},
    ...(inputs.targetFiveK != null ? { targetFiveK: inputs.targetFiveK } : {}),
  }
}

export const RUN_WALK_WHY = 'Run and walk for the times shown. Your watch or a timer keeps the time.'

/** Seconds per km. */
const pacePerKm = (t: { meters: number; seconds: number }) => round1(t.seconds / (t.meters / 1000))

const sportOf = (def: ProgramDefinition): 'row' | 'run' => (def.domain === 'rower' ? 'row' : 'run')

function piecesItem(
  def: ProgramDefinition,
  state: ProgramState,
  slot: Extract<Slot, { kind: 'pieces' }>
): PrescribedItem {
  const sport = sportOf(def)
  // Race pace is information: a fifth of his target 5K per km. It is not a target and nothing follows from it.
  const racePace = slot.showRacePace && state.targetFiveK !== undefined ? round1(state.targetFiveK / 5) : null
  const base = { kind: 'pieces' as const, sport, pieces: slot.pieces.map((p) => ({ ...p })), racePace, note: slot.note }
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

function runWalkItem(slot: Extract<Slot, { kind: 'run-walk' }>): PrescribedItem {
  const blocks = slot.blocks.map((b) => ({ ...b }))
  const totalSec = blocks.reduce((total, b) => total + b.seconds, 0)
  return { kind: 'run-walk', sport: 'run', blocks, totalSec, targetPace: null, why: RUN_WALK_WHY }
}

function testItem(
  def: ProgramDefinition,
  state: ProgramState,
  slot: Extract<Slot, { kind: 'test' }>
): PrescribedItem {
  const last = state.lastTest
  const sport = sportOf(def)
  const runs = sport === 'run'
  const pace = last ? (runs ? pacePerKm(last) : paceOf(last)) : null
  const why =
    last && pace !== null
      ? runs
        ? `Last time: ${clock(last.seconds)}, ${clock(pace)} per km.`
        : `Last time: ${formatPace(last.seconds)}, ${formatPace(pace)} per 500 m.`
      : runs
        ? 'Run at a pace you can hold to the end. Your time is kept to compare next time.'
        : 'Your time sets the pace for the interval sessions that follow.'
  return { kind: 'test', sport, meters: slot.meters, label: slot.label, lastPace: pace, note: slot.note, why }
}

export function prescribeCardio(
  def: ProgramDefinition,
  state: ProgramState,
  session: SessionDef,
  meta: { week?: number; cycle: number; optional: boolean; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  const short = meta.variant === 'short'
  const easy: PrescribedItem = { kind: 'easy', minutes: 15, why: 'Short version: 15 easy minutes.' }
  // A run/walk session never runs for long, so its short version must not be a continuous run.
  const walk: PrescribedItem = { kind: 'easy', minutes: 15, sport: 'walk', why: 'Short version: 15 minutes of brisk walking.' }
  const shortItem = session.slots.some((s) => s.kind === 'run-walk') ? walk : sportOf(def) === 'run' ? { ...easy, sport: 'run' as const } : easy
  const items: PrescribedItem[] = short
    ? [shortItem]
    : session.slots.map((slot) => {
        if (slot.kind === 'pieces') return piecesItem(def, state, slot)
        if (slot.kind === 'test') return testItem(def, state, slot)
        if (slot.kind === 'run-walk') return runWalkItem(slot)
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
    const sport = rx.items.find((i) => i.kind === 'easy')?.sport
    const what = sport === 'walk' ? 'walk' : sport === 'run' ? 'run' : 'row'
    return { state: next, reasons: [`Easy ${what} done. Your planned session is still next.`] }
  }
  if (result.kind !== 'cardio') throw new Error('a cardio session needs a cardio result')

  const item = cardioItem(rx)
  if (!item) {
    throw new Error('a cardio session needs a pieces, test or run-walk item')
  }
  const target = item.kind === 'pieces' ? item.targetPace : null
  const runs = item.sport === 'run'

  // A stopped test has no time to give and stays next. Any other stopped session is done: the plan moves
  // on, and a short session's pace is no fair target, so shapes and lastTest are left alone.
  const stopped = !result.finished
  if (stopped && item.kind === 'test') {
    return { state: next, reasons: ['Not finished, so this session is still next.'] }
  }

  let reason: string
  if (stopped) {
    reason = target !== null ? `Done. You stopped early, so your target stays at ${formatPace(target)}.` : 'Done. You stopped early.'
  } else if (item.kind === 'test') {
    if (result.seconds === null || result.meters === null) throw new Error('a finished test needs a time and a distance')
    next.lastTest = { meters: result.meters, seconds: result.seconds }
    reason = runs
      ? `${num(item.meters / 1000)}K ${item.label}: ${clock(result.seconds)}.`
      : `${metres(result.meters)} ${item.label}: ${formatPace(result.seconds)}, ${formatPace(paceOf(next.lastTest))} per 500 m.`
  } else if (item.sport === 'row') {
    if (result.avgPace === null) throw new Error('a finished row needs an average pace')
    const avg = round1(result.avgPace)
    next.shapes = { ...next.shapes, [shapeKey(item.pieces)]: { pace: avg, reps: item.pieces.length } }
    reason = paceReason(avg, target)
  } else {
    reason = 'Done. That moves you on to the next session.'
  }

  if (rx.optional) {
    // A run's reason says it moves you on, which an optional session does not.
    const said = runs && item.kind !== 'test' && !stopped ? 'Done.' : reason
    return { state: next, reasons: [`${said} It does not move your program.`] }
  }

  next.cursor += 1
  const reasons = [reason]
  if (def.weeks !== undefined && next.cursor === def.sessions.length) {
    next.finished = true
    reasons.push(`That was the last session of ${def.name}. Program finished.`)
  }
  return { state: next, reasons }
}
