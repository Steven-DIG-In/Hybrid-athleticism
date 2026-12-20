import type { ProgramDefinition } from '../../format'
import { FIXTURE_FACTS } from './facts'

/**
 * A made-up one-week run program shaped like a 5K plan: 400 m repeats with 400 m jog recoveries
 * and a race that needs two rest days before it. Used to prove recovery by distance, race pace
 * and rest before a race.
 */
export const raceRestProgram: ProgramDefinition = {
  key: 'race-rest-fixture',
  version: 1,
  name: 'Race Rest Fixture',
  domain: 'run',
  author: 'Test fixture',
  sourceUrl: 'https://example.com/race-rest',
  level: 'intermediate',
  goals: ['endurance'],
  coreDaysPerWeek: 3,
  maxDaysPerWeek: 5,
  ...FIXTURE_FACTS,
  kit: [],
  description: 'Repeats, an easy run and a 5K race.',
  spacing: 'Rest before the race.',
  rules: [],
  gaps: [],
  licence: { kind: 'unchecked', note: 'Not checked yet.', attribution: null },
  lifts: {},
  startStepsBelowBest: 0,
  dropOffer: null,
  timeOff: { kind: 'none' },
  weeks: 1,
  startRows: false,
  askTargetFiveK: true,
  sessions: [
    {
      key: 'reps',
      name: 'Repeats',
      hard: true,
      week: 1,
      slots: [
        {
          kind: 'pieces',
          showRacePace: true,
          note: '',
          pieces: [
            { meters: 400, restSec: 0, recoveryMeters: 400 },
            { meters: 400, restSec: 0, recoveryMeters: 400 },
            { meters: 400, restSec: 0, recoveryMeters: 400 },
            { meters: 400, restSec: 0, recoveryMeters: 400 },
            { meters: 400, restSec: 0 },
          ],
        },
      ],
    },
    {
      key: 'easy',
      name: 'Easy run',
      hard: false,
      week: 1,
      slots: [{ kind: 'pieces', pieces: [{ meters: 5000, restSec: 0 }], note: '' }],
    },
    {
      key: 'race',
      name: '5K race',
      hard: true,
      week: 1,
      restDaysBefore: 2,
      slots: [{ kind: 'test', meters: 5000, label: 'race', note: '' }],
    },
  ],
  optional: [],
}
