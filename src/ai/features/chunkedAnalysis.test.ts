import { describe, expect, it } from 'vitest'
import { buildModel } from '../../core/buildModel.ts'
import type { ApiModel } from '../../core/model.ts'
import { parseSpec } from '../../core/parse.ts'
import type { AiMessage } from '../providers.ts'
import {
  runApiAnalysis,
  type AnalysisCache,
  type AnalysisStep,
} from './chunkedAnalysis.ts'

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok)
    throw new Error(result.errors.map((e) => e.message).join(' | '))
  return buildModel(result.spec)
}

function specWith(count: number): string {
  const paths: Record<string, unknown> = {}
  const schemas: Record<string, unknown> = {}
  for (let i = 0; i < count; i++) {
    schemas[`Item${i}`] = {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string', description: 'x'.repeat(80) },
        next: { $ref: `#/components/schemas/Item${(i + 1) % count}` },
      },
    }
    paths[`/items/${i}`] = {
      get: {
        tags: [`group${i % 5}`],
        summary: `Get item ${i} ${'s'.repeat(60)}`,
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': {
                schema: { $ref: `#/components/schemas/Item${i}` },
              },
            },
          },
        },
      },
    }
  }
  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Big API', version: '1.0.0' },
    paths,
    components: { schemas },
  })
}

const SMALL_SPEC = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Small', version: '1' },
  paths: {
    '/ping': {
      get: { summary: 'Ping', responses: { '200': { description: 'ok' } } },
    },
  },
})

function fakeProvider(failOnCall?: number) {
  const calls: AiMessage[][] = []
  let failed = false
  async function* complete(messages: AiMessage[]) {
    calls.push(messages)
    if (failOnCall !== undefined && !failed && calls.length === failOnCall) {
      failed = true
      throw new Error('provider exploded')
    }
    yield `reply ${calls.length}`
  }
  return { calls, complete }
}

function memoryCache(): AnalysisCache & { size: number } {
  const store = new Map<string, string>()
  return {
    get: (messages) => store.get(JSON.stringify(messages)),
    set: (messages, text) => void store.set(JSON.stringify(messages), text),
    get size() {
      return store.size
    },
  }
}

const BUDGET = 1_024

describe('runApiAnalysis', () => {
  it('uses one request for a spec that fits the context window', async () => {
    const model = await loadModel(SMALL_SPEC)
    const provider = fakeProvider()
    const steps: AnalysisStep[][] = []
    const streamed: string[] = []

    const text = await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: BUDGET,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: (next) => steps.push(next),
      onText: (value) => streamed.push(value),
    })

    expect(provider.calls).toHaveLength(1)
    expect(text).toBe('reply 1')
    expect(streamed.at(-1)).toBe('reply 1')
    expect(steps.at(-1)?.map((step) => step.id)).toEqual(['final'])
    expect(steps.at(-1)?.[0]?.status).toBe('done')
  })

  it('splits a large spec into staged chunks and reports each step', async () => {
    const model = await loadModel(specWith(120))
    const provider = fakeProvider()
    const steps: AnalysisStep[][] = []

    const text = await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: BUDGET,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: (next) => steps.push(next),
      onText: () => undefined,
    })

    const last = steps.at(-1) ?? []
    expect(last.map((step) => step.id)).toEqual([
      'structure',
      'endpoints',
      'schemas',
      'relationships',
      'final',
    ])
    expect(last.every((step) => step.status === 'done')).toBe(true)
    expect(last.find((step) => step.id === 'endpoints')!.total).toBeGreaterThan(
      1,
    )
    expect(provider.calls.length).toBeGreaterThan(5)
    expect(provider.calls.at(-1)?.[1]?.content).toContain(
      'Partial notes produced from each part',
    )
    expect(text).toBe(`reply ${provider.calls.length}`)
  })

  it('retries only the chunks that did not complete', async () => {
    const model = await loadModel(specWith(120))
    const cache = memoryCache()

    const clean = fakeProvider()
    await runApiAnalysis({
      model,
      target: 'suggest-flows',
      budgetTokens: BUDGET,
      complete: clean.complete,
      cache: memoryCache(),
      onSteps: () => undefined,
      onText: () => undefined,
    })
    const totalRequests = clean.calls.length

    const flaky = fakeProvider(3)
    const steps: AnalysisStep[][] = []
    await expect(
      runApiAnalysis({
        model,
        target: 'suggest-flows',
        budgetTokens: BUDGET,
        complete: flaky.complete,
        cache,
        onSteps: (next) => steps.push(next),
        onText: () => undefined,
      }),
    ).rejects.toThrow('provider exploded')

    const failed = steps.at(-1)?.find((step) => step.status === 'error')
    expect(failed?.error).toBe('provider exploded')
    expect(cache.size).toBe(2)

    const retry = fakeProvider()
    const text = await runApiAnalysis({
      model,
      target: 'suggest-flows',
      budgetTokens: BUDGET,
      complete: retry.complete,
      cache,
      onSteps: () => undefined,
      onText: () => undefined,
    })

    expect(retry.calls).toHaveLength(totalRequests - 2)
    expect(text).toBe(`reply ${retry.calls.length}`)
  })
})
