import { describe, expect, it } from 'vitest'
import { monthDays, monthOf, shiftMonth } from '../month-grid'

const dates = (year: number, month: number) => monthDays(year, month).map(d => d.date)

describe('monthDays', () => {
    it('whole weeks from Monday to Sunday, with the days of the months around it', () => {
        const days = monthDays(2026, 11)
        expect(days).toHaveLength(35)
        expect(days[0]).toEqual({ key: 'prev-2026-11-30', date: '2026-11-30', inMonth: false })
        expect(days[1]).toEqual({ key: '2026-12-01', date: '2026-12-01', inMonth: true })
        expect(days[34]).toEqual({ key: 'next-2027-01-03', date: '2027-01-03', inMonth: false })
    })
    it('a month that fills its weeks has no other days', () => {
        expect(dates(2027, 1)).toEqual(Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, '0')}`))
    })
    it('every day once, across the clock changes', () => {
        for (const month of [2, 9]) expect(new Set(dates(2026, month)).size).toBe(dates(2026, month).length)
    })
})

describe('months', () => {
    it('the month of a date', () => {
        expect(monthOf('2026-12-17')).toEqual({ year: 2026, month: 11 })
        expect(monthOf('2027-01-01')).toEqual({ year: 2027, month: 0 })
    })
    it('next and previous go over the year end', () => {
        expect(shiftMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 })
        expect(shiftMonth({ year: 2027, month: 0 }, -1)).toEqual({ year: 2026, month: 11 })
        expect(shiftMonth({ year: 2026, month: 5 }, 1)).toEqual({ year: 2026, month: 6 })
    })
})
