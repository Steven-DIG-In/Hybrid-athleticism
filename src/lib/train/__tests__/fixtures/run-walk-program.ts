import type { ProgramDefinition, SessionDef } from '../../format'
import { FIXTURE_FACTS } from './facts'

type Block = { kind: 'run' | 'walk'; seconds: number; label?: string }

const runWalk = (key: string, week: number, blocks: Block[], hard = false): SessionDef => ({
  key,
  name: `Week ${week} ${key}`,
  hard,
  week,
  slots: [{ kind: 'run-walk', blocks }],
})

const warm: Block = { kind: 'walk', seconds: 300, label: 'Warm-up' }
const cool: Block = { kind: 'walk', seconds: 300, label: 'Cool-down' }

/** Week 1: warm-up, seven run/walk pairs, one more run, cool-down. 28:30 in all. */
export const WEEK_1_BLOCKS: Block[] = [
  warm,
  ...Array.from({ length: 7 }, () => [
    { kind: 'run' as const, seconds: 60 },
    { kind: 'walk' as const, seconds: 90 },
  ]).flat(),
  { kind: 'run', seconds: 60 },
  cool,
]

export const RUN_3_BLOCKS: Block[] = [warm, { kind: 'run', seconds: 1200 }, cool]

/** A made-up three-week run/walk program that ends in a 5K test, used to prove the format. */
export const runWalkProgram: ProgramDefinition = {
  key: 'run-walk-fixture',
  version: 1,
  name: 'Run Walk Fixture',
  domain: 'run',
  author: 'Test fixture',
  sourceUrl: 'https://example.com/run-walk',
  level: 'beginner',
  goals: ['fitness'],
  coreDaysPerWeek: 3,
  maxDaysPerWeek: 4,
  ...FIXTURE_FACTS,
  kit: [],
  description: 'Three weeks of run and walk, then a 5K.',
  spacing: 'Rest a day between runs.',
  rules: [],
  gaps: [],
  licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null },
  lifts: {},
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'none' },
  weeks: 3,
  extraByWeek: true,
  startRows: false,
  sessions: [
    runWalk('w1-a', 1, WEEK_1_BLOCKS),
    runWalk('w2-a', 2, WEEK_1_BLOCKS),
    runWalk('w3-a', 3, RUN_3_BLOCKS),
    {
      key: 'w3-test',
      name: 'Week 3 test',
      hard: true,
      week: 3,
      slots: [{ kind: 'test', meters: 5000, label: 'test', note: '' }],
    },
  ],
  optional: [
    runWalk('w1-extra', 1, WEEK_1_BLOCKS),
    {
      key: 'w1-easy',
      name: 'Week 1 easy run',
      hard: false,
      week: 1,
      slots: [{ kind: 'pieces', pieces: [{ meters: 3000, restSec: 0 }], note: '' }],
    },
    {
      key: 'w1-tempo',
      name: 'Week 1 tempo',
      hard: true,
      week: 1,
      slots: [{ kind: 'pieces', pieces: [{ seconds: 1200, restSec: 0 }], note: '' }],
    },
    {
      key: 'w1-reps',
      name: 'Week 1 reps',
      hard: true,
      week: 1,
      slots: [
        {
          kind: 'pieces',
          pieces: [
            { seconds: 120, restSec: 60 },
            { seconds: 120, restSec: 60 },
            { seconds: 120, restSec: 0 },
          ],
          note: '',
        },
      ],
    },
  ],
}
