export type StepLoading = { step: number; min: number }

/** Loading worked out from the plates he owns and the bar for each lift. */
export type PlateLoading = {
  kind: 'plates'
  /** perSide = how many of this plate go on one side at once. */
  plates: { kg: number; perSide: number }[]
  /** Bar weight by lift key; a lift not listed uses defaultBar. */
  bars: Record<string, number>
  defaultBar: number
}

export type Loading = StepLoading | PlateLoading

export function isPlates(loading: Loading): loading is PlateLoading {
  return 'kind' in loading && loading.kind === 'plates'
}

// Sums are kept in whole hundredths of a kg so 1.25 + 1.25 never drifts.
const cents = (kg: number) => Math.round(kg * 100)

function barFor(loading: PlateLoading, lift?: string): number {
  return (lift !== undefined ? loading.bars[lift] : undefined) ?? loading.defaultBar
}

// Plate loading objects are rebuilt for each request and never edited, so the totals can be kept
// beside them. The key is the bar, because lifts on one bar share their totals.
const totalsCache = new WeakMap<PlateLoading, Map<number, number[]>>()

/** Every total the bar can hold, ascending and unique: bar + 2 x each per-side subset sum. */
export function loadableTotals(loading: PlateLoading, lift?: string): number[] {
  const bar = cents(barFor(loading, lift))
  const kept = totalsCache.get(loading)?.get(bar)
  if (kept) return kept
  let sums = new Set<number>([0])
  for (const { kg, perSide } of loading.plates) {
    const c = cents(kg)
    if (c <= 0) continue
    for (let i = 0; i < perSide; i++) {
      const next = new Set(sums)
      for (const s of sums) next.add(s + c)
      sums = next
    }
  }
  const totals = [...sums]
    .map((s) => bar + 2 * s)
    .sort((a, b) => a - b)
    .map((c) => c / 100)
  const byBar = totalsCache.get(loading) ?? new Map<number, number[]>()
  byBar.set(bar, totals)
  totalsCache.set(loading, byBar)
  return totals
}

export function maxLoadable(loading: PlateLoading, lift?: string): number {
  const totals = loadableTotals(loading, lift)
  return totals[totals.length - 1]
}

/**
 * Step loading: nearest weight the bar can hold, ties going down, never under the bar.
 * The tie test allows for floating-point noise so an exact half-step goes down.
 * Plate loading: nearest total he can build, ties to the heavier, never under the
 * bar, and no higher than the heaviest.
 */
export function roundToLoadable(weight: number, loading: Loading, lift?: string): number {
  if (isPlates(loading)) {
    const totals = loadableTotals(loading, lift)
    let best = totals[0]
    for (const t of totals) {
      // <= so an exact tie settles on the heavier total
      if (Math.abs(t - weight) <= Math.abs(best - weight) + 1e-9) best = t
    }
    return best
  }
  const { step, min } = loading
  const units = weight / step
  const floor = Math.floor(units)
  const fraction = units - floor
  const EPS = 1e-9
  const rounded = fraction > 0.5 + EPS ? floor + 1 : floor
  return Math.max(min, rounded * step)
}

/** The smallest total strictly above the weight; at the top, the heaviest. */
export function nextLoadable(weight: number, loading: Loading, lift?: string): number {
  if (!isPlates(loading)) return roundToLoadable(weight, loading) + loading.step
  const totals = loadableTotals(loading, lift)
  return totals.find((t) => t > weight + 1e-9) ?? totals[totals.length - 1]
}

const fmt = (kg: number) => String(Number(kg.toFixed(2)))

/** The plates for one side, fewest first then largest first, e.g. "20 + 10 + 1.25 a side". */
export function platesText(total: number, loading: Loading, lift?: string): string | null {
  if (!isPlates(loading)) return null
  const perSideCents = cents((total - barFor(loading, lift)) / 2)
  if (perSideCents < 0) return null
  if (perSideCents === 0) return 'Empty bar'
  const kinds = loading.plates
    .filter((p) => p.kg > 0 && p.perSide > 0)
    .map((p) => ({ c: cents(p.kg), n: p.perSide }))
    .sort((a, b) => b.c - a.c)
  const best: { v: number[] | null } = { v: null }
  const walk = (i: number, left: number, picked: number[]) => {
    if (left === 0) {
      if (!best.v || picked.length < best.v.length) best.v = [...picked]
      return
    }
    if (i >= kinds.length || (best.v && picked.length >= best.v.length)) return
    const { c, n } = kinds[i]
    // try the most of the larger plate first so ties keep the larger plates
    for (let k = Math.min(n, Math.floor(left / c)); k >= 0; k--) {
      walk(i + 1, left - k * c, [...picked, ...Array<number>(k).fill(c)])
    }
  }
  walk(0, perSideCents, [])
  const found = best.v
  return found ? `${found.map((c) => fmt(c / 100)).join(' + ')} a side` : null
}

/** Smallest sensible jump for a weight box: both sides of the smallest plate in use. */
export function inputStep(loading: Loading): number {
  if (!isPlates(loading)) return loading.step
  const sizes = loading.plates.filter((p) => p.perSide >= 1 && p.kg > 0).map((p) => p.kg)
  return sizes.length ? 2 * Math.min(...sizes) : 2.5
}
