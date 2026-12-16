import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const { create } = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({
    default: class {
        messages = { create }
    },
}))

import { DEFAULT_MODEL, generateStructuredResponse } from '../client'

const base = { systemPrompt: 's', userPrompt: 'u', schema: z.object({ ok: z.boolean() }) }

describe('generateStructuredResponse request', () => {
    beforeEach(() => {
        create.mockReset()
        create.mockResolvedValue({
            stop_reason: 'end_turn',
            content: [
                { type: 'thinking', thinking: '' },
                { type: 'text', text: '{"ok":true}' },
            ],
        })
    })

    it('does not use the retired Sonnet 4.5 model', async () => {
        await generateStructuredResponse(base)
        expect(DEFAULT_MODEL).toBe('claude-sonnet-5-5')
        expect(create.mock.calls[0][0].model).toBe(DEFAULT_MODEL)
    })

    it('never sends temperature, which the current model rejects with a 400', async () => {
        await generateStructuredResponse({ ...base, temperature: 0.6 })
        expect(create.mock.calls[0][0]).not.toHaveProperty('temperature')
    })

    it('leaves room for thinking on top of the reply budget', async () => {
        await generateStructuredResponse({ ...base, maxTokens: 1024 })
        expect(create.mock.calls[0][0].max_tokens).toBeGreaterThanOrEqual(1024 + 4096)
        expect(create.mock.calls[0][0].output_config).toEqual({ effort: 'low' })
    })

    it('reads the reply past a leading thinking block', async () => {
        const result = await generateStructuredResponse(base)
        expect(result).toMatchObject({ success: true, data: { ok: true } })
    })
})
