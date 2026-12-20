import type { Domain, Level } from '@/lib/train/format'
import { validateSettings, type TrainSettingsInput } from '@/lib/actions/train-programs.helpers'
import { parseDecimal } from './start-form.state'

/** The jumps most plates allow. Anything else can be typed. */
export const STEP_CHOICES = [1.25, 2.5, 5]

type SettingsFields = { days: number; levels: Record<Domain, Level>; stepText: string }

/** Parses the form; the limits come from validateSettings, so they live in one place. */
export function buildSettings(f: SettingsFields): { settings: TrainSettingsInput } | { error: string } {
    const step = parseDecimal(f.stepText)
    const settings: TrainSettingsInput = {
        daysPerWeek: f.days,
        levels: { ...f.levels },
        weightStepKg: step ?? Number.NaN,
    }
    const error = validateSettings(settings)
    return error ? { error } : { settings }
}
