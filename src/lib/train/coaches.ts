import type { Domain, Goal, Level, ProgramDefinition } from './format'

export type Athlete = {
  levels: Record<Domain, Level>
  goals: Goal[]
  daysPerWeek: number
  sessionMinutes: number
  kit: string[]
  history: { programKey: string; status: 'finished' | 'stopped' }[]
}

export type Recommendation = {
  programKey: string
  verdict: 'recommended' | 'fits' | 'not-now'
  reasons: string[]
}

export const COACHES: Record<Domain, { name: string; intro: string }> = {
  strength: {
    name: 'Strength coach',
    intro: 'Builds strength with proven barbell programs.',
  },
  rower: {
    name: 'Rowing coach',
    intro: 'Builds fitness on the rower, one session at a time.',
  },
  run: {
    name: 'Running coach',
    intro: 'Builds running fitness, one run at a time.',
  },
}

const MAX_RECOMMENDED = 3

const KIT_LABELS: Record<string, string> = {
  barbell_rack: 'barbell and rack',
  rower: 'rower',
  kettlebells: 'kettlebells',
  pull_up_bar: 'pull-up bar',
  assault_bike: 'assault bike',
  open_water: 'open water',
  resistance_bands: 'resistance bands',
  ruck: 'ruck',
}
/** Kit that reads without "a" or "an" in "Needs ...". */
const NO_ARTICLE = new Set(['kettlebells', 'resistance_bands', 'open_water'])

const LEVEL_PLURAL: Record<Level, string> = {
  beginner: 'beginners',
  intermediate: 'intermediates',
  advanced: 'advanced athletes',
}

const kitLabel = (key: string) => KIT_LABELS[key] ?? key.replace(/_/g, ' ')

const withArticle = (key: string) => {
  const label = kitLabel(key)
  if (NO_ARTICLE.has(key)) return label
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`
}

/** "a", "a and b", "a, b and c". */
function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function reasonsFor(
  p: ProgramDefinition,
  a: Athlete,
  level: Level
): { reasons: string[]; passes: boolean; score: number } {
  const reasons: string[] = []
  const failed: string[] = []
  let score = 0

  const levelOk = p.level === level
  const note = (ok: boolean, text: string) => (ok ? reasons : failed).push(text)
  note(
    levelOk,
    levelOk
      ? `Built for ${LEVEL_PLURAL[p.level]}.`
      : `Built for ${LEVEL_PLURAL[p.level]}, and you are set to ${level}.`
  )

  const missing = p.kit.filter((k) => !a.kit.includes(k))
  const kitOk = missing.length === 0
  if (!kitOk) failed.push(`Needs ${joinList(missing.map(withArticle))}.`)
  else if (p.kit.length > 0) reasons.push(`You have the kit: ${joinList(p.kit.map(kitLabel))}.`)

  const daysOk = p.coreDaysPerWeek <= a.daysPerWeek
  const need = `${p.coreDaysPerWeek} ${p.coreDaysPerWeek === 1 ? 'day' : 'days'} a week`
  note(
    daysOk,
    daysOk ? `Needs ${need}, which fits in your ${a.daysPerWeek}.` : `Needs ${need}, and you have ${a.daysPerWeek}.`
  )

  const shared = a.goals.filter((g) => p.goals.includes(g))
  if (shared.length > 0) {
    reasons.push(`Fits your goals: ${joinList(shared)}.`)
    score += 2 * shared.length
  }

  if (p.maxDaysPerWeek >= a.daysPerWeek) score += 1

  if (p.time.session[1] <= a.sessionMinutes) {
    reasons.push(`Fits your ${a.sessionMinutes}-minute sessions.`)
    score += 1
  } else {
    reasons.push(`Sessions can run past your ${a.sessionMinutes} minutes.`)
  }

  const finished = a.history.some((h) => h.programKey === p.key && h.status === 'finished')
  const stopped = a.history.some((h) => h.programKey === p.key && h.status === 'stopped')
  if (finished) {
    reasons.push('You have finished this one before.')
    score += 1
  } else if (stopped) {
    reasons.push('You stopped this one before.')
    score -= 2
  }

  // Checks that failed come first, so a short list on a shelf shows why it is not a fit.
  return { reasons: [...failed, ...reasons], passes: levelOk && kitOk && daysOk, score }
}

/**
 * Scores every program of one domain and returns all of them: the top three
 * that pass the hard checks are recommended, the rest of those fit, and the
 * others are not a fit right now.
 */
export function recommend(
  domain: Domain,
  athlete: Athlete,
  catalogue: ProgramDefinition[]
): Recommendation[] {
  const level = athlete.levels[domain]
  const rows = catalogue
    .filter((p) => p.domain === domain)
    .map((p) => ({ p, ...reasonsFor(p, athlete, level) }))

  const byName = (x: { p: ProgramDefinition }, y: { p: ProgramDefinition }) =>
    x.p.name.localeCompare(y.p.name)
  const passing = rows.filter((r) => r.passes).sort((x, y) => y.score - x.score || byName(x, y))
  const failing = rows.filter((r) => !r.passes).sort(byName)

  const toRec = (verdict: Recommendation['verdict']) => (r: (typeof rows)[number]) => ({
    programKey: r.p.key,
    verdict,
    reasons: r.reasons,
  })
  return [
    ...passing.slice(0, MAX_RECOMMENDED).map(toRec('recommended')),
    ...passing.slice(MAX_RECOMMENDED).map(toRec('fits')),
    ...failing.map(toRec('not-now')),
  ]
}

const DEFAULT_GOALS: Goal[] = ['strength', 'fitness']

export function goalsFromProfile(archetype: string | null): Goal[] {
  switch (archetype) {
    case 'strength_focus':
      return ['strength']
    case 'endurance_focus':
      return ['endurance']
    case 'conditioning_focus':
      return ['fitness']
    default: // hybrid_fitness, longevity, null and anything new
      return [...DEFAULT_GOALS]
  }
}
