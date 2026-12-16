import type { ProgramDefinition, ProgramState, SessionDef } from './format'
import { nextSessionKey } from './runner'
import { daysBetween } from './time-off'

export type ActiveProgram = { enrolmentId: string; def: ProgramDefinition; state: ProgramState }

/** Any completed workout; `programKey` is null outside Train. */
export type RecentSession = {
  date: string
  programKey: string | null
  sessionKey: string | null
  variant: 'full' | 'short'
}

export type Suggestion =
  | { kind: 'session'; enrolmentId: string; sessionKey: string; reasons: string[]; bent: string | null }
  | { kind: 'rest'; reasons: string[] }
  | { kind: 'done' }
  | { kind: 'none' }

export type Choice = { enrolmentId: string; sessionKey: string; optional: boolean }

/** A program with its next core session and how far it is behind its share of the week. */
type Candidate = { program: ActiveProgram; session: SessionDef; done: number; behind: number }

type Dated = { session: RecentSession; daysAgo: number }

const SLACK = 1e-9
const PREVIOUS_DAYS = 6

const ROWED_HARD = 'You rowed hard yesterday, so no hard row today.'
const KEEPS_APART = 'It keeps hard days apart.'
const EASY_ROW = 'Your main sessions are done or resting, so an easy row fits today.'
const REST_BETWEEN = 'There is room in your week for a rest day between sessions.'
const REST_APART = 'A rest day today keeps your hard days apart.'
const REST_AFTER_HARD_ROW = 'You rowed hard yesterday, and your week has room for a rest day.'
const REST_DONE = 'Your programs are done for this week. Rest, or move any way you like.'
const BENT_LIFTING = 'Two lifting days in a row this time: this week has no rest day left.'
const BENT_ROWER = 'Hard rowing sits next to your heavy day this time: this week has no rest day left.'

/** Up to this many training days a week, there is a rest day between all of them. */
const SPACED_DAYS = 4

const rest = (reason: string): Suggestion => ({ kind: 'rest', reasons: [reason] })
const isLifting = (session: SessionDef) => session.slots[0].kind === 'ramp'
const isHardRow = (def: ProgramDefinition, session: SessionDef) => def.domain === 'rower' && session.hard

function nextSession({ def, state }: ActiveProgram): SessionDef {
  const key = nextSessionKey(def, state)
  return def.sessions.find((s) => s.key === key)!
}

/** The active program and session a workout belonged to, or null if it is not one of ours. */
function sessionOf(programs: ActiveProgram[], r: RecentSession) {
  const def = programs.find((p) => p.def.key === r.programKey)?.def
  const session = def && [...def.sessions, ...def.optional].find((s) => s.key === r.sessionKey)
  return def && session ? { def, session, full: r.variant === 'full' } : null
}

/** Core sessions that count towards a program's share. A short row leaves the queue alone, so it does not. */
function countDone(def: ProgramDefinition, week: RecentSession[]): number {
  return week.filter(
    (r) =>
      r.programKey === def.key &&
      def.sessions.some((s) => s.key === r.sessionKey) &&
      !(def.domain === 'rower' && r.variant === 'short')
  ).length
}

const coreDays = (programs: ActiveProgram[]) => programs.reduce((sum, p) => sum + p.def.coreDaysPerWeek, 0)

function candidatesFor(programs: ActiveProgram[], week: RecentSession[]): Candidate[] {
  const done = programs.map((p) => countDone(p.def, week))
  const total = done.reduce((sum, n) => sum + n, 0)
  return programs.map((program, i) => ({
    program,
    session: nextSession(program),
    done: done[i],
    behind: (program.def.coreDaysPerWeek / coreDays(programs)) * (total + 1) - done[i],
  }))
}

/** Furthest behind first; ties to the least recently done (never done first), then strength. */
function byPriority(x: Candidate, y: Candidate): number {
  if (Math.abs(x.behind - y.behind) > SLACK) return y.behind - x.behind
  const [a, b] = [x.program.state.lastSessionOn ?? '', y.program.state.lastSessionOn ?? '']
  if (a !== b) return a < b ? -1 : 1
  return Number(y.program.def.domain === 'strength') - Number(x.program.def.domain === 'strength')
}

function limitReason(trained: number, daysPerWeek: number): string | null {
  if (trained === PREVIOUS_DAYS) return 'Six days in a row. Take a full rest day.'
  if (trained < daysPerWeek) return null
  const limit = trained === daysPerWeek ? 'which is your limit' : `and your limit is ${daysPerWeek}`
  return `You have trained ${trained} of the last 7 days, ${limit}. Rest today.`
}

