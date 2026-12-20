import type { ProgramDefinition, RampSet } from '../../format'
import { FIXTURE_FACTS } from './facts'

const sets = (fractions: number[], reps: number, progressLast = true): RampSet[] =>
  fractions.map((fraction, i) => ({
    of: 'next' as const,
    fraction,
    reps,
    ...(progressLast && i === fractions.length - 1 ? { progresses: true as const } : {}),
  }))

/** A made-up two-session kettlebell program, used to prove the format needs no engine change. */
export const kettlebellProgram: ProgramDefinition = {
  key: 'kettlebell-basics',
  version: 1,
  name: 'Kettlebell Basics',
  domain: 'strength',
  author: 'Test fixture',
  sourceUrl: 'https://example.com/kettlebell-basics',
  level: 'intermediate',
  goals: ['strength', 'fitness'],
  coreDaysPerWeek: 2,
  maxDaysPerWeek: 4,
  ...FIXTURE_FACTS,
  kit: ['kettlebells'],
  description: 'Two kettlebell days a week: a press day and a squat day.',
  spacing: 'Rest a day between the two sessions.',
  rules: ['Make the top set and the lift goes up one step next time.'],
  gaps: [],
  lifts: {
    press: { name: 'Kettlebell Press', aliases: [], muscleGroup: 'Shoulders', step: 4 },
    squat: { name: 'Goblet Squat', aliases: [], muscleGroup: 'Quads', step: 4 },
  },
  licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null },
  startStepsBelowBest: 1,
  dropOffer: null,
  timeOff: { kind: 'offer-restart', afterDays: 21, fraction: 0.9 },
  sessions: [
    {
      key: 'press-day',
      name: 'Press day',
      hard: true,
      slots: [{ kind: 'ramp', lift: 'press', sets: sets([0.6, 0.8, 1], 5) }],
    },
    {
      key: 'squat-day',
      name: 'Squat day',
      hard: true,
      slots: [{ kind: 'ramp', lift: 'squat', sets: sets([0.6, 0.8, 1], 8) }],
    },
  ],
  optional: [],
}
