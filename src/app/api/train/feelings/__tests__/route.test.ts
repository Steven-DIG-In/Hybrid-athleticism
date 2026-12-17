import { beforeEach, describe, expect, it, vi } from 'vitest'

const { save } = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock('@/lib/actions/train-feelings-save.helpers', () => ({ saveTrainFeeling: save }))

import { POST } from '../route'

const body = { workoutId: '00000000-0000-4000-8000-00000000000a', part: 'squat', face: 4, note: '' }
const post = (raw: string) => POST(new Request('http://x/api/train/feelings', { method: 'POST', body: raw }))

beforeEach(() => { save.mockReset().mockResolvedValue({ success: true, data: null }) })

describe('POST /api/train/feelings', () => {
    it('passes a face and note on, and nothing else that was sent along', async () => {
        const response = await post(JSON.stringify({ ...body, userId: 'someone else' }))
        expect(await response.json()).toEqual({ success: true, data: null })
        expect(save).toHaveBeenCalledWith(body)
    })
    it('refuses what is not one', async () => {
        for (const raw of ['', 'null', '{}', JSON.stringify({ ...body, workoutId: 'w1' }), JSON.stringify({ ...body, note: 5 })]) {
            expect((await post(raw)).status, raw).toBe(400)
        }
        expect(save).not.toHaveBeenCalled()
    })
})
