/**
 * What he owns: the kit list (shared with onboarding) and the bars and plates for loading.
 * Plain constants and types, so screens and actions may import it.
 */

export const EQUIPMENT_OPTIONS = [
    { id: 'barbell_rack', label: 'Barbell + Rack', desc: 'Squat rack, bench, barbell' },
    { id: 'dumbbells', label: 'Dumbbells', desc: 'Adjustable or fixed range' },
    { id: 'kettlebells', label: 'Kettlebells', desc: 'Flow and ballistic work' },
    { id: 'pull_up_bar', label: 'Pull-up Bar', desc: 'Doorway or wall-mounted' },
    { id: 'cables_machines', label: 'Cable / Machines', desc: 'Cable crossover, smith, etc.' },
    { id: 'assault_bike', label: 'Assault / Air Bike', desc: 'Echo bike, Rogue, etc.' },
    { id: 'rower', label: 'Rower', desc: 'Concept2 or equivalent' },
    { id: 'ski_erg', label: 'Ski Erg', desc: 'Upper body cardio machine' },
    { id: 'treadmill', label: 'Treadmill', desc: 'Running / incline walking' },
    { id: 'stationary_bike', label: 'Stationary Bike', desc: 'Spin bike or recumbent' },
    { id: 'swimming_pool', label: 'Pool (Lap)', desc: 'Indoor/outdoor lap pool' },
    { id: 'open_water', label: 'Open Water', desc: 'Lake, ocean, river swimming' },
    { id: 'ruck', label: 'Ruck / Weighted Vest', desc: 'Rucksack + weights' },
    { id: 'sled', label: 'Sled / Prowler', desc: 'Push/pull sled' },
    { id: 'battle_ropes', label: 'Battle Ropes', desc: 'Upper body conditioning' },
    { id: 'resistance_bands', label: 'Resistance Bands', desc: 'Light to heavy bands' },
]

export const BAR_OPTIONS = [10, 15, 20]
export const PLATE_OPTIONS = [1.25, 2.5, 5, 10, 15, 20, 25]

/** Bars ticked, plates owned (a count of single plates), and the bar each lift uses. */
export type Equipment = {
    bars: number[]
    plates: { kg: number; count: number }[]
    liftBars: Record<string, number>
}
