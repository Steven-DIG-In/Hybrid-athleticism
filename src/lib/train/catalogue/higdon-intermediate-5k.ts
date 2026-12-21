import type { ProgramDefinition, SessionDef } from '../format'
import { easyRoughDayTip } from './rough-day'

const EASY_NOTE = 'At an easy pace: you should be able to talk with a training partner. Walk if you need to.'
const LONG_NOTE = 'At a comfortable pace, not worrying about speed or distance.'
const FAST_NOTE = 'Somewhat faster than on an easy day.'
const TEMPO_NOTE = 'A continuous run: start easy and build in the middle to near 10K race pace. Go by feel, not your watch.'
const REPEATS_NOTE =
  'Warm up: jog 1.6 to 3.2 km, stretch, and run a few 100 m sprints. Run each 400 m hard, faster than your race pace for the 5K, then jog or walk 400 m to recover.'
const RACE_NOTE = 'Run it as a race.'

type Kind = 'easy' | 'fast' | 'long'
const NOTES: Record<Kind, string> = { easy: EASY_NOTE, fast: FAST_NOTE, long: LONG_NOTE }

/** A run by distance, in km: 4.8 km is 4,800 m. */
const byDistance = (key: string, week: number, km: number, kind: Kind): SessionDef => ({
  key,
  name: `Week ${week}: ${km} km ${kind === 'long' ? 'long run' : kind}`,
  hard: kind === 'fast',
  week,
  slots: [{ kind: 'pieces', pieces: [{ meters: Math.round(km * 1000), restSec: 0 }], note: NOTES[kind] }],
})

/** `count` 400 m repeats with a 400 m jog or walk between. Race pace is shown when he gave a target. */
const repeats = (key: string, week: number, count: number): SessionDef => ({
  key,
  name: `Week ${week}: ${count} x 400 m`,
  hard: true,
  week,
  slots: [
    {
      kind: 'pieces',
      pieces: Array.from({ length: count }, (_, i) =>
        i === count - 1 ? { meters: 400, restSec: 0 } : { meters: 400, restSec: 0, recoveryMeters: 400 },
      ),
      note: REPEATS_NOTE,
      showRacePace: true,
    },
  ],
})

const tempo = (key: string, week: number, minutes: number): SessionDef => ({
  key,
  name: `Week ${week}: ${minutes} min tempo`,
  hard: true,
  week,
  slots: [{ kind: 'pieces', pieces: [{ seconds: minutes * 60, restSec: 0 }], note: TEMPO_NOTE }],
})

/** The 5K test or race: it needs two clear days after the run before it. */
const fiveK = (key: string, week: number, label: 'test' | 'race'): SessionDef => ({
  key,
  name: `Week ${week}: 5K ${label}`,
  hard: true,
  week,
  restDaysBefore: 2,
  slots: [{ kind: 'test', meters: 5000, label, note: RACE_NOTE }],
})

/** What each week holds. `easyB` and `sat` are in km; `sat` is a 5K test or race where it says so. */
interface Week {
  speed: { repeats: number } | { tempo: number }
  easyB: number
  sat: { km: number; kind: Kind } | 'test' | 'race'
  long?: number
}

const WEEKS: Week[] = [
  { speed: { repeats: 5 }, easyB: 4.8, sat: { km: 4.8, kind: 'easy' }, long: 8.1 },
  { speed: { tempo: 30 }, easyB: 4.8, sat: { km: 4.8, kind: 'fast' }, long: 8.1 },
  { speed: { repeats: 6 }, easyB: 4.8, sat: { km: 6.4, kind: 'easy' }, long: 9.7 },
  { speed: { tempo: 35 }, easyB: 4.8, sat: 'test' },
  { speed: { repeats: 7 }, easyB: 4.8, sat: { km: 6.4, kind: 'fast' }, long: 9.7 },
  { speed: { tempo: 40 }, easyB: 4.8, sat: { km: 8.1, kind: 'easy' }, long: 11.3 },
  { speed: { repeats: 8 }, easyB: 4.8, sat: { km: 8.1, kind: 'fast' }, long: 11.3 },
  { speed: { tempo: 30 }, easyB: 3.2, sat: 'race' },
]

