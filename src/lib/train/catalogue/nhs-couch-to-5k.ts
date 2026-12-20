import type { ProgramDefinition, SessionDef } from '../format'
import { easyRoughDayTip } from './rough-day'

type Block = { kind: 'run' | 'walk'; seconds: number; label?: string }

const run = (seconds: number): Block => ({ kind: 'run', seconds })
const walk = (seconds: number): Block => ({ kind: 'walk', seconds })

/** A run/walk session: a 5-minute warm-up walk, the blocks, then a 5-minute cool-down walk. */
const rw = (key: string, week: number, runNo: number, ...blocks: Block[]): SessionDef => ({
  key,
  name: `Week ${week}, run ${runNo}`,
  hard: false,
  week,
  slots: [
    {
      kind: 'run-walk',
      blocks: [{ ...walk(300), label: 'Warm-up walk' }, ...blocks, { ...walk(300), label: 'Cool-down walk' }],
    },
  ],
})

/** `n` rounds of run then walk, and a last run. */
const rounds = (n: number, runSec: number, walkSec: number): Block[] => [
  ...Array.from({ length: n }, () => [run(runSec), walk(walkSec)]).flat(),
  run(runSec),
]

/** The blocks of each run of a week, in order. Weeks 1 to 4 and 7 to 9 repeat one set three times. */
const same = (blocks: Block[]): Block[][] => [blocks, blocks, blocks]

const WEEKS: Block[][][] = [
  same(rounds(7, 60, 90)),
  same(rounds(5, 90, 120)),
  same([run(90), walk(90), run(180), walk(180), run(90), walk(90), run(180)]),
  same([run(180), walk(90), run(300), walk(150), run(180), walk(90), run(300)]),
  [
    [run(300), walk(180), run(300), walk(180), run(300)],
    [run(480), walk(300), run(480)],
    [run(1200)],
  ],
  [
    [run(300), walk(180), run(480), walk(180), run(300)],
    [run(600), walk(180), run(600)],
    [run(1500)],
  ],
  same([run(1500)]),
  same([run(1680)]),
  same([run(1800)]),
]

export const nhsCouchTo5k: ProgramDefinition = {
  key: 'nhs-couch-to-5k',
  version: 1,
  name: 'NHS Couch to 5K',
  domain: 'run',
  author: 'NHS',
  sourceUrl: 'https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/couch-to-5k-running-plan/',
  level: 'beginner',
  goals: ['fitness', 'endurance'],
  coreDaysPerWeek: 3,
  maxDaysPerWeek: 3,
  time: { warmUp: [5, 5], work: [15, 30], coolDown: [5, 5], session: [25, 40], weekHours: [1, 2] },
  estimated: [],
  beforeAndAfter: [
    { text: 'Every run starts with a 5-minute warm-up walk and ends with a 5-minute cool-down walk.', from: 'source' },
    { text: 'Before you start, take a few moments to stretch.', from: 'source' },
    { text: 'Stretch after the cool-down walk: it helps your muscles recover and may stop them feeling tight the next day.', from: 'source' },
    { text: 'Both walks are part of every run here, and are counted in its time.', from: 'app' },
  ],
  shortOnTime: [
    { text: 'It is fine to repeat any run or week.', from: 'source' },
    { text: 'You can always come back to the plan at any time.', from: 'source' },
    { text: 'Keep the warm-up and cool-down walks, even on a busy day: they are part of the run.', from: 'ours' },
    easyRoughDayTip('15 minutes of brisk walking', 'run'),
    { text: "Repeat this week, on your program's page, takes you back to the first run of the week.", from: 'app' },
  ],
  kit: [],
  description:
    'A 9-week plan from walking to running 30 minutes without stopping. Three runs a week of running and walking set by time, each with a 5-minute walk to warm up and to cool down.',
  spacing: 'Three runs a week, with a rest day between each.',
  rules: [
    'Each run starts with a 5-minute warm-up walk and ends with a 5-minute cool-down walk.',
    'Stretch before and after each run.',
    'Take a rest day between runs.',
    'If you need to, repeat any run or week.',
  ],
  gaps: [
    'A run marked not finished stays next, so you do it again. The source lets you repeat any run.',
    '"Repeat this week" goes back to the first run of the week you are in, or of the week you just finished.',
    'The plan sets no pace or distance. Log the distance if you want it.',
    'The source has no rule for time away: the plan carries on where you left it.',
  ],
  licence: {
    kind: 'open',
    note: 'Open Government Licence v3.0 (NHS website terms 3.4 and 3.6). It must not suggest NHS endorsement (3.11). The name "Couch-to-5K" is also a registered trademark of another company: check it before any public release.',
    attribution:
      'Contains public sector information licensed under the Open Government Licence v3.0. Based on the NHS Couch to 5K plan. Not endorsed by the NHS.',
  },
  lifts: {},
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'none' },
  weeks: 9,
  repeatWeek: true,
  startRows: false,
  sessions: WEEKS.flatMap((runs, w) =>
    runs.map((blocks, r) => rw(`w${w + 1}-r${r + 1}`, w + 1, r + 1, ...blocks))
  ),
  optional: [],
}
