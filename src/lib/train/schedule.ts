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
  if (def.extraSession === undefined && !def.extraByWeek) return days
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
  state: Pick<ProgramState, 'cursor'> & Partial<Pick<ProgramState, 'lastSessionOn'>>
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

  // Only a slot that gets a session is kept. A plan with weeks ends: no queued place past its last
  // session, and no extra day without an optional session for its week.
  const length = def.sessions.length
  const ended = def.weeks !== undefined
  // The week of place p is the week of the session before it, as `currentWeek` in the runner has it.
  const weekAt = (p: number) => (p <= 0 ? 1 : def.sessions[Math.min(p, length) - 1].week ?? 1)
  let queued = 0
  const assigned: { from: string; date: string; sessionKey: string; extra: boolean; isNext: boolean }[] = []
  for (const { from, date } of slots) {
    if (core.includes(isoWeekday(from))) {
      const place = queued++
      const p = state.cursor + place
      if (ended && p >= length) continue
      assigned.push({ from, date, sessionKey: def.sessions[p % length].key, extra: false, isNext: place === 0 })
      continue
    }
    let key = def.extraSession
    if (def.extraByWeek) {
      const p = state.cursor + queued
      if (p >= length) continue
      const week = weekAt(p)
      key = def.optional.find((o) => o.week === week)?.key
    }
    if (key === undefined) continue
    assigned.push({ from, date, sessionKey: key, extra: true, isNext: false })
  }
  const planned = assigned.map((slot, i): PlannedSession => ({
    ...slot,
    name: findSession(def, slot.sessionKey).session.name,
    earliest: i === 0 ? firstFree : addDays(assigned[i - 1].date, 1),
    latest: addDays(assigned[i + 1]?.date ?? end, -1),
  }))
  return planned.filter((s) => s.date <= until)
}
