/** Calendar dates as `YYYY-MM-DD`, counted in UTC so clock changes cannot shift a day. */

const DAY_MS = 86_400_000

/** Milliseconds at UTC midnight of a real date, or null for anything else. */
function parseDay(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const ms = Date.UTC(y, m - 1, d)
  const back = new Date(ms)
  const real = back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d
  return real ? ms : null
}

export const isRealDate = (value: string): boolean => parseDay(value) !== null

/** As parseDay, but throws on anything that is not a real date. */
export function utcDay(date: string): number {
  const ms = parseDay(date)
  if (ms === null) throw new Error(`invalid date "${date}": expected a real YYYY-MM-DD`)
  return ms
}

export const addDays = (date: string, days: number): string =>
  new Date(utcDay(date) + days * DAY_MS).toISOString().slice(0, 10)

/** 1 (Monday) to 7 (Sunday). */
export const isoWeekday = (date: string): number => new Date(utcDay(date)).getUTCDay() || 7

/** The Monday of the week a date is in. */
export const mondayOf = (date: string): string => addDays(date, 1 - isoWeekday(date))

/** Whole days from `from` to `to`. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((utcDay(to) - utcDay(from)) / DAY_MS)
