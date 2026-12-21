import { z } from 'zod'
import type { Loading } from './loading'

export const domainSchema = z.enum(['strength', 'rower', 'run'])
export const levelSchema = z.enum(['beginner', 'intermediate', 'advanced'])
const goalSchema = z.enum(['strength', 'muscle', 'fitness', 'endurance'])

const rampSetSchema = z.object({
  of: z.enum(['current', 'next']),
  fraction: z.number().gt(0).lte(1),
  reps: z.number().int().positive(),
  progresses: z.literal(true).optional(),
})

const rampSlotSchema = z.object({
  kind: z.literal('ramp'),
  lift: z.string().min(1),
  sets: z.array(rampSetSchema).min(1),
})

const intervalsSlotSchema = z.object({
  kind: z.literal('intervals'),
  reps: z
    .array(z.object({ meters: z.number().positive(), restSec: z.number().min(0) }))
    .min(1),
})

const distanceSlotSchema = z.object({
  kind: z.literal('distance'),
  minMeters: z.number().positive(),
  maxMeters: z.number().positive().nullable(),
  strokeRate: z.tuple([z.number().positive(), z.number().positive()]).nullable(),
  slowerThanIntervals: z
    .object({ sessionKeys: z.array(z.string()).min(1), seconds: z.number().positive() })
    .nullable(),
  note: z.string(),
})

export const licenceSchema = z.object({
  kind: z.enum(['open', 'personal', 'reserved', 'unclear', 'unchecked']),
  note: z.string().min(1),
  attribution: z.string().nullable(),
})

/**
 * One timed or measured piece. Exactly one of `meters` / `seconds`. `restSec` is 0 after the last piece.
 * `recoveryMeters` is a recovery given as a distance to jog or walk: it replaces the rest time, so
 * `restSec` is 0, and the last piece has neither.
 */
export const pieceSchema = z
  .object({
    meters: z.number().positive().optional(),
    seconds: z.number().positive().optional(),
    restSec: z.number().min(0),
    recoveryMeters: z.number().positive().optional(),
  })
  .refine((p) => (p.meters === undefined) !== (p.seconds === undefined), {
    message: 'a piece has exactly one of meters or seconds',
  })
  .refine((p) => p.recoveryMeters === undefined || p.restSec === 0, {
    message: 'a piece has a rest time or a recovery distance, not both',
  })

const piecesSlotSchema = z.object({
  kind: z.literal('pieces'),
  pieces: z.array(pieceSchema).min(1),
  note: z.string(),
  /** Shows the race pace from his target 5K. Information only: it is never a target. */
  showRacePace: z.literal(true).optional(),
})

const testSlotSchema = z.object({
  kind: z.literal('test'),
  meters: z.number().positive(),
  label: z.enum(['test', 'race']),
  note: z.string(),
})

/** Timed blocks of running and walking, in order. Run programs only. */
const runWalkSlotSchema = z.object({
  kind: z.literal('run-walk'),
  blocks: z
    .array(
      z.object({
        kind: z.enum(['run', 'walk']),
        seconds: z.number().positive(),
        label: z.string().min(1).optional(),
      }),
    )
    .min(1),
})

const slotSchema = z.discriminatedUnion('kind', [
  rampSlotSchema,
  intervalsSlotSchema,
  distanceSlotSchema,
  piecesSlotSchema,
  testSlotSchema,
  runWalkSlotSchema,
])

const sessionDefSchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  hard: z.boolean(),
  heavy: z.literal(true).optional(),
  slots: z.array(slotSchema).min(1),
  /** Week of a program that has `weeks`. */
  week: z.number().int().min(1).optional(),
  /** Whole days of rest wanted before it: it takes no day within this many days of the session before. */
  restDaysBefore: z.number().int().min(1).optional(),
})

const liftDefSchema = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string()),
  /** Saved with every set, so history groups Train work like any other. */
  muscleGroup: z.string().min(1),
  step: z.number().positive(),
})

const timeOffSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('offer-restart'),
    afterDays: z.number().positive(),
    fraction: z.number().gt(0).lte(1),
  }),
  z.object({ kind: z.literal('slower'), secondsPerWeek: z.number().positive() }),
  z.object({ kind: z.literal('none') }),
])

export const spanSchema = z
  .tuple([z.number().min(0), z.number().min(0)])
  .refine(([low, high]) => low <= high, { message: 'a span runs from low to high' })