/** Every next core session, then every optional one, leaving out the suggestion itself. */
function choices(programs: ActiveProgram[], suggested: Suggestion): Choice[] {
  const isSuggested = (c: Choice) =>
    suggested.kind === 'session' && c.enrolmentId === suggested.enrolmentId && c.sessionKey === suggested.sessionKey
  const fromSuggested = (p: ActiveProgram) =>
    suggested.kind === 'session' && p.enrolmentId === suggested.enrolmentId
  const core = [...programs.filter((p) => !fromSuggested(p)), ...programs.filter(fromSuggested)].map((p) => ({
    enrolmentId: p.enrolmentId,
    sessionKey: nextSession(p).key,
    optional: false,
  }))
  const optional = programs.flatMap((p) =>
    p.def.optional.map((s) => ({ enrolmentId: p.enrolmentId, sessionKey: s.key, optional: true }))
  )
  return [...core, ...optional].filter((c) => !isSuggested(c))
}

/** An easy row for a day the programs leave spare, or null if there is none to give. */
function easyRow(ranked: Candidate[], week: RecentSession[], spareDays: number): Suggestion | null {
  const rowers = ranked.map((c) => c.program).filter((p) => p.def.domain === 'rower')
  const done = week.filter((r) =>
    rowers.some((p) => p.def.key === r.programKey && p.def.optional.some((s) => s.key === r.sessionKey))
  ).length
  if (done >= spareDays) return null
  for (const { def, enrolmentId } of rowers) {
    const easy = def.optional.find((s) => !s.hard)
    if (easy) return { kind: 'session', enrolmentId, sessionKey: easy.key, reasons: [EASY_ROW], bent: null }
  }
  return null
}

function suggestDay(programs: ActiveProgram[], previous: Dated[], daysPerWeek: number): Suggestion {
  const trainedDays = new Set(previous.map((d) => d.daysAgo))
  const limit = limitReason(trainedDays.size, daysPerWeek)
  if (limit) return rest(limit)

  const hasRower = programs.some((p) => p.def.domain === 'rower')
  const trainingDays = hasRower ? daysPerWeek : Math.min(daysPerWeek, coreDays(programs))
  if (trainingDays <= SPACED_DAYS && trainedDays.has(1)) return rest(REST_BETWEEN)

  const week = previous.map((d) => d.session)
  const yesterday = previous.flatMap((d) => (d.daysAgo === 1 ? (sessionOf(programs, d.session) ?? []) : []))
  const rowedHard = yesterday.some((y) => y.full && isHardRow(y.def, y.session))
  const lifted = yesterday.some((y) => isLifting(y.session))
  const nearHeavy =
    yesterday.some((y) => y.full && y.session.heavy) ||
    programs.map(nextSession).some((s) => isLifting(s) && s.heavy)

  const candidates = candidatesFor(programs, week)
  const ranked = [...candidates].sort(byPriority)
  const due = ranked.filter((c) => c.done < c.program.def.coreDaysPerWeek)
  const allowed = due.filter((c) => !(rowedHard && isHardRow(c.program.def, c.session)))
  const ruledOut = allowed.length < due.length

  if (allowed.length === 0) {
    const spareDays = daysPerWeek - coreDays(programs)
    return easyRow(ranked, week, spareDays) ?? rest(ruledOut ? REST_AFTER_HARD_ROW : REST_DONE)
  }

  const wellPlaced = allowed.find((c) =>
    isLifting(c.session) ? !lifted : !(nearHeavy && isHardRow(c.program.def, c.session))
  )
  if (!wellPlaced) {
    // Days without training since the earliest one in the window.
    const restsTaken = Math.max(0, ...trainedDays) - trainedDays.size
    if (restsTaken < 7 - trainingDays) return rest(REST_APART)
  }

  const pick = wellPlaced ?? allowed[0]
  const reasons = [
    programs.length > 1
      ? `In the last seven days: ${candidates.map((c) => `${c.program.def.name} ${c.done}`).join(', ')}.`
      : `Next in ${pick.program.def.name}.`,
  ]
  if (ruledOut) reasons.push(ROWED_HARD)
  if (pick !== allowed[0]) reasons.push(KEEPS_APART)
  return {
    kind: 'session',
    enrolmentId: pick.program.enrolmentId,
    sessionKey: pick.session.key,
    reasons,
    bent: wellPlaced ? null : isLifting(pick.session) ? BENT_LIFTING : BENT_ROWER,
  }
}

/** Suggests one session (or rest) for today. It only suggests: anything in `instead` can be started too. */
export function suggestNext(a: {
  programs: ActiveProgram[]
  recent: RecentSession[]
  daysPerWeek: number
  today: string
}): { suggestion: Suggestion; instead: Choice[] } {
  if (a.programs.length === 0) return { suggestion: { kind: 'none' }, instead: [] }

  const dated: Dated[] = a.recent.map((session) => ({ session, daysAgo: daysBetween(session.date, a.today) }))
  const suggestion: Suggestion = dated.some((d) => d.daysAgo === 0)
    ? { kind: 'done' }
    : suggestDay(
        a.programs,
        dated.filter((d) => d.daysAgo >= 1 && d.daysAgo <= PREVIOUS_DAYS),
        a.daysPerWeek
      )
  return { suggestion, instead: choices(a.programs, suggestion) }
}
