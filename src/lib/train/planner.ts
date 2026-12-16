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

const SLACK = 1e-9
const PREVIOUS_DAYS = 6

const ROWED_HARD = 'You rowed hard yesterday, so no hard row today.'
const LIFT_FIRST = 'Lifting first keeps hard rowing away from your heavy day.'
const NEXT_TO_HEAVY = 'Hard rowing sits next to your heavy day this time'

const isLifting = (c: Candidate) => c.session.slots[0].kind === 'ramp'
const isHardRow = (def: ProgramDefinition, session: SessionDef) => def.domain === 'rower' && session.hard

function nextSession({ def, state }: ActiveProgram): SessionDef {
  const key = nextSessionKey(def, state)
  return def.sessions.find((s) => s.key === key)!
}

/** The active program and session a full workout belonged to, or null if it is not one of ours. */
function fullSessionOf(programs: ActiveProgram[], r: RecentSession) {
  const def = programs.find((p) => p.def.key === r.programKey)?.def
  const session = def && [...def.sessions, ...def.optional].find((s) => s.key === r.sessionKey)
  return def && session && r.variant === 'full' ? { def, session } : null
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

function candidatesFor(programs: ActiveProgram[], week: RecentSession[]): Candidate[] {
  const done = programs.map((p) => countDone(p.def, week))
  const total = done.reduce((sum, n) => sum + n, 0)
  const coreDays = programs.reduce((sum, p) => sum + p.def.coreDaysPerWeek, 0)
  return programs.map((program, i) => ({
    program,
    session: nextSession(program),
    done: done[i],
    behind: (program.def.coreDaysPerWeek / coreDays) * (total + 1) - done[i],
  }))
}

/** Furthest behind first; ties to the least recently done (never done first), then strength. */
function byPriority(x: Candidate, y: Candidate): number {
  if (Math.abs(x.behind - y.behind) > SLACK) return y.behind - x.behind
  const [a, b] = [x.program.state.lastSessionOn ?? '', y.program.state.lastSessionOn ?? '']
  if (a !== b) return a < b ? -1 : 1
  return Number(y.program.def.domain === 'strength') - Number(x.program.def.domain === 'strength')
}

function restReason(trainedDays: Set<number>, daysPerWeek: number): string | null {
  const trained = trainedDays.size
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

function suggestSession(programs: ActiveProgram[], week: RecentSession[], yesterday: RecentSession[]): Suggestion {
  const doneYesterday = yesterday.flatMap((r) => fullSessionOf(programs, r) ?? [])
  const rowedHard = doneYesterday.some(({ def, session }) => isHardRow(def, session))
  const heavyYesterday = doneYesterday.some(({ session }) => session.heavy)

  const candidates = candidatesFor(programs, week)
  const ranked = [...candidates].sort(byPriority)
  const allowed = ranked.filter((c) => !(rowedHard && isHardRow(c.program.def, c.session)))
  const reasons =
    programs.length > 1
      ? [`In the last seven days: ${candidates.map((c) => `${c.program.def.name} ${c.done}`).join(', ')}.`]
      : []
  const ruledOut = allowed.length < ranked.length ? [ROWED_HARD] : []

  if (allowed.length === 0) {
    for (const { program } of ranked) {
      const easy = program.def.optional.find((s) => !s.hard)
      if (!easy) continue
      const { enrolmentId } = program
      return { kind: 'session', enrolmentId, sessionKey: easy.key, reasons: [...reasons, ...ruledOut], bent: null }
    }
    return { kind: 'rest', reasons: ruledOut }
  }

  let pick = allowed[0]
  let bent: string | null = null
  const preference: string[] = []
  const nextToHeavy = heavyYesterday || allowed.some((c) => isLifting(c) && c.session.heavy)
  if (isHardRow(pick.program.def, pick.session) && nextToHeavy) {
    const fullSessionBehind = pick.behind >= 1 - SLACK
    const lifting = allowed.find(isLifting)
    if (lifting && !fullSessionBehind) {
      pick = lifting
      preference.push(LIFT_FIRST)
    } else {
      bent = fullSessionBehind ? `${NEXT_TO_HEAVY}, because the rower is a full session behind.` : `${NEXT_TO_HEAVY}.`
    }
  }

  return {
    kind: 'session',
    enrolmentId: pick.program.enrolmentId,
    sessionKey: pick.session.key,
    reasons: [...(reasons.length > 0 ? reasons : [`Next in ${pick.program.def.name}.`]), ...ruledOut, ...preference],
    bent,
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

  const dated = a.recent.map((session) => ({ session, daysAgo: daysBetween(session.date, a.today) }))
  const previous = dated.filter((d) => d.daysAgo >= 1 && d.daysAgo <= PREVIOUS_DAYS)

  let suggestion: Suggestion
  if (dated.some((d) => d.daysAgo === 0)) {
    suggestion = { kind: 'done' }
  } else {
    const rest = restReason(new Set(previous.map((d) => d.daysAgo)), a.daysPerWeek)
    suggestion = rest
      ? { kind: 'rest', reasons: [rest] }
      : suggestSession(
          a.programs,
          previous.map((d) => d.session),
          previous.filter((d) => d.daysAgo === 1).map((d) => d.session)
        )
  }
  return { suggestion, instead: choices(a.programs, suggestion) }
}
