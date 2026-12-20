import type { Domain, Level } from '@/lib/train/format'
import { BAR_KG, defaultBar, normaliseEquipment, validateSettings, type TrainSettingsInput } from '@/lib/actions/train-programs.helpers'
import { CATALOGUE } from '@/lib/train/catalogue'
import { BAR_OPTIONS, PLATE_OPTIONS, type Equipment } from '@/lib/train/kit'
import { maxLoadable, type PlateLoading } from '@/lib/train/loading'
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

/** The Equipment section as it is being edited: bars ticked, plates owned by size, a bar for each lift. */
export type EquipmentForm = {
    bars: number[]
    counts: Record<number, number>
    liftBars: Record<string, number>
}

/** The ticked bars, smallest first. */
const sortedBars = (bars: number[]) => BAR_OPTIONS.filter(b => bars.includes(b))

/** The saved equipment, or a first guess: the 20 kg bar, no plates, every lift on 20. */
export function equipmentFormFrom(saved: Equipment | null, liftKeys: string[]): EquipmentForm {
    const counts = Object.fromEntries(PLATE_OPTIONS.map(kg => [kg, saved?.plates.find(p => p.kg === kg)?.count ?? 0]))
    const bars = saved ? sortedBars(saved.bars) : [BAR_KG]
    return {
        bars,
        counts,
        liftBars: Object.fromEntries(liftKeys.map(key => [key, saved?.liftBars[key] ?? BAR_KG])),
    }
}

/** Ticks or unticks a bar. The last bar stays ticked. */
export function toggleBar(form: EquipmentForm, bar: number): EquipmentForm {
    const has = form.bars.includes(bar)
    if (has && form.bars.length === 1) return form
    return { ...form, bars: sortedBars(has ? form.bars.filter(b => b !== bar) : [...form.bars, bar]) }
}

/** Display only: the server checks and settles the same thing again on save. */
export function buildEquipment(form: EquipmentForm, liftKeys: string[]): Equipment {
    return normaliseEquipment(
        {
            bars: sortedBars(form.bars),
            plates: PLATE_OPTIONS.filter(kg => form.counts[kg] > 0).map(kg => ({ kg, count: form.counts[kg] })),
            liftBars: form.liftBars,
        },
        liftKeys,
    )
}

/** Each lift with the name its program gives it. The first program that has the lift names it. */
export function liftChoices(form: EquipmentForm, liftKeys: string[]): { key: string; name: string; bar: number }[] {
    const fallback = defaultBar(form.bars)
    return liftKeys.map(key => ({
        key,
        name: CATALOGUE.find(def => def.lifts[key])?.lifts[key].name ?? key,
        // A lift on a bar he has just unticked shows the bar it would move to.
        bar: form.bars.includes(form.liftBars[key]) ? form.liftBars[key] : fallback,
    }))
}

export const ODD_COUNT_NOTE = 'One plate is spare: plates go on in pairs.'

export function oddCountNote(form: EquipmentForm): string | null {
    return PLATE_OPTIONS.some(kg => form.counts[kg] % 2 === 1) ? ODD_COUNT_NOTE : null
}

/** The heaviest total on the 20 kg bar if it is ticked, else on his heaviest bar. */
export function heaviestLine(form: EquipmentForm): string {
    const bar = defaultBar(form.bars)
    const loading: PlateLoading = {
        kind: 'plates',
        plates: PLATE_OPTIONS.map(kg => ({ kg, perSide: Math.floor(form.counts[kg] / 2) })),
        bars: {},
        defaultBar: bar,
    }
    return `The heaviest you can load: ${maxLoadable(loading)} kg on the ${bar} kg bar.`
}

/** The old step control is the fallback for anyone without saved equipment. */
export const showStepControl = (saved: Equipment | null) => saved === null

/**
 * What Save sends. A kit list that did not load (null) is left out, so the saved one stays.
 * With no equipment saved and the section never touched, equipment is left out too: sending the
 * untouched default would turn plate loading on with no plates.
 */
export function saveInput(
    settings: TrainSettingsInput,
    form: EquipmentForm,
    liftKeys: string[],
    kit: string[] | null,
    equipment: { saved: Equipment | null; touched: boolean },
): TrainSettingsInput & { kit?: string[] } {
    const send = equipment.saved !== null || equipment.touched
    return { ...settings, ...(send ? { equipment: buildEquipment(form, liftKeys) } : {}), ...(kit ? { kit } : {}) }
}
