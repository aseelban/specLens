import { describe, expect, it } from 'vitest'
import {
  formatUsdPer1M,
  getModelInfo,
  modelDetailLine,
  modelOptionLabel,
  MODELS_BY_PROVIDER,
  parseOpenRouterModels,
  type AiModelInfo,
} from './models.ts'
import { AI_PROVIDER_OPTIONS } from './providers.ts'

describe('model catalog', () => {
  it('lists models for every provider, including each default', () => {
    for (const option of AI_PROVIDER_OPTIONS) {
      expect(option.models.length).toBeGreaterThanOrEqual(
        option.id === 'local' ? 1 : 3,
      )
      expect(option.models.map((model) => model.id)).toContain(
        option.defaultModel,
      )
      expect(MODELS_BY_PROVIDER[option.id]).toBe(option.models)
    }
  })

  it('has unique ids and non-negative prices per provider', () => {
    for (const models of Object.values(MODELS_BY_PROVIDER)) {
      const ids = models.map((model) => model.id)
      expect(new Set(ids).size).toBe(ids.length)

      for (const model of models) {
        if (model.inputUsdPer1M !== undefined) {
          expect(model.inputUsdPer1M).toBeGreaterThanOrEqual(0)
        }
        if (model.outputUsdPer1M !== undefined) {
          expect(model.outputUsdPer1M).toBeGreaterThanOrEqual(0)
        }
      }
    }
  })

  it('includes priced flagship models for hosted providers', () => {
    expect(getModelInfo('anthropic', 'claude-sonnet-4-6')).toMatchObject({
      inputUsdPer1M: 3,
      outputUsdPer1M: 15,
    })
    expect(getModelInfo('openai', 'gpt-4.1-mini')).toMatchObject({
      inputUsdPer1M: 0.4,
      outputUsdPer1M: 1.6,
    })
    expect(getModelInfo('google', 'gemini-2.5-flash')).toMatchObject({
      inputUsdPer1M: 0.3,
      outputUsdPer1M: 2.5,
    })
    expect(getModelInfo('openrouter', 'openai/gpt-4.1-mini')).toBeTruthy()
  })

  it('returns undefined for unknown provider/model combos', () => {
    expect(getModelInfo('openai', 'no-such-model')).toBeUndefined()
    expect(getModelInfo(undefined, 'gpt-4.1-mini')).toBeUndefined()
  })
})

describe('formatting', () => {
  it('formats prices compactly', () => {
    expect(formatUsdPer1M(undefined)).toBe('—')
    expect(formatUsdPer1M(0)).toBe('Free')
    expect(formatUsdPer1M(8)).toBe('$8')
    expect(formatUsdPer1M(0.4)).toBe('$0.4')
    expect(formatUsdPer1M(0.125)).toBe('$0.125')
    expect(formatUsdPer1M(2.5)).toBe('$2.5')
  })

  it('builds dropdown labels with prices and context', () => {
    const model: AiModelInfo = {
      id: 'test/model',
      name: 'Test Model',
      inputUsdPer1M: 0.4,
      outputUsdPer1M: 1.6,
      contextWindowTokens: 128_000,
    }

    expect(modelOptionLabel(model)).toBe(
      'Test Model — $0.4 in / $1.6 out per 1M · 128K ctx',
    )
    expect(modelDetailLine(model)).toBe(
      'Input $0.4 / 1M tokens · Output $1.6 / 1M tokens · 128K context',
    )
  })

  it('handles models without listed pricing', () => {
    const model: AiModelInfo = { id: 'local', name: 'Local' }

    expect(modelOptionLabel(model)).toBe('Local — pricing varies')
    expect(modelDetailLine(model)).toBe('Pricing depends on the provider')
  })
})

describe('parseOpenRouterModels', () => {
  it('converts per-token pricing to per-1M and sorts by name', () => {
    const models = parseOpenRouterModels({
      data: [
        {
          id: 'b/model',
          name: 'B Model',
          context_length: 200_000,
          pricing: { prompt: '0.000003', completion: '0.000015' },
        },
        {
          id: 'a/model',
          name: 'A Model',
          context_length: 128_000,
          pricing: { prompt: '0', completion: '0' },
        },
        { name: 'Missing ID' },
        null,
      ],
    })

    expect(models).toEqual([
      {
        id: 'a/model',
        name: 'A Model',
        inputUsdPer1M: 0,
        outputUsdPer1M: 0,
        contextWindowTokens: 128_000,
      },
      {
        id: 'b/model',
        name: 'B Model',
        inputUsdPer1M: 3,
        outputUsdPer1M: 15,
        contextWindowTokens: 200_000,
      },
    ])
  })

  it('falls back to the id as name and tolerates missing pricing', () => {
    expect(parseOpenRouterModels({ data: [{ id: 'x/y' }] })).toEqual([
      {
        id: 'x/y',
        name: 'x/y',
        inputUsdPer1M: undefined,
        outputUsdPer1M: undefined,
        contextWindowTokens: undefined,
      },
    ])
    expect(parseOpenRouterModels({})).toEqual([])
    expect(parseOpenRouterModels(null)).toEqual([])
  })
})