const weekSessions = (w: Week, i: number): SessionDef[] => {
  const n = i + 1
  const sat =
    w.sat === 'test' ? fiveK(`w${n}-test`, n, 'test')
    : w.sat === 'race' ? fiveK(`w${n}-race`, n, 'race')
    : byDistance(`w${n}-sat`, n, w.sat.km, w.sat.kind)
  return [
    byDistance(`w${n}-easy-a`, n, 4.8, 'easy'),
    'repeats' in w.speed ? repeats(`w${n}-speed`, n, w.speed.repeats) : tempo(`w${n}-speed`, n, w.speed.tempo),
    byDistance(`w${n}-easy-b`, n, w.easyB, 'easy'),
    sat,
    ...(w.long === undefined ? [] : [byDistance(`w${n}-long`, n, w.long, 'long')]),
  ]
}

export const higdonIntermediate5k: ProgramDefinition = {
  key: 'higdon-intermediate-5k',
  version: 1,
  name: 'Hal Higdon Intermediate 5K',
  domain: 'run',
  author: 'Hal Higdon',
  sourceUrl: 'https://www.halhigdon.com/training-programs/5k-training/intermediate-5k/',
  level: 'intermediate',
  goals: ['fitness', 'endurance'],
  coreDaysPerWeek: 5,
  maxDaysPerWeek: 5,
  time: { warmUp: [0, 25], work: [19, 79], coolDown: [5, 10], session: [25, 85], weekHours: [2, 5] },
  estimated: ['warmUp', 'work', 'coolDown'],
  beforeAndAfter: [
    { text: 'Before the 400 m repeats, warm up: jog 1.6 to 3.2 km, stretch, and run a few 100 m sprints. Cool down afterwards with a short jog.', from: 'source' },
    { text: 'A tempo run has its own warm-up and cool-down: it starts with 5 to 10 minutes of easy running and ends with 5 to 10 minutes easy.', from: 'source' },
    { text: 'Stretching is an important part of any training program.', from: 'source' },
    { text: 'On easy and long runs, start slowly for the first few minutes. Afterwards, walk for 5 minutes and stretch.', from: 'ours' },
    { text: 'Before the 5K test and the race, jog easy for 10 to 15 minutes and run a few short, faster strides.', from: 'ours' },
  ],
  shortOnTime: [
    { text: 'On easy days, cover the distance suggested, or about that distance. Do not worry about how fast.', from: 'source' },
    { text: 'Strength and stretching workouts can go on whatever day suits you.', from: 'source' },
    { text: 'If you must cut, shorten an easy run. Keep the 400 m repeats, the tempo runs, the long run, the test and the race whole.', from: 'ours' },
    { text: 'Keep the warm-up before the 400 m repeats: they are run hard.', from: 'ours' },
    easyRoughDayTip('15 easy minutes of running', 'run'),
  ],
  kit: [],
  description:
    'An 8-week plan for a faster 5K, after Couch to 5K. Five runs a week: easy runs, 400 m repeats and tempo runs on alternate weeks, a fast or easy run on the weekend and a long run. A 5K test ends week 4 and the 5K race ends week 8.',
  spacing: 'Five runs a week. Weeks 4 and 8 have four, because the 5K test and the 5K race wait for two clear days.',
  rules: [
    'When the schedule says run, run at an easy pace: you should be able to talk.',
    'Long runs are at a comfortable pace, not worrying about speed or distance.',
    'On "fast" days, go somewhat faster than on an easy day.',
    'Tempo runs build to near 10K race pace in the middle; go by feel.',
    '400 m repeats are faster than your race pace for the 5K, with a 400 m jog or walk between.',
    'Do not be afraid to stop to walk, or to drink.',
    'Week 4 ends with a 5K test race; week 8 is a lighter week before the 5K race.',
  ],
  gaps: [
    'Entry level from the source: you have raced a 5K and run 3 to 4 days and 15 to 20 miles a week.',
    'The source rests on Monday and Friday, and on the Saturday of weeks 4 and 8. Here the test and the race wait at least two clear days after the run before them; otherwise the runs take your picked days in order.',
    'A run you stop early still counts and the plan moves on. A test or race you stop stays next, and an unfinished race does not end the program.',
    'A target 5K time, if you give one, only turns "race pace for the 5K" into a number on the 400 m repeats. Every other run is by feel, as the source sets it.',
    "Distances come from the source's kilometre version.",
    'The source has no rule for missed runs or time away; nothing changes.',
  ],
  licence: {
    kind: 'reserved',
    note: '© Hal Higdon, LLC. All rights reserved. For personal use; ask Hal Higdon, LLC before any public release.',
    attribution: null,
  },
  lifts: {},
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'none' },
  weeks: 8,
  startRows: false,
  askTargetFiveK: true,
  sessions: WEEKS.flatMap(weekSessions),
  optional: [],
}
