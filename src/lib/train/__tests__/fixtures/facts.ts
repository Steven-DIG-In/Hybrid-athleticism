import type { ProgramDefinition } from '../../format'

/** Time facts and tips for the made-up fixture programs. */
export const FIXTURE_FACTS = {
  time: { warmUp: [5, 5], work: [30, 40], coolDown: [5, 5], session: [40, 50], weekHours: [1.5, 3.5] },
  estimated: [],
  beforeAndAfter: [{ text: 'Warm up first.', from: 'ours' }],
  shortOnTime: [{ text: 'Keep it short.', from: 'ours' }],
} satisfies Pick<ProgramDefinition, 'time' | 'estimated' | 'beforeAndAfter' | 'shortOnTime'>
