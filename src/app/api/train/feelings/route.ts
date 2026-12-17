import { z } from 'zod'
import { saveTrainFeeling } from '@/lib/actions/train-feelings-save.helpers'

const bodySchema = z.object({
    workoutId: z.uuid(),
    part: z.string().min(1),
    face: z.number().nullable(),
    note: z.string(),
})

/** Saves one face and note. Answers with an ActionResult; signing in is checked in saveTrainFeeling. */
export async function POST(request: Request) {
    const body = bodySchema.safeParse(await request.json().catch(() => null))
    if (!body.success) return Response.json({ success: false, error: 'Invalid request' }, { status: 400 })
    return Response.json(await saveTrainFeeling(body.data as Parameters<typeof saveTrainFeeling>[0]))
}
