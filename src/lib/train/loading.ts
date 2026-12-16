export type Loading = { step: number; min: number }

/**
 * Nearest weight the bar can hold, ties going down, never under the bar.
 * The tie test allows for floating-point noise so an exact half-step goes down.
 */
export function roundToLoadable(weight: number, loading: Loading): number {
  const { step, min } = loading
  const units = weight / step
  const floor = Math.floor(units)
  const fraction = units - floor
  const EPS = 1e-9
  const rounded = fraction > 0.5 + EPS ? floor + 1 : floor
  return Math.max(min, rounded * step)
}
