import { describe, it, expect } from 'vitest'
import {
    buildEquipment,
    buildSettings,
    equipmentFormFrom,
    heaviestLine,
    saveInput,
    liftChoices,
    oddCountNote,
    showStepControl,
    STEP_CHOICES,
    toggleBar,
} from '../settings-form.state'

const base = { days: 4, levels: { strength: 'intermediate', rower: 'beginner', run: 'intermediate' } as const, stepText: '2.5' }

describe('buildSettings', () => {
    it('builds settings from the form', () => {
        expect(buildSettings(base)).toEqual({
            settings: { daysPerWeek: 4, levels: { strength: 'intermediate', rower: 'beginner', run: 'intermediate' }, weightStepKg: 2.5 },
        })
    })
    it('accepts a comma in the step', () => {
        expect(buildSettings({ ...base, stepText: '1,25' })).toMatchObject({ settings: { weightStepKg: 1.25 } })
    })
    it('refuses a step that is not a number, with the server sentence', () => {
        expect(buildSettings({ ...base, stepText: 'big' })).toEqual({ error: 'The weight step must be between 0.5 and 10 kg.' })
        expect(buildSettings({ ...base, stepText: '50' })).toEqual({ error: 'The weight step must be between 0.5 and 10 kg.' })
    })
    it('offers 1.25, 2.5 and 5', () => {
        expect(STEP_CHOICES).toEqual([1.25, 2.5, 5])
    })
})

const KEYS = ['squat', 'bench', 'row', 'press', 'deadlift']
const saved = {
    bars: [15, 20],
    plates: [{ kg: 1.25, count: 4 }, { kg: 5, count: 2 }, { kg: 10, count: 2 }],
    liftBars: { squat: 20, bench: 15, row: 20, press: 15, deadlift: 20 },
}

describe('the equipment form', () => {
    it('starts from the saved equipment', () => {
        const form = equipmentFormFrom(saved, KEYS)
        expect(form.bars).toEqual([15, 20])
        expect(form.counts[1.25]).toBe(4)
        expect(form.counts[2.5]).toBe(0)
        expect(form.liftBars.bench).toBe(15)
    })
    it('with nothing saved starts on the 20 kg bar, no plates, every lift on 20', () => {
        const form = equipmentFormFrom(null, KEYS)
        expect(form.bars).toEqual([20])
        expect(Object.values(form.counts).every(c => c === 0)).toBe(true)
        expect(form.liftBars).toEqual({ squat: 20, bench: 20, row: 20, press: 20, deadlift: 20 })
    })
    it('builds Equipment: plates he has, sorted bars, a bar for every lift', () => {
        const form = equipmentFormFrom(saved, KEYS)
        expect(buildEquipment(form, KEYS)).toEqual(saved)
    })
    it('leaves out sizes with no plates', () => {
        const form = equipmentFormFrom(null, KEYS)
        expect(buildEquipment(form, KEYS).plates).toEqual([])
    })
    it('unticking a bar moves its lifts to the heaviest bar left', () => {
        const form = toggleBar(equipmentFormFrom(saved, KEYS), 15)
        expect(form.bars).toEqual([20])
        expect(buildEquipment(form, KEYS).liftBars.bench).toBe(20)
    })
    it('keeps at least one bar', () => {
        const form = toggleBar(equipmentFormFrom(null, KEYS), 20)
        expect(form.bars).toEqual([20])
    })
    it('ticking a bar adds it in order', () => {
        expect(toggleBar(equipmentFormFrom(null, KEYS), 10).bars).toEqual([10, 20])
    })
    it('offers only the ticked bars for each lift', () => {
        expect(liftChoices(equipmentFormFrom(saved, KEYS), KEYS).map(l => l.key)).toEqual(KEYS)
        expect(liftChoices(equipmentFormFrom(saved, KEYS), KEYS)[0].name).toBe('Back Squat')
    })
})

describe('the notes under the form', () => {
    it('says one plate is spare when any count is odd', () => {
        const form = equipmentFormFrom(saved, KEYS)
        expect(oddCountNote(form)).toBeNull()
        expect(oddCountNote({ ...form, counts: { ...form.counts, 5: 3 } })).toBe('One plate is spare: plates go on in pairs.')
    })
    it('gives the heaviest on the 20 kg bar when it is ticked', () => {
        // a side: 2 x 1.25 + 1 x 5 + 1 x 10 = 17.5, so 20 + 35
        expect(heaviestLine(equipmentFormFrom(saved, KEYS))).toBe('The heaviest you can load: 55 kg on the 20 kg bar.')
    })
    it('gives the heaviest bar when 20 is not ticked', () => {
        const form = toggleBar(toggleBar(equipmentFormFrom(saved, KEYS), 20), 10)
        expect(form.bars).toEqual([10, 15])
        expect(heaviestLine(form)).toBe('The heaviest you can load: 50 kg on the 15 kg bar.')
    })
    it('counts a lone spare plate as nothing', () => {
        const form = { ...equipmentFormFrom(null, KEYS), counts: { ...equipmentFormFrom(null, KEYS).counts, 10: 1 } }
        expect(heaviestLine(form)).toBe('The heaviest you can load: 20 kg on the 20 kg bar.')
    })
})

describe('the old step control', () => {
    it('shows until equipment is saved', () => {
        expect(showStepControl(null)).toBe(true)
        expect(showStepControl(saved)).toBe(false)
    })
})

describe('what Save sends', () => {
    const settings = { daysPerWeek: 4, levels: { strength: 'intermediate', rower: 'beginner', run: 'intermediate' } as const, weightStepKg: 2.5 }
    const form = equipmentFormFrom(saved, KEYS)
    const SAVED = { saved, touched: false }
    it('carries the kit list when it loaded', () => {
        expect(saveInput(settings, form, KEYS, ['rower'], SAVED)).toMatchObject({ kit: ['rower'], equipment: saved })
    })
    it('carries an empty list he emptied on purpose', () => {
        expect(saveInput(settings, form, KEYS, [], SAVED)).toMatchObject({ kit: [] })
    })
    it('carries no kit key when the list could not be loaded, so the saved one stays', () => {
        expect('kit' in saveInput(settings, form, KEYS, null, SAVED)).toBe(false)
    })
    it('with nothing saved and the section untouched, sends no equipment so the weights stay as they were', () => {
        const blank = equipmentFormFrom(null, KEYS)
        expect('equipment' in saveInput(settings, blank, KEYS, null, { saved: null, touched: false })).toBe(false)
    })
    it('with nothing saved but the section edited, sends the equipment', () => {
        const blank = equipmentFormFrom(null, KEYS)
        expect(saveInput(settings, blank, KEYS, null, { saved: null, touched: true })).toHaveProperty('equipment.bars', [20])
    })
    it('with equipment saved, always sends it', () => {
        expect(saveInput(settings, form, KEYS, null, { saved, touched: false })).toMatchObject({ equipment: saved })
    })
})