/** Minutes, as [low, high]. */
export type Span = [number, number]

export const tipSchema = z.object({
  text: z.string().min(1),
  /** The source's own words, our addition, or what this app does. */
  from: z.enum(['source', 'ours', 'app']),
})

export const factSchema = z.enum(['days', 'warmUp', 'work', 'coolDown', 'length'])

const isHalfHour = (n: number) => Number.isInteger(n * 2)

/** Minutes, except `weekHours`. `estimated` on the program says which of these are ours. */
export const timeSchema = z
  .object({
    warmUp: spanSchema,
    work: spanSchema,
    coolDown: spanSchema,
    session: spanSchema,
    weekHours: spanSchema,
  })
  .superRefine((t, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (!(t.work[0] > 0)) issue('the work takes some time')
    if (t.warmUp[0] + t.work[0] + t.coolDown[0] > t.session[0]) {
      issue('the shortest parts add up to more than the shortest session')
    }
    if (t.session[1] > t.warmUp[1] + t.work[1] + t.coolDown[1]) {
      issue('the longest session is longer than the longest parts allow')
    }
    if (!t.weekHours.every(isHalfHour)) issue('hours a week go in half hours')
    if (!(t.weekHours[0] > 0)) issue('a week takes some time')
  })

const TIP_ORDER = { source: 0, ours: 1, app: 2 } as const

