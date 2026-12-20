import type { ProgramDefinition, SessionDef, Slot, Tip } from '../format'

/** Equal pieces with the same rest after each, none after the last. */
const equal = (count: number, meters: number, restSec: number) =>
  Array.from({ length: count }, (_, i) => ({ meters, restSec: i === count - 1 ? 0 : restSec }))

/** Rest of 1:30 for each 250 m just rowed, none after the last piece. */
const withRest = (pieces: number[]) =>
  pieces.map((meters, i) => ({
    meters,
    restSec: i === pieces.length - 1 ? 0 : (meters / 250) * 90,
  }))

const intervals = (key: string, name: string, reps: { meters: number; restSec: number }[]): SessionDef => ({
  key,
  name,
  hard: true,
  slots: [{ kind: 'intervals', reps }],
})

const ENDURANCE_KEYS = ['w1-endurance', 'w2-endurance', 'w3-endurance']

const HARD_DISTANCE_SLOT: Slot = {
  kind: 'distance',
  minMeters: 5000,
  maxMeters: null,
  strokeRate: null,
  slowerThanIntervals: null,
  note: 'Faster than steady. No set target.',
}

const STEADY_SLOT: Slot = {
  kind: 'distance',
  minMeters: 8000,
  maxMeters: 15000,
  strokeRate: [22, 25],
  slowerThanIntervals: { sessionKeys: ENDURANCE_KEYS, seconds: 10 },
  note: 'At least 10 seconds per 500 m slower than your endurance intervals.',
}

const PETE_BEFORE_AND_AFTER: Tip[] = [
  { text: 'The harder the session, the more you should warm up. Steady rows need no real warm-up.', from: 'source' },
  { text: 'Before endurance intervals, row 1 to 2 km at a steady pace. Before speed intervals, row 2 to 3 km with a few short, faster bursts.', from: 'source' },
  { text: 'Warm up properly, but do not tire yourself out doing it.', from: 'source' },
  { text: 'Before hard distance, row 1 to 2 km steady.', from: 'ours' },
  { text: 'Row easy for 5 minutes to cool down.', from: 'ours' },
]

const PETE_SHORT_ON_TIME: Tip[] = [
  { text: 'The speed and endurance interval sessions are the core of each week. The rest is as much distance as you have time for.', from: 'source' },
  { text: '8 to 15 km for a steady row is a guide, not a rule. Go longer when you have the time.', from: 'source' },
  { text: 'On a short day, shorten a steady row first and keep the interval sessions whole.', from: 'ours' },
  { text: 'Keep the full rest between interval pieces: your pace targets assume it.', from: 'ours' },
  { text: 'A steady row ended short still counts as done.', from: 'app' },
  { text: 'Rough day is 15 easy minutes of rowing, and the planned session stays next.', from: 'app' },
]

