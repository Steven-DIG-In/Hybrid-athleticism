import { SESSION_NOT_FOUND } from '@/lib/actions/train-programs.helpers'
import { SESSION_FINISHED, type TrainSessionView } from '@/lib/actions/train-sessions.helpers'
import type { ActionResult } from '@/lib/types/training.types'
import { NO_CONNECTION } from '@/components/workout/blank-session.state'

/** What to do when this screen and the server may disagree on whether the session is still open. */

/** How a session ended, as the screen shows it. */
export type Ended =
    | { kind: 'saved'; reasons: string[] }
    /** Found to be finished already: by a Finish whose answer was lost, or on another device. */
    | { kind: 'finished'; view: TrainSessionView }
    | { kind: 'gone' }

type Now = Exclude<Ended, { kind: 'saved' }> | { kind: 'open' } | { kind: 'unknown'; error: string }

export function sessionNow(read: ActionResult<TrainSessionView>): Now {
    if (read.success) return read.data.finished ? { kind: 'finished', view: read.data } : { kind: 'open' }
    return read.error === SESSION_NOT_FOUND ? { kind: 'gone' } : { kind: 'unknown', error: read.error }
}

/** A refusal that means the session ended somewhere else. */
export const isSessionOver = (error: string) => error === SESSION_FINISHED || error === SESSION_NOT_FOUND

export type FinishAnswer = Ended | { kind: 'failed'; error: string; lost: boolean }

/**
 * Finishes a session. `lost` means that an earlier Finish got no reply and may have been saved, so
 * the session is read first: finishing again would return the old result and drop any change made
 * since. A `failed` answer says whether the next Finish has to do that.
 */
export async function finishSafely({ lost, read, finish }: {
    lost: boolean
    read: () => Promise<ActionResult<TrainSessionView>>
    finish: () => Promise<ActionResult<{ reasons: string[] }>>
}): Promise<FinishAnswer> {
    if (lost) {
        const now = sessionNow(await read())
        if (now.kind === 'unknown') return { kind: 'failed', error: now.error, lost: true }
        if (now.kind !== 'open') return now
    }
    const result = await finish()
    if (result.success) return { kind: 'saved', reasons: result.data.reasons }
    if (isSessionOver(result.error)) {
        const now = sessionNow(await read())
        if (now.kind === 'finished' || now.kind === 'gone') return now
    }
    return { kind: 'failed', error: result.error, lost: result.error === NO_CONNECTION }
}
