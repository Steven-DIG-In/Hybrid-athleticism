import { z } from 'zod'
import type { Loading } from './loading'

export const domainSchema = z.enum(['strength', 'rower'])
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

const slotSchema = z.discriminatedUnion('kind', [
  rampSlotSchema,
  intervalsSlotSchema,
  distanceSlotSchema,
])

const sessionDefSchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  hard: z.boolean(),
  heavy: z.literal(true).optional(),
  slots: z.array(slotSchema).min(1),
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
])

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
    typicalMinutes: z.number().positive(),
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
  })
  .superRefine((p, ctx) => {
    const all = [...p.sessions, ...p.optional]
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
})

export type Domain = z.infer<typeof domainSchema>
export type Level = z.infer<typeof levelSchema>
export type Goal = z.infer<typeof goalSchema>
export type RampSet = z.infer<typeof rampSetSchema>
export type Slot = z.infer<typeof slotSchema>
export type SessionDef = z.infer<typeof sessionDefSchema>
export type LiftDef = z.infer<typeof liftDefSchema>
export type ProgramDefinition = z.infer<typeof programSchema>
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
  | { kind: 'easy'; minutes: number; why: string }

export type Prescription = {
  sessionKey: string
  name: string
  cycle: number
  variant: 'full' | 'short'
  hard: boolean
  optional: boolean
  loading: Loading
  items: PrescribedItem[]
}

export type SessionResult =
  | { kind: 'lifting'; tops: Record<string, { reps: number; weight: number } | null> }
  | { kind: 'intervals'; avgPace: number | null; finished: boolean }
  | { kind: 'untimed' }

export type StartInputs = { bests: Record<string, number>; rowed: RowedPiece[] }
