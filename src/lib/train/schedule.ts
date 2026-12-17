import { addDays, isoWeekday } from './dates'
import type { ProgramDefinition, ProgramState } from './format'
import { findSession } from './runner'

/**
 * Which session of a program falls on which date. Worked out each time and never stored, so a
 * session that was not done simply comes up again on the next date and nothing is ever missed.
 * Weekdays are 1 (Monday) to 7 (Sunday).
 */

/** The session the picked days put on `from` is on `to` instead. */
export type SessionMove = { from: string; to: string }

export type PlannedSession = {
  date: string
  /** The date the picked days gave it. It names the session when it is moved. */
  from: string
  sessionKey: string
  name: string
  /** An optional session on a picked day that the queue does not need. */
  extra: boolean
  /** The first session in the program's queue: the only one whose numbers are known. */
  isNext: boolean
  /** The first and last date it may be moved to without changing the order. */
  earliest: string
  latest: string
}

const later = (a: string, b: string) => (a > b ? a : b)

/** The picked weekdays that take the queue. The others, if any, take the program's extra session. */
export function coreDays(def: ProgramDefinition, days: number[]): number[] {
  if (def.extraSession === undefined) return days
  const core: number[] = []
  days.forEach((day, i) => {
    const needed = def.coreDaysPerWeek - core.length
    const leftAfter = days.length - i - 1
    const rested = core.length === 0 || day - core[core.length - 1] >= 2
    if (needed > 0 && (rested || leftAfter < needed)) core.push(day)
  })
  return core
}

/** Takes the weekdays sorted, each once, as they are saved. */
export function planSessions({ def, state, days, moves, finishedOn, today, until }: {
  def: ProgramDefinition
  state: Pick<ProgramState, 'cursor'>
  days: number[]
  moves: SessionMove[]
  /** The dates this kind of training was finished on, whatever the program. */
  finishedOn: string[]
  today: string
  until: string
}): PlannedSession[] {
  if (days.length === 0) return []
  const core = coreDays(def, days)
  const movedTo = new Map(moves.map((m) => [m.from, m.to]))

  // A phone that flew west can have finished a session on tomorrow's date. Anything later comes from
  // a wrong clock, and must not empty the plan up to that date.
  const done = finishedOn.filter((date) => date <= addDays(today, 1))
  const lastDone = done.reduce(later, '')
  // Moved, then done on its own day after all. If that day had taken in another session, it was that one.
  const doneUnmoved = (from: string) => done.includes(from) && !moves.some((m) => m.to === from)
  const firstFree = lastDone >= today ? addDays(lastDone, 1) : today

  // A full week past the end and past every move, so the session after the last one shown is known.
  const end = addDays(moves.reduce((last, m) => later(last, later(m.from, m.to)), later(today, until)), 7)
  const froms = [...movedTo.keys()].filter((from) => from < today)
  for (let date = today; date <= end; date = addDays(date, 1)) froms.push(date)

  const slots = froms
    .filter((from) => days.includes(isoWeekday(from)))
    .map((from) => ({ from, date: movedTo.get(from) ?? from }))
    .filter((slot) => slot.date >= firstFree && !doneUnmoved(slot.from))
    .sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from))
    // Two devices at once can move two sessions to one day. The day still holds only one.
    .filter((slot, i, sorted) => i === 0 || slot.date !== sorted[i - 1].date)

  let queued = 0
  const planned = slots.map(({ from, date }, i): PlannedSession => {
    const extraKey = core.includes(isoWeekday(from)) ? undefined : def.extraSession
    const place = extraKey === undefined ? queued++ : null
    const sessionKey = extraKey ?? def.sessions[(state.cursor + (place ?? 0)) % def.sessions.length].key
    return {
      date,
      from,
      sessionKey,
      name: findSession(def, sessionKey).session.name,
      extra: place === null,
      isNext: place === 0,
      earliest: i === 0 ? firstFree : addDays(slots[i - 1].date, 1),
      latest: addDays(slots[i + 1]?.date ?? end, -1),
    }
  })
  return planned.filter((s) => s.date <= until)
}
