import type { GarminDailyRow } from '@/lib/garmin/types'
import type { WeekActivity } from '@/lib/garmin/text'

export type GarminDashboard = { lastOkAt: string | null; daily: GarminDailyRow[]; week: WeekActivity[] }
