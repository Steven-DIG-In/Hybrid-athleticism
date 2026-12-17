/** The dates of a month's calendar, Monday first. */

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']
export const DAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** `month` counts from 0, as Date does. */
export type Month = { year: number; month: number }
export type MonthDay = { key: string; date: string; inMonth: boolean }

export function monthOf(date: string): Month {
    const [year, month] = date.split('-').map(Number)
    return { year, month: month - 1 }
}

export function shiftMonth({ year, month }: Month, by: 1 | -1): Month {
    const shifted = new Date(year, month + by, 1)
    return { year: shifted.getFullYear(), month: shifted.getMonth() }
}

/** Format a local Date as YYYY-MM-DD without UTC conversion (avoids DST bugs). */
export function toLocalDateStr(d: Date): string {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

export function monthDays(year: number, month: number): MonthDay[] {
    const firstDay = new Date(year, month, 1)
    const lastDay = new Date(year, month + 1, 0)
    const startDow = (firstDay.getDay() + 6) % 7
    const daysInMonth = lastDay.getDate()

    const dates: MonthDay[] = []

    for (let i = startDow - 1; i >= 0; i--) {
        const dateStr = toLocalDateStr(new Date(year, month, -i))
        dates.push({ key: `prev-${dateStr}`, date: dateStr, inMonth: false })
    }

    for (let i = 1; i <= daysInMonth; i++) {
        const dateStr = toLocalDateStr(new Date(year, month, i))
        dates.push({ key: dateStr, date: dateStr, inMonth: true })
    }

    const remainder = dates.length % 7
    if (remainder > 0) {
        for (let i = 1; i <= 7 - remainder; i++) {
            const dateStr = toLocalDateStr(new Date(year, month + 1, i))
            dates.push({ key: `next-${dateStr}`, date: dateStr, inMonth: false })
        }
    }

    return dates
}
