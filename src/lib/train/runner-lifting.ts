import { nextLoadable, roundToLoadable, type Loading } from './loading'
import { num } from './numbers'
import type {
  PrescribedItem,
  Prescription,
  ProgramDefinition,
  ProgramState,
  RampSet,
  SessionDef,
  SessionResult,
  StartInputs,
} from './format'

type LiftItem = Extract<PrescribedItem, { kind: 'lift' }>
type LiftState = ProgramState['lifts'][string]

export function startLifting(def: ProgramDefinition, inputs: StartInputs): ProgramState {
  const lifts: ProgramState['lifts'] = {}
  for (const [key, lift] of Object.entries(def.lifts)) {
    const best = inputs.bests[key]
    if (best === undefined) throw new Error(`no 5-rep best for ${key}`)
    const first = Math.max(lift.step, best - def.startStepsBelowBest * lift.step)
    lifts[key] = { current: first, next: first, misses: 0, last: null }
  }
  return { cursor: 0, lifts, paces: {}, rowed: inputs.rowed, lastSessionOn: null }
}

function setWeight(set: RampSet, ls: LiftState, loading: Loading, lift: string, slotProgresses: boolean): number {
  const round = (w: number) => roundToLoadable(w, loading, lift)
  if (set.of === 'current') return round(ls.current * set.fraction)
  const shown = round(ls.next * set.fraction)
  // In a slot that does not progress (heavy day), a try at next time's weight is
  // always at least one loadable jump above today's (round first, then the next total
  // above, so plate loading keeps the jump). Warm-up sets in a progressing
  // slot follow the published tables with no such floor.
  if (!slotProgresses && ls.next > ls.current) {
    return Math.max(shown, nextLoadable(round(ls.current * set.fraction), loading, lift))
  }
  return shown
}

const WORDS = ['', 'one', 'two', 'three', 'four', 'five']

function whyLift(
  sets: RampSet[],
  ls: LiftState,
  reps: number | null,
  loading: Loading,
  lift: string,
  dropAfter: number | null
): string {
  if (reps === null) {
    if (!sets.some((s) => s.of === 'next')) return 'Lighter work today.'
    if (!ls.last) return 'Starting weight.'
    if (ls.last.outcome === 'dropped') return 'At your new, lower target.'
    return ls.next > ls.current ? "A heavier try than your last top weight." : 'Same target as last time.'
  }
  const last = ls.last
  if (!last) return 'Starting weight.'
  if (last.outcome === 'dropped') {
    const n = dropAfter ?? 0
    return `Dropped after ${WORDS[n] || n} ${n === 1 ? 'miss' : 'misses'}. Build back from here.`
  }
  if (last.outcome === 'made') {
    const rise = roundToLoadable(ls.next, loading, lift) - roundToLoadable(ls.current, loading, lift)
    return rise > 0
      ? `Up ${num(rise)} kg: you got all ${reps} last time.`
      : 'Same on the bar: small steps are adding up.'
  }
  if (last.outcome === 'missed') return `Same weight: you got ${last.reps} of ${reps} last time.`
  return 'Same target as last time.'
}

export function prescribeLifting(
  def: ProgramDefinition,
  state: ProgramState,
  session: SessionDef,
  meta: { cycle: number; optional: boolean; variant: 'full' | 'short'; loading: Loading }
): Prescription {
  const slots = session.slots.map((slot) => {
    if (slot.kind !== 'ramp') throw new Error('not implemented: rower slots')
    return slot
  })
  const shownSlots = meta.variant === 'short' ? slots.slice(0, 1) : slots
  const items: PrescribedItem[] = shownSlots.map((slot) => {
    const ls = state.lifts[slot.lift]
    const progressing = slot.sets.find((s) => s.progresses)
    return {
      kind: 'lift',
      lift: slot.lift,
      exerciseName: def.lifts[slot.lift].name,
      why: whyLift(slot.sets, ls, progressing ? progressing.reps : null, meta.loading, slot.lift, def.dropOffer?.afterMisses ?? null),
      sets: slot.sets.map((s) => ({
        reps: s.reps,
        weight: setWeight(s, ls, meta.loading, slot.lift, progressing !== undefined),
        progresses: s.progresses === true,
      })),
    }
  })
  return {
    sessionKey: session.key,
    name: session.name,
    cycle: meta.cycle,
    variant: meta.variant,
    hard: session.hard,
    optional: meta.optional,
    loading: meta.loading,
    items,
  }
}

export function advanceLifting(
  def: ProgramDefinition,
  state: ProgramState,
  rx: Prescription,
  result: SessionResult,
  on: string
): { state: ProgramState; reasons: string[] } {
  if (result.kind !== 'lifting') throw new Error('a lifting session needs a lifting result')
  const next = structuredClone(state)
  const reasons: string[] = []
  const lifts = rx.items.filter((i): i is LiftItem => i.kind === 'lift')

  for (const item of lifts) {
    const top = item.sets.find((s) => s.progresses)
    if (!top) continue
    const ls = next.lifts[item.lift]
    const target = ls.next
    const name = item.exerciseName
    const done = result.tops[item.lift]
    if (!done) {
      reasons.push(`${name}: top set not done. The target stays at ${num(top.weight)} kg.`)
      continue
    }
    const made = (weight: number) => {
      ls.current = weight
      ls.next = weight + def.lifts[item.lift].step
      ls.misses = 0
      ls.last = { outcome: 'made', reps: done.reps }
      const shownNext = roundToLoadable(ls.next, rx.loading, item.lift)
      reasons.push(
        shownNext > done.weight
          ? `${name}: all ${top.reps} at ${num(done.weight)} kg. Next time ${num(shownNext)} kg.`
          : `${name}: all ${top.reps} at ${num(done.weight)} kg. Still ${num(shownNext)} kg on the bar next time: small steps are adding up.`
      )
    }
    const enough = done.reps >= top.reps
    if (done.weight === top.weight && enough) {
      made(target) // the exact value keeps micro-steps
    } else if (done.weight > top.weight && enough) {
      made(Math.max(done.weight, target)) // never lower than the exact target
    } else if (done.weight === top.weight) {
      ls.current = target
      ls.next = target
      ls.misses += 1
      ls.last = { outcome: 'missed', reps: done.reps }
      reasons.push(
        `${name}: ${done.reps} of ${top.reps} at ${num(done.weight)} kg. Same weight next time.`
      )
    } else {
      ls.current = target
      ls.next = target
      ls.last = { outcome: 'held', reps: done.reps }
      reasons.push(
        `${name}: ${done.reps} at ${num(done.weight)} kg, planned ${num(top.weight)} kg. The target stays at ${num(top.weight)} kg.`
      )
    }
  }

  if (reasons.length === 0) {
    const heavy = [...def.sessions, ...def.optional].find((x) => x.key === rx.sessionKey)?.heavy
    reasons.push(
      `${heavy ? 'Heavy day' : 'Session'} done. These weights do not change your targets.`
    )
  }
  if (rx.variant === 'short') {
    reasons.push('Short session counted. Lifts you skipped keep their weight.')
  }
  if (!rx.optional) next.cursor += 1
  next.lastSessionOn = on
  return { state: next, reasons }
}
