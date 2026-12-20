import type { ProgramDefinition, SessionDef } from '../format'
import { easyRoughDayTip } from './rough-day'

const TEST_NOTE = 'Do not start too fast: row it evenly, or start 1 to 2 seconds per 500 m slower and finish faster.'

const test = (key: string, week: number): SessionDef => ({
  key,
  name: `Week ${week}: 2,000 m test`,
  hard: true,
  week,
  slots: [{ kind: 'test', meters: 2000, label: 'test', note: TEST_NOTE }],
})

/** `count` equal pieces of `minutes`, with `restMin` rest after each but the last. */
const timed = (key: string, week: number, count: number, minutes: number, restMin: number): SessionDef => ({
  key,
  name: `Week ${week}: ${count} x ${minutes} min`,
  hard: true,
  week,
  slots: [
    {
      kind: 'pieces',
      pieces: Array.from({ length: count }, (_, i) => ({
        seconds: minutes * 60,
        restSec: i === count - 1 ? 0 : restMin * 60,
      })),
      note: '',
    },
  ],
})

const steady = (key: string, week: number, meters: number): SessionDef => ({
  key,
  name: `Week ${week}: ${meters.toLocaleString('en-GB')} m steady`,
  hard: false,
  week,
  slots: [{ kind: 'pieces', pieces: [{ meters, restSec: 0 }], note: 'At a consistent pace.' }],
})

/** [count, work minutes, rest minutes], or 'test'. */
type Day = 'test' | [number, number, number]

interface Week {
  d1: Day
  d2: Day
  d3: Day
  steady: number
}

const WEEKS_1_TO_8: Week[] = [
  { d1: 'test', d2: [4, 4, 2], d3: [6, 2, 1], steady: 5000 },
  { d1: [4, 4, 2], d2: [3, 6, 3], d3: [6, 2, 1], steady: 5000 },
  { d1: [5, 4, 2], d2: [3, 6, 3], d3: [8, 2, 1], steady: 6000 },
  { d1: [5, 4, 2], d2: [3, 6, 3], d3: [8, 2, 1], steady: 6000 },
  { d1: [6, 4, 2], d2: [4, 6, 3], d3: [10, 2, 1], steady: 8000 },
  { d1: [6, 4, 2], d2: [4, 6, 3], d3: [10, 2, 1], steady: 8000 },
  { d1: [6, 3, 2], d2: [4, 5, 3], d3: [12, 1, 1], steady: 10000 },
  { d1: [6, 2, 2], d2: [4, 4, 3], d3: 'test', steady: 10000 },
]

/** Weeks 9 to 12 are weeks 5 to 8 again, written out. */
const PLAN: Week[] = [...WEEKS_1_TO_8, ...WEEKS_1_TO_8.slice(4)]

const session = (key: string, week: number, day: Day): SessionDef =>
  day === 'test' ? test(key, week) : timed(key, week, ...day)

export const concept2TwoK12: ProgramDefinition = {
  key: 'concept2-2k-12-week',
  version: 1,
  name: 'Concept2 2k, 12 weeks',
  domain: 'rower',
  author: 'Concept2',
  sourceUrl: 'https://www.concept2.com/training/plans/2k-erg-test-12-week',
  level: 'intermediate',
  goals: ['fitness'],
  coreDaysPerWeek: 3,
  maxDaysPerWeek: 4,
  time: { warmUp: [5, 10], work: [7, 50], coolDown: [5, 5], session: [17, 65], weekHours: [1, 3.5] },
  estimated: ['work', 'coolDown'],
  beforeAndAfter: [
    { text: 'Warm up for 5 to 10 minutes: start easy, build to moderate, and add a few short, harder bursts near the end.', from: 'source' },
    { text: 'Take the full 10 minutes before a 2,000 m test.', from: 'ours' },
    { text: 'Row very easy for 5 minutes to cool down.', from: 'ours' },
  ],
  shortOnTime: [
    { text: 'The fourth workout each week is optional.', from: 'source' },
    { text: 'On a short day, warm up for 5 minutes rather than skip it, and row the whole workout.', from: 'ours' },
    easyRoughDayTip('15 easy minutes of rowing', 'session'),
  ],
  kit: ['rower'],
  description:
    'A 12-week plan that builds to a 2,000 m test: three sessions a week of intervals set by time, and an optional steady row. Weeks 9 to 12 repeat weeks 5 to 8. Each workout is paced off your average the last time you did it.',
  spacing: 'Three sessions a week, and a steady row on a fourth day if you want one.',
  rules: [
    'Warm up for 5 to 10 minutes, starting easy and building to moderate, with a few short harder bursts near the end.',
    'Rest between pieces is very easy rowing, not stopping.',
    'Keep the stroke rate between 24 and 34 strokes a minute.',
    'Aim at your average pace from the last time you did that workout. The same workout again: try to go faster. More pieces than last time: hold the same pace.',
    'The average pace of an interval session is the average of its work pieces, not the rests.',
    'In a 2,000 m test, do not start too fast: row it evenly, or start 1 to 2 seconds per 500 m slower and finish faster.',
    'Day 4 is optional, for those who want to row four times a week.',
  ],
  gaps: [
    'The "intermediate" tag is ours; the source names no level.',
    'The source gives no first pace. The first time at an interval workout you aim at your latest 2,000 m test pace. A steady row has no target the first time; your average sets it.',
    'All steady rows share one target, whatever their distance.',
    'A session marked not finished stays next and keeps its target. The source has no rule for missed or unfinished sessions.',
    "Day 4 belongs to its week: it is offered once that week's day 1 is done (week 1's from the start) until the next week's day 1 is done, and on a fourth picked day. It never moves the plan, but its average sets your steady target. The last week's day 4 is offered only before the last session.",
    "Weeks 9 to 12 are weeks 5 to 8 again, written out. Finishing week 12's test finishes the program.",
    'The source gives no rule for time away; nothing changes.',
  ],
  licence: {
    kind: 'personal',
    note: 'Concept2 plans are free to use for your own training. Not cleared for a public release.',
    attribution: null,
  },
  lifts: {},
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'none' },
  weeks: 12,
  extraByWeek: true,
  startRows: false,
  sessions: PLAN.flatMap((w, i) => [
    session(`w${i + 1}-d1`, i + 1, w.d1),
    session(`w${i + 1}-d2`, i + 1, w.d2),
    session(`w${i + 1}-d3`, i + 1, w.d3),
  ]),
  optional: PLAN.map((w, i) => steady(`w${i + 1}-steady`, i + 1, w.steady)),
}
