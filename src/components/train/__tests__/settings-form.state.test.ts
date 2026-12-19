import { describe, it, expect } from 'vitest'
import { buildSettings, STEP_CHOICES } from '../settings-form.state'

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
