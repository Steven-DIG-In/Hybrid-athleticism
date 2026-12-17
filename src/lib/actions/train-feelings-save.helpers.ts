import type { ActionResult } from '@/lib/types/training.types'
import type { Prescription } from '@/lib/train/format'
import { runSignedIn } from './train-db.helpers'
import { SESSION_PART, checkFeeling, type Feeling } from './train-feelings.helpers'
import { SAVE_FAILED, dbFail, fail } from './train-programs.helpers'

/**
 * Server code behind POST /api/train/feelings. Not a Server Action: the browser sends those one
 * after another, so a face stuck on a bad connection would hold up the sets and Finish.
 *
 * Saves how one lift or the whole session felt, while it is open or any time after. Without a face
 * and a note it is taken away. It is for looking back on: it reads and changes no weight or program.
 */
export async function saveTrainFeeling(
    input: Feeling & { workoutId: string; part: string },
): Promise<ActionResult<null>> {
    return runSignedIn(SAVE_FAILED, async ctx => {
        const { workoutId, part } = input
        const checked = checkFeeling(input)
        if ('error' in checked) return fail(checked.error)
        const { face, note } = checked.feeling

        const { data: session, error: readError } = await ctx.supabase
            .from('program_sessions')
            .select('prescription')
            .eq('workout_id', workoutId)
            .eq('user_id', ctx.userId)
            .maybeSingle()
        if (readError) throw new Error(readError.message)
        if (!session) return dbFail('session not found')
        const { items } = session.prescription as unknown as Prescription
        if (part !== SESSION_PART && !items.some(i => i.kind === 'lift' && i.lift === part)) {
            return dbFail(`no lift "${part}" in this session`)
        }

        const table = ctx.supabase.from('train_feelings')
        const { error } = face === null && note === ''
            ? await table.delete().eq('workout_id', workoutId).eq('part', part).eq('user_id', ctx.userId)
            : await table.upsert(
                { workout_id: workoutId, part, user_id: ctx.userId, face, note },
                { onConflict: 'workout_id,part' },
            )
        return error ? dbFail(error.message) : { success: true, data: null }
    })
}
