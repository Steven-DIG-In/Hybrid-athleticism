import type { Tip } from '../format'

/** The tip that says what Rough day does on a program. Its words are the app's, whatever the program. */
export const roughDayTip = (does: string): Tip => ({ text: `Rough day ${does}`, from: 'app' })

/** For a program of runs or rows: a short easy session, and the planned one still next. */
export const easyRoughDayTip = (minutes: string, next: 'session' | 'run'): Tip =>
  roughDayTip(`is ${minutes}, and the planned ${next} stays next.`)