export const programSchema = z
  .object({
    key: z.string().min(1),
    version: z.number().int().positive(),
    name: z.string().min(1),
    domain: domainSchema,
    author: z.string().min(1),
    sourceUrl: z.string().url(),
    level: levelSchema,
    goals: z.array(goalSchema).min(1),
    coreDaysPerWeek: z.number().int().positive(),
    maxDaysPerWeek: z.number().int().positive(),
    time: timeSchema,
    /** Which of the numbers in `time` (and the days) are our own estimates, not the source's. */
    estimated: z.array(factSchema),
    beforeAndAfter: z.array(tipSchema).min(1),
    shortOnTime: z.array(tipSchema).min(1),
    kit: z.array(z.string()),
    description: z.string().min(1),
    spacing: z.string().min(1),
    rules: z.array(z.string()),
    gaps: z.array(z.string()),
    lifts: z.record(z.string(), liftDefSchema),
    startStepsBelowBest: z.number().int().min(0),
    dropOffer: z
      .object({ afterMisses: z.number().int().positive(), fraction: z.number().gt(0).lte(1) })
      .nullable(),
    timeOff: timeOffSchema,
    sessions: z.array(sessionDefSchema).min(1),
    optional: z.array(sessionDefSchema),
    /** Key of the optional session for picked days beyond `coreDaysPerWeek`. Without it the queue takes every day. */
    extraSession: z.string().optional(),
    licence: licenceSchema,
    /** A program that ends: core sessions carry a `week` from 1 to `weeks`. */
    weeks: z.number().int().min(1).optional(),
    /** Picked days beyond `coreDaysPerWeek` take the current week's optional session. */
    extraByWeek: z.literal(true).optional(),
    /** Lets him go back to the first session of the week he is on. Needs `weeks`. */
    repeatWeek: z.literal(true).optional(),
    /** Whether a first session starts from the rows already on file. Default: rower programs. */
    startRows: z.boolean().optional(),
    /** Asks for a target 5K time when he starts. Shown as race pace, never as a target. */
    askTargetFiveK: z.literal(true).optional(),
  })
  .superRefine((p, ctx) => {
    const all = [...p.sessions, ...p.optional]
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (new Set(p.estimated).size !== p.estimated.length) issue('estimated names a fact twice')
    for (const [name, tips] of [['beforeAndAfter', p.beforeAndAfter], ['shortOnTime', p.shortOnTime]] as const) {
      for (let i = 1; i < tips.length; i++) {
        if (TIP_ORDER[tips[i].from] < TIP_ORDER[tips[i - 1].from]) {
          issue(`${name} tip ${i + 1} goes back in the order source, ours, app`)
        }
      }
    }
    if (p.weeks !== undefined) {
      const weeks = p.weeks
      let prev = 0
      for (const s of p.sessions) {
        if (s.week === undefined) {
          issue(`core session "${s.key}" has no week`)
          continue
        }
        if (s.week < prev) issue(`core session "${s.key}" goes back to week ${s.week}`)
        else if (s.week > prev + 1) issue(`core weeks skip from ${prev} to ${s.week}`)
        prev = Math.max(prev, s.week)
      }
      if (prev !== weeks) issue(`the last core session is in week ${prev}, not week ${weeks}`)
      const perWeek = new Map<number, number>()
      for (const s of p.sessions) {
        if (s.week !== undefined) perWeek.set(s.week, (perWeek.get(s.week) ?? 0) + 1)
      }
      for (const [w, n] of perWeek) {
        if (n > p.coreDaysPerWeek) issue(`week ${w} has ${n} sessions, more than ${p.coreDaysPerWeek} a week`)
      }
      for (const s of p.optional) {
        if (s.week === undefined || s.week > weeks) {
          issue(`optional session "${s.key}" needs a week from 1 to ${weeks}`)
        }
      }
    } else {
      for (const s of all) {
        if (s.week !== undefined) issue(`session "${s.key}" has a week but the program has no weeks`)
      }
      if (p.extraByWeek) issue('extraByWeek needs weeks')
      if (p.repeatWeek) issue('repeatWeek needs weeks')
    }
    if (p.extraByWeek && p.extraSession !== undefined) {
      issue('extraByWeek and extraSession cannot both be set')
    }
    {
      const kinds = new Set(all.flatMap((s) => s.slots.map((x) => x.kind)))
      const timed = kinds.has('pieces') || kinds.has('test') || kinds.has('run-walk')
      if (timed && (kinds.has('ramp') || kinds.has('intervals') || kinds.has('distance'))) {
        issue('pieces, test and run-walk slots cannot share a program with ramp, intervals or distance slots')
      }
    }
    if (p.domain === 'run' && all.some((s) => s.slots.some((x) => !['pieces', 'test', 'run-walk'].includes(x.kind)))) {
      issue('run programs hold only pieces, test and run-walk slots')
    }
    if (p.extraSession !== undefined && !p.optional.some((s) => s.key === p.extraSession)) {
      ctx.addIssue({ code: 'custom', message: `extra session "${p.extraSession}" is not an optional session` })
    }
    const seen = new Set<string>()
    for (const s of all) {
      if (seen.has(s.key)) {
        ctx.addIssue({ code: 'custom', message: `duplicate session key "${s.key}"` })
      }
      seen.add(s.key)
      const hasRamp = s.slots.some((x) => x.kind === 'ramp')
      const hasRower = s.slots.some((x) => x.kind !== 'ramp')
      if (hasRamp && hasRower) {
        ctx.addIssue({
          code: 'custom',
          message: `session "${s.key}" mixes ramp with rower slots`,
        })
      }
      for (const slot of s.slots) {
        if (slot.kind === 'run-walk' && p.domain !== 'run') {
          issue('run-walk slots belong to run programs only')
        }
        if (slot.kind === 'pieces' && slot.pieces.length === 1 && slot.pieces[0].recoveryMeters !== undefined) {
          issue(`session "${s.key}" has uneven pieces (the last piece has no recovery)`)
        }
        if (slot.kind === 'pieces' && slot.pieces.length > 1) {
          const first = slot.pieces[0]
          const last = slot.pieces[slot.pieces.length - 1]
          const equal = slot.pieces.every(
            (x) => x.meters === first.meters && x.seconds === first.seconds,
          )
          const rests = slot.pieces
            .slice(0, -1)
            .every((x) => x.restSec === first.restSec && x.recoveryMeters === first.recoveryMeters)
          if (!equal || !rests || last.restSec !== 0 || last.recoveryMeters !== undefined) {
            issue(`session "${s.key}" has uneven pieces (same size and rest, last rest 0)`)
          }
        }
        if (slot.kind === 'ramp' && !(slot.lift in p.lifts)) {
          ctx.addIssue({
            code: 'custom',
            message: `session "${s.key}" ramps unknown lift "${slot.lift}"`,
          })
        }
        if (slot.kind === 'distance' && slot.slowerThanIntervals) {
          for (const k of slot.slowerThanIntervals.sessionKeys) {
            if (!all.some((x) => x.key === k)) {
              ctx.addIssue({
                code: 'custom',
                message: `session "${s.key}" is slower than unknown session "${k}"`,
              })
            }
          }
        }
      }
    }
  })

const liftStateSchema = z.object({
  current: z.number(),
  next: z.number(),
  misses: z.number().int().min(0),
  last: z
    .object({ outcome: z.enum(['made', 'missed', 'held', 'dropped']), reps: z.number().int().min(0) })
    .nullable(),
})

