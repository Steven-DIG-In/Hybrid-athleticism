import type { ProgramDefinition, ProgramState, StartInputs } from './format'

const DAY_MS = 86_400_000
const round1 = (n: number) => Math.round(n * 10) / 10
const round6 = (n: number) => Math.round(n * 1e6) / 1e6

/** Whole days from `from` to `to`, counted in UTC so clock changes cannot shift a day. */
function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS)
}

/** Days since the last session, 0 if there has been none or it is dated after today. */
function daysSince(lastSessionOn: string | null, today: string): number {
  return lastSessionOn === null ? 0 : Math.max(0, daysBetween(lastSessionOn, today))
}

/** Days strictly between the last session and today; 0 if there has been none. */
export function clearDays(lastSessionOn: string | null, today: string): number {
  return Math.max(0, daysSince(lastSessionOn, today) - 1)
}

export function applyTimeOff(
  def: ProgramDefinition,
  state: ProgramState,
  today: string
): { state: ProgramState; reason: string | null } {
  if (def.timeOff.kind !== 'slower') return { state, reason: null }
  const weeks = Math.floor(clearDays(state.lastSessionOn, today) / 7)
  if (weeks === 0) return { state, reason: null }

  const seconds = weeks * def.timeOff.secondsPerWeek
  const next = structuredClone(state)
  for (const key of Object.keys(next.paces)) next.paces[key] = round1(next.paces[key] + seconds)
  next.rowed = next.rowed.map((p) => ({
    meters: p.meters,
    seconds: round6(p.seconds + (seconds * p.meters) / 500),
  }))
  const reason = `${weeks} full ${weeks === 1 ? 'week' : 'weeks'} away, so targets are ${seconds.toFixed(1)} s per 500 m slower.`
  return { state: next, reason }
}

export function restartOffer(
  def: ProgramDefinition,
  state: ProgramState,
  today: string
): { days: number; fraction: number } | null {
  if (def.timeOff.kind !== 'offer-restart' || state.lastSessionOn === null) return null
  const days = daysSince(state.lastSessionOn, today)
  return days >= def.timeOff.afterDays ? { days, fraction: def.timeOff.fraction } : null
}

/** Inputs that make start() open every lift at `fraction` of its next weight. */
export function restartInputs(
  def: ProgramDefinition,
  state: ProgramState,
  fraction: number
): StartInputs {
  const bests: Record<string, number> = {}
  for (const [key, lift] of Object.entries(def.lifts)) {
    bests[key] = round6(state.lifts[key].next * fraction + def.startStepsBelowBest * lift.step)
  }
  return { bests, rowed: state.rowed.map((p) => ({ ...p })) }
}

export function dropOffers(
  def: ProgramDefinition,
  state: ProgramState
): { lift: string; from: number; to: number }[] {
  const rule = def.dropOffer
  if (!rule) return []
  return Object.keys(def.lifts).flatMap((lift) => {
    const ls = state.lifts[lift]
    if (!ls || ls.misses < rule.afterMisses) return []
    return [{ lift, from: ls.next, to: round6(ls.next * (1 - rule.fraction)) }]
  })
}

export function applyDrop(def: ProgramDefinition, state: ProgramState, lift: string): ProgramState {
  const offer = dropOffers(def, state).find((o) => o.lift === lift)
  if (!offer) throw new Error(`no drop on offer for ${lift} in ${def.key}`)
  const next = structuredClone(state)
  const ls = next.lifts[lift]
  ls.current = offer.to
  ls.next = offer.to
  ls.misses = 0
  ls.last = { outcome: 'dropped', reps: ls.last?.reps ?? 0 }
  return next
}