export const petePlan: ProgramDefinition = {
  key: 'pete-plan',
  version: 1,
  name: 'The Pete Plan',
  domain: 'rower',
  author: 'Pete',
  sourceUrl: 'https://thepeteplan.wordpress.com/the-pete-plan/',
  level: 'intermediate',
  goals: ['fitness', 'endurance'],
  coreDaysPerWeek: 2,
  maxDaysPerWeek: 6,
  time: { warmUp: [0, 15], work: [20, 75], coolDown: [5, 5], session: [30, 80], weekHours: [1.5, 7.5] },
  estimated: ['days', 'warmUp', 'work', 'coolDown'],
  beforeAndAfter: PETE_BEFORE_AND_AFTER,
  shortOnTime: PETE_SHORT_ON_TIME,
  kit: ['rower'],
  description:
    'A continuous three-week rowing cycle. Each week has one speed session and one endurance interval ' +
    'session, and you add as much steady or hard distance as you have time for. Every interval session ' +
    'is paced off your last time at it. Sessions can run over an hour once you add a warm-up.',
  spacing: 'Row easy or rest between the two interval sessions, and take one full rest day a week.',
  rules: [
    'First time at a session, hold a pace you know you can do and row the last piece as fast as you can.',
    "After that, row every piece but the last at last time's average, and the last piece flat out.",
    'The new average becomes the next target, whether it is faster or slower.',
    'Steady rowing is 22 to 25 strokes a minute and at least 10 seconds per 500 m slower than the endurance intervals.',
    'Hard distance is faster than steady, with no set target.',
    'Each full week away makes your targets 1 second per 500 m slower.',
  ],
  gaps: [
    'The "intermediate" tag is ours. The author also publishes a separate beginner plan and does not label this one.',
    "To pick the first pace you enter one to three rowed distances with times, at least one of 5 km or longer. We use the pace of the shortest one at least as long as the session's total work, or the longest one if none is. You can change the rows before starting.",
    'A week away means seven clear days with no session. Counting it that way is ours; the source does not define it.',
    'Optional sessions can be done any time, never move the queue, and count as training days. They also count as a session for time off, and hard distance counts as a hard day. The source does not say.',
  ],
  lifts: {},
  licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null },
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'slower', secondsPerWeek: 1 },
  sessions: [
    intervals('w1-speed', 'Week 1 speed: 8 x 500 m', equal(8, 500, 210)),
    intervals('w1-endurance', 'Week 1 endurance: 5 x 1,500 m', equal(5, 1500, 300)),
    intervals('w2-speed', 'Week 2 speed: pyramid', withRest([250, 500, 750, 1000, 750, 500, 250])),
    intervals('w2-endurance', 'Week 2 endurance: 4 x 2,000 m', equal(4, 2000, 300)),
    intervals('w3-speed', 'Week 3 speed: 4 x 1,000 m', equal(4, 1000, 300)),
    intervals('w3-endurance', 'Week 3 endurance: 3k, 2.5k, 2k', [
      { meters: 3000, restSec: 300 },
      { meters: 2500, restSec: 300 },
      { meters: 2000, restSec: 0 },
    ]),
  ],
  optional: [
    {
      key: 'hard-distance',
      name: 'Hard distance',
      hard: true,
      slots: [HARD_DISTANCE_SLOT],
    },
    {
      key: 'steady',
      name: 'Steady distance',
      hard: false,
      slots: [STEADY_SLOT],
    },
  ],
  extraSession: 'steady',
}

const v1Session = (key: string) => petePlan.sessions.find((s) => s.key === key)!

const distance = (key: string, name: string, hard: boolean, slot: Slot): SessionDef => ({
  key,
  name,
  hard,
  slots: [slot],
})

/** The source page's week: speed, steady, endurance, steady, hard distance, steady, then a rest day. */
const weekV2 = (n: number): SessionDef[] => [
  v1Session(`w${n}-speed`),
  distance(`w${n}-steady-a`, `Week ${n} steady`, false, STEADY_SLOT),
  v1Session(`w${n}-endurance`),
  distance(`w${n}-steady-b`, `Week ${n} steady`, false, STEADY_SLOT),
  distance(`w${n}-hard`, `Week ${n} hard distance`, true, HARD_DISTANCE_SLOT),
  distance(`w${n}-steady-c`, `Week ${n} steady`, false, STEADY_SLOT),
]

/** Version 2 runs the whole week as the page lays it out. Version 1 stays as published. */
export const petePlanV2: ProgramDefinition = {
  ...petePlan,
  version: 2,
  time: { warmUp: [0, 15], work: [20, 75], coolDown: [5, 5], session: [30, 80], weekHours: [4, 7] },
  estimated: ['warmUp', 'work', 'coolDown'],
  // No extra session: every picked day takes the next session in the queue.
  extraSession: undefined,
  coreDaysPerWeek: 6,
  maxDaysPerWeek: 6,
  description:
    'A continuous three-week rowing cycle of six sessions a week: a speed session, steady rowing, ' +
    'an endurance interval session, steady rowing, hard distance and steady rowing again, then one full ' +
    'rest day. Every interval session is paced off your last time at it. Sessions can run over an hour ' +
    'once you add a warm-up.',
  spacing: 'Six sessions a week with one full rest day. Row easy between the interval sessions.',
  gaps: [
    ...petePlan.gaps.slice(0, 3),
    'The page gives the order of the week but no rule for training fewer days. With fewer picked days the sessions keep their order and the cycle takes longer.',
    'A steady row ended short still counts as done; the page gives no rule.',
    'The extra steady row is optional: do it any time, it never moves the plan, and it counts as a training day and as a session for time off. The source does not say.',
  ],
  sessions: [1, 2, 3].flatMap(weekV2),
  optional: [distance('extra-steady', 'Extra steady row', false, STEADY_SLOT)],
}