const rowedPieceSchema = z.object({
  meters: z.number().positive(),
  seconds: z.number().positive(),
})

export const programStateSchema = z.object({
  cursor: z.number().int().min(0),
  lifts: z.record(z.string(), liftStateSchema),
  paces: z.record(z.string(), z.number()),
  /** Sessions whose pace was slowed for time off and has not been rowed since. */
  slowed: z.array(z.string()).optional(),
  rowed: z.array(rowedPieceSchema),
  lastSessionOn: z.string().nullable(),
  shapes: z.record(z.string(), z.object({ pace: z.number(), reps: z.number().int().min(1) })).optional(),
  lastTest: z.object({ meters: z.number().positive(), seconds: z.number().positive() }).optional(),
  finished: z.literal(true).optional(),
  /** His target 5K time in seconds, if he gave one. Read only for race pace. */
  targetFiveK: z.number().positive().optional(),
})

export type Tip = z.infer<typeof tipSchema>
export type TipSource = Tip['from']
export type Fact = z.infer<typeof factSchema>

export type Domain = z.infer<typeof domainSchema>
export type Level = z.infer<typeof levelSchema>
export type Goal = z.infer<typeof goalSchema>
export type RampSet = z.infer<typeof rampSetSchema>
export type Licence = z.infer<typeof licenceSchema>
export type Piece = z.infer<typeof pieceSchema>
export type Slot = z.infer<typeof slotSchema>
export type SessionDef = z.infer<typeof sessionDefSchema>
export type LiftDef = z.infer<typeof liftDefSchema>
export type ProgramDefinition = z.infer<typeof programSchema>
export type Guidance = Pick<ProgramDefinition, 'time' | 'estimated' | 'beforeAndAfter'>

export function guidanceOf(def: ProgramDefinition): Guidance {
  return { time: def.time, estimated: def.estimated, beforeAndAfter: def.beforeAndAfter }
}

export type LiftState = z.infer<typeof liftStateSchema>
export type RowedPiece = z.infer<typeof rowedPieceSchema>
export type ProgramState = z.infer<typeof programStateSchema>

export type PrescribedItem =
  | {
      kind: 'lift'
      lift: string
      exerciseName: string
      why: string
      sets: { reps: number; weight: number; progresses: boolean }[]
    }
  | { kind: 'intervals'; reps: { meters: number; restSec: number }[]; targetPace: number; why: string }
  | {
      kind: 'distance'
      minMeters: number
      maxMeters: number | null
      strokeRate: [number, number] | null
      noFasterThan: number | null
      why: string
    }
  | { kind: 'easy'; minutes: number; sport?: 'run' | 'walk'; why: string }
  | {
      kind: 'pieces'
      sport: 'row' | 'run'
      pieces: Piece[]
      targetPace: number | null
      /** Seconds per km from his target 5K, shown for information when the slot asks. Never a target. */
      racePace: number | null
      note: string
      why: string
    }
  | {
      kind: 'test'
      sport: 'row' | 'run'
      meters: number
      label: 'test' | 'race'
      lastPace: number | null
      note: string
      why: string
    }
  | {
      kind: 'run-walk'
      sport: 'run'
      blocks: RunWalkBlock[]
      totalSec: number
      targetPace: null
      why: string
    }

export type RunWalkBlock = z.infer<typeof runWalkSlotSchema>['blocks'][number]

export type Prescription = {
  sessionKey: string
  name: string
  cycle: number
  variant: 'full' | 'short'
  hard: boolean
  optional: boolean
  week?: number
  loading: Loading
  items: PrescribedItem[]
}

/** Whether a session is a test or a race: the one kind that a stopped result leaves next, and that cannot end a program. */
export const isTestSession = (rx: Prescription): boolean => rx.items.some((i) => i.kind === 'test')

export type SessionResult =
  | { kind: 'lifting'; tops: Record<string, { reps: number; weight: number } | null> }
  | { kind: 'intervals'; avgPace: number | null; finished: boolean }
  | { kind: 'untimed' }
  | {
      kind: 'cardio'
      finished: boolean
      /** Seconds per 500 m. Rower only. */
      avgPace: number | null
      seconds: number | null
      meters: number | null
    }

export type StartInputs = {
  bests: Record<string, number>
  rowed: RowedPiece[]
  /** Seconds. Only a program that asks for it reads it. */
  targetFiveK?: number | null
}
