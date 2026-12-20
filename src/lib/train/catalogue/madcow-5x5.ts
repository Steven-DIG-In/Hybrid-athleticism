import type { ProgramDefinition, RampSet, SessionDef } from '../format'
import { roughDayTip } from './rough-day'

const ramp = (of: RampSet['of'], fractions: number[], reps = 5, progressLast = false): RampSet[] =>
  fractions.map((fraction, i) => ({
    of,
    fraction,
    reps,
    ...(progressLast && i === fractions.length - 1 ? { progresses: true as const } : {}),
  }))

const FIVE = [0.5, 0.625, 0.75, 0.875, 1]
const FOUR = [0.625, 0.75, 0.875, 1]

const sessionA: SessionDef = {
  key: 'a',
  name: 'A, medium',
  hard: true,
  slots: ['squat', 'bench', 'row'].map((lift) => ({
    kind: 'ramp' as const,
    lift,
    sets: ramp('next', FIVE, 5, true),
  })),
}

const sessionB: SessionDef = {
  key: 'b',
  name: 'B, light',
  hard: false,
  slots: [
    { kind: 'ramp', lift: 'squat', sets: ramp('current', [0.5, 0.625, 0.75, 0.75]) },
    { kind: 'ramp', lift: 'press', sets: ramp('next', FOUR, 5, true) },
    { kind: 'ramp', lift: 'deadlift', sets: ramp('next', FOUR, 5, true) },
  ],
}

const triple = (): RampSet[] => [
  ...ramp('current', [0.5, 0.625, 0.75, 0.875]),
  { of: 'next', fraction: 1, reps: 3 },
  { of: 'current', fraction: 0.75, reps: 8 },
]

const sessionC: SessionDef = {
  key: 'c',
  name: 'C, heavy',
  hard: true,
  heavy: true,
  slots: ['squat', 'bench', 'row'].map((lift) => ({
    kind: 'ramp' as const,
    lift,
    sets: triple(),
  })),
}

export const madcow5x5: ProgramDefinition = {
  key: 'madcow-5x5',
  version: 1,
  name: 'Madcow 5x5',
  domain: 'strength',
  author: 'Madcow (as documented by Stronglifts and StrengthLog)',
  sourceUrl: 'https://stronglifts.com/madcow-5x5/workout-guide/',
  level: 'intermediate',
  goals: ['strength', 'muscle'],
  coreDaysPerWeek: 3,
  maxDaysPerWeek: 3,
  time: { warmUp: [5, 10], work: [45, 60], coolDown: [5, 10], session: [55, 80], weekHours: [2.5, 4] },
  estimated: ['warmUp', 'work', 'coolDown'],
  beforeAndAfter: [
    { text: 'The first three sets of each lift are like warm-ups.', from: 'source' },
    { text: 'Before the first lift, warm up for 5 to 10 minutes: a few minutes of easy cardio, then wake up your hips, back and shoulders.', from: 'ours' },
    { text: 'Finish with 5 to 10 minutes of easy movement and stretching.', from: 'ours' },
  ],
  shortOnTime: [
    { text: 'Shorter rests are fine in the first weeks, while the weights are still light.', from: 'source' },
    { text: 'Rest 1 to 2 minutes after the lighter ramp sets. Keep 3 to 5 minutes for the heavier sets and the top set.', from: 'source' },
    { text: "Do not skip day C's back-off set: it changes the program and can stall your progress.", from: 'source' },
    { text: "If you must cut a set, keep each lift's top set: it is the one that moves your weights up.", from: 'ours' },
    roughDayTip('does the first lift only. It counts as the session, and the lifts you skip keep their weights.'),
  ],
  kit: ['barbell_rack'],
  description:
    'Three barbell days a week: a medium day, a light day and a heavy day. Each lift ramps up through ' +
    'sets of five to one top set, and the top weight goes up a little every week you make it. The ' +
    "creator's own page is gone, so this follows two secondary write-ups.",
  spacing: 'Rest a day between sessions. A and B can run back to back if you need to.',
  rules: [
    'Each ramp set is 12.5% of the top weight below the next. Four-set ramps start at 62.5%.',
    'Make the top set of five on day A (day B for press and deadlift) and that lift goes up one step next week.',
    'Miss it and you repeat the same weight until you make it.',
    "The guide's own alternative to incline bench is overhead press, so press is used here.",
    'Steps are 2.5 kg for squat and deadlift and 1.25 kg for bench, row and press.',
    'You start three steps below your 5-rep best, so the old best comes back in week 4.',
  ],
  gaps: [
    'Five or more reps at a heavier weight than planned counts as a success, and the next step is taken from that weight.',
    'Any lighter top set, whatever the reps, is neither a success nor a miss, and neither is a heavier one that falls short of five reps. The target stays.',
    'Missing the heavy-day triple changes nothing. Only the top set on day A moves squat, bench and row.',
    "If day A's top set was missed, the heavy-day triple uses that same weight, not one step above it.",
    "The heavy-day triple is always at least one loadable jump above day A's weight, so small steps do not round away.",
    'After three misses in a row on one lift we offer to lower it by 20%. The source gives 20% only for starting too heavy; using it after three misses is our rule.',
    'After three weeks away we offer to restart at 90% of your weights. The source does not say what to do after time off.',
    'Assistance exercises are optional in the source and are left out of this version.',
  ],
  lifts: {
    squat: { name: 'Back Squat', aliases: [], muscleGroup: 'Quads', step: 2.5 },
    bench: { name: 'Bench Press', aliases: [], muscleGroup: 'Chest', step: 1.25 },
    row: {
      name: 'Barbell Row',
      aliases: ['Bent-Over Barbell Row'],
      muscleGroup: 'Back',
      step: 1.25,
    },
    press: {
      name: 'Overhead Press',
      aliases: ['Overhead Press (Barbell)'],
      muscleGroup: 'Shoulders',
      step: 1.25,
    },
    deadlift: { name: 'Deadlift', aliases: [], muscleGroup: 'Hamstrings', step: 2.5 },
  },
  licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null },
  startStepsBelowBest: 3,
  dropOffer: { afterMisses: 3, fraction: 0.2 },
  timeOff: { kind: 'offer-restart', afterDays: 21, fraction: 0.9 },
  sessions: [sessionA, sessionB, sessionC],
  optional: [],
}
