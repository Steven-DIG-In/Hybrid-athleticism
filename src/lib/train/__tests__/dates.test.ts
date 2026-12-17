import { describe, expect, it } from 'vitest'
import { addDays, isoWeekday, mondayOf } from '../dates'

describe('isoWeekday', () => {
  it.each([
    ['2026-12-14', 1],
    ['2026-12-17', 4],
    ['2026-12-20', 7],
    // Across a year end.
    ['2026-12-31', 4],
    ['2027-01-01', 5],
    // Around both clock changes in Europe, and a leap day.
    ['2026-03-28', 6],
    ['2026-03-29', 7],
    ['2026-03-30', 1],
    ['2026-10-25', 7],
    ['2026-10-26', 1],
    ['2028-02-29', 2],
  ])('%s is %i', (date, weekday) => {
    expect(isoWeekday(date)).toBe(weekday)
  })
  it('refuses a date that is not real', () => {
    expect(() => isoWeekday('2026-02-30')).toThrow('invalid date')
  })
})

describe('mondayOf', () => {
  it.each([
    ['a Monday is its own', '2026-12-14', '2026-12-14'],
    ['a Sunday belongs to the Monday before it', '2026-12-20', '2026-12-14'],
    ['across a year end', '2027-01-03', '2026-12-28'],
    ['the spring clock change', '2026-03-29', '2026-03-23'],
    ['the day after it', '2026-03-30', '2026-03-30'],
    ['the autumn clock change', '2026-10-25', '2026-10-19'],
  ])('%s', (_, date, monday) => {
    expect(mondayOf(date)).toBe(monday)
  })
  it('is the same for all seven days of a week', () => {
    const week = Array.from({ length: 7 }, (_, i) => mondayOf(addDays('2026-12-28', i)))
    expect(new Set(week)).toEqual(new Set(['2026-12-28']))
  })
})
