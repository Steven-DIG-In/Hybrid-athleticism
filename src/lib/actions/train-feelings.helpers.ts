/** How a lift or a session felt: the scale, and the checks the form and the server share. */

/** 1 (awful) to 5 (great). */
export type Face = 1 | 2 | 3 | 4 | 5
export type Feeling = { face: Face | null; note: string }
/** By the key of the lift, or SESSION_PART for the whole session. */
export type Feelings = Record<string, Feeling>

export const SESSION_PART = 'session'
export const NOTE_LIMIT = 1000
export const NO_FEELING: Feeling = { face: null, note: '' }

export const FACES: { face: Face; emoji: string; label: string }[] = [
    { face: 1, emoji: '😫', label: 'Awful' },
    { face: 2, emoji: '🙁', label: 'Bad' },
    { face: 3, emoji: '😐', label: 'OK' },
    { face: 4, emoji: '🙂', label: 'Good' },
    { face: 5, emoji: '😄', label: 'Great' },
]

export const isFace = (value: unknown): value is Face => FACES.some(f => f.face === value)

/** What a stored row says. A face this version does not know counts as none. */
export const feelingFromRow = (row: { face: number | null; note: string }): Feeling =>
    ({ face: isFace(row.face) ? row.face : null, note: row.note })

/** The feeling as it is saved, or the sentence that says what is wrong with it. */
export function checkFeeling(given: Feeling): { feeling: Feeling } | { error: string } {
    const note = String(given.note ?? '').trim()
    if (given.face !== null && !isFace(given.face)) return { error: 'Pick one of the five faces.' }
    // Counted as Postgres does: an emoji is one character.
    if ([...note].length > NOTE_LIMIT) return { error: `Keep the note under ${NOTE_LIMIT} characters.` }
    return { feeling: { face: given.face, note } }
}
