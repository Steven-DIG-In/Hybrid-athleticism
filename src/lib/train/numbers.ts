/** Rounding and number formats shared by the engine, the actions and the screens. */

export const round1 = (n: number) => Math.round(n * 10) / 10
export const round2 = (n: number) => Math.round(n * 100) / 100
export const round6 = (n: number) => Math.round(n * 1e6) / 1e6

/** 285, 82.5, 80: at most two decimals, no trailing zeros. */
export const num = (n: number) => String(Number(n.toFixed(2)))
/** 10000 -> "10,000 m". */
export const metres = (m: number) => `${m.toLocaleString('en-US')} m`
/** A run's distance: 4800 -> "4.8 km", 5000 -> "5 km"; under a kilometre, "400 m". */
export const runDistance = (m: number) => (m >= 1000 ? `${num(Math.round(m / 100) / 10)} km` : metres(m))
/** 336 -> "5:36", 3750 -> "1:02:30". Whole seconds. */
export function clock(sec: number): string {
  const total = Math.round(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
