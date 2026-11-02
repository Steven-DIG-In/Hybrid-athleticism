import { z } from 'zod'

export const SessionRankingSchema = z.object({
    score: z.number().int().min(1).max(10),
    verdict: z.string().trim().min(1).max(400),
    weekFit: z.string().trim().min(1).max(240).nullable(),
})

export type SessionRanking = z.infer<typeof SessionRankingSchema>
