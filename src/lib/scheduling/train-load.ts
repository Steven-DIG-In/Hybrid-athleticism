/**
 * The load of Train sessions, on the same scale and with the same scoring as every other session.
 * It only adds up: programs are independent, so nothing here compares them or warns about them.
 *
 * A session scores the same planned and finished, because only its definition is read.
 */

import { addDays } from '@/lib/train/dates'
import type { ProgramDefinition, SessionDef } from '@/lib/train/format'
import { findSession } from '@/lib/train/runner'
import {
    computeSessionLoadProfile,
    sumDayLoads,
    type DayLoadSummary,
    type LoadInput,
    type SessionLoadProfile,
} from './load-scoring'

/** One row for each set of the session. */
const setsOf = (def: ProgramDefinition, session: SessionDef): LoadInput['exercise_sets'] =>
    session.slots.flatMap(slot => {
        if (slot.kind !== 'ramp') return []
        const { name, muscleGroup } = def.lifts[slot.lift]
        return slot.sets.map(() => ({ exercise_name: name, muscle_group: muscleGroup }))
    })

export function trainSessionLoad(def: ProgramDefinition, sessionKey: string): SessionLoadProfile {
    const { session } = findSession(def, sessionKey)
    const sets = setsOf(def, session)
    const lifting = sets.length > 0
    // The scoring looks for words in the name, and a program's own names would mislead it ("Week 1
    // speed" reads as moderate). So it gets a name that says what the definition says.
    const testing = session.slots.some(slot => slot.kind === 'test')
    const sport = def.domain === 'run' ? 'run' : 'row'
    const name = lifting ? 'Lifting' : testing ? `Test ${sport}` : session.hard ? `Interval ${sport}` : `Steady ${sport}`
    const profile = computeSessionLoadProfile({
        id: `${def.key}:${sessionKey}`,
        name,
        modality: lifting ? 'LIFTING' : 'CARDIO',
        coach_notes: null,
        exercise_sets: sets,
    })
    return { ...profile, sessionName: session.name }
}

/** Monday to Sunday, for the load bar. Sessions on other dates are left out. */
export function trainWeekLoad(
    monday: string,
    sessions: { date: string; def: ProgramDefinition; sessionKey: string }[],
): DayLoadSummary[] {
    const loads = sessions.map(s => ({ date: s.date, profile: trainSessionLoad(s.def, s.sessionKey) }))
    return sumDayLoads(loads, monday, addDays(monday, 6))
}
