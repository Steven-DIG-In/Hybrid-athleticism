import type { ProgramDefinition, SessionDef } from '../../format'
import { FIXTURE_FACTS } from './facts'

const pieces = (key: string, week: number, n: number, seconds: number): SessionDef => ({
  key,
  name: `Week ${week} pieces`,
  hard: true,
  week,
  slots: [
    {
      kind: 'pieces',
      pieces: Array.from({ length: n }, (_, i) => ({ seconds, restSec: i === n - 1 ? 0 : 120 })),
      note: '',
    },
  ],
})

const test = (key: string, week: number): SessionDef => ({
  key,
  name: `Week ${week} test`,
  hard: true,
  week,
  slots: [{ kind: 'test', meters: 2000, label: 'test', note: '' }],
})

/** A made-up two-week timed rowing program, used to prove the format can end and hold tests. */
export const timedRowerProgram: ProgramDefinition = {
  key: 'timed-rower',
  version: 1,
  name: 'Timed Rower',
  domain: 'rower',
  author: 'Test fixture',
  sourceUrl: 'https://example.com/timed-rower',
  level: 'intermediate',
  goals: ['endurance'],
  coreDaysPerWeek: 2,
  maxDaysPerWeek: 3,
  ...FIXTURE_FACTS,
  kit: ['rower'],
  description: 'Two weeks of timed pieces with a 2000 m test at each end.',
  spacing: 'Rest a day between sessions.',
  rules: [],
  gaps: [],
  licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null },
  lifts: {},
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'none' },
  weeks: 2,
  extraByWeek: true,
  startRows: false,
  sessions: [test('w1-test', 1), pieces('w1-a', 1, 4, 240), pieces('w2-a', 2, 5, 240), test('w2-test', 2)],
  optional: [
    {
      key: 'w1-steady',
      name: 'Week 1 steady',
      hard: false,
      week: 1,
      slots: [{ kind: 'pieces', pieces: [{ meters: 5000, restSec: 0 }], note: '' }],
    },
    {
      key: 'w2-steady',
      name: 'Week 2 steady',
      hard: false,
      week: 2,
      slots: [{ kind: 'pieces', pieces: [{ seconds: 1800, restSec: 0 }], note: '' }],
    },
  ],
}
