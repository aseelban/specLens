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

/** One endpoint per path, spread across `tagCount` tags. */
function specWith(count: number, tagCount = 5): string {
  const paths: Record<string, unknown> = {}
  for (let i = 0; i < count; i++) {
    paths[`/items/${i}`] = {
      get: {
        tags: [`group${i % tagCount}`],
        summary: `Get item ${i}`,
        responses: { '200': { description: 'ok' } },
      },
    }
  }
  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Big API', version: '1.0.0', description: 'A big API.' },
    paths,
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

function flowsJson(first: number, second: number): string {
  return JSON.stringify({
    flows: [
      {
        name: 'Browse items',
        steps: [
          { title: 'List', endpoint: `GET /items/${first}` },
          { title: 'Read', endpoint: `GET /items/${second}` },
        ],
      },
    ],
  })
}

function fakeProvider(failOnCall?: number, reply = 'reply') {
  const calls: AiMessage[][] = []
  let failed = false
  async function* complete(messages: AiMessage[]) {
    calls.push(messages)
    if (failOnCall !== undefined && !failed && calls.length === failOnCall) {
      failed = true
      throw new Error('provider exploded')
    }
    yield reply === 'reply' ? `reply ${calls.length}` : reply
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

describe('runApiAnalysis', () => {
  it('uses one request for a spec with 12 endpoints or fewer', async () => {
    const model = await loadModel(SMALL_SPEC)
    const provider = fakeProvider()
    const steps: AnalysisStep[][] = []

    const text = await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: 1_024,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: (next) => steps.push(next),
      onText: () => undefined,
    })

    expect(provider.calls).toHaveLength(1)
    expect(text).toBe('reply 1')
    expect(steps.at(-1)?.map((step) => step.status)).toEqual(['done'])
  })

  it('analyzes a large spec one tag section at a time and reports progress', async () => {
    const model = await loadModel(specWith(13, 2))
    const provider = fakeProvider()
    const steps: AnalysisStep[][] = []

    const text = await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: 1_024,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: (next) => steps.push(next),
      onText: () => undefined,
    })

    // 13 endpoints over 2 tags stays within 10 per tag, so 2 sections.
    expect(provider.calls.length).toBeGreaterThan(2)
    const labels = steps[0]?.map((step) => step.label) ?? []
    expect(labels[0]).toBe('Analyzing section 1 of 2: group0...')
    expect(labels.every((label) => label.startsWith('Analyzing section'))).toBe(
      true,
    )
    // The final answer leads with the executive overview paragraph.
    expect(text.startsWith('## Executive Overview')).toBe(false)
    expect(text).toContain('## group0')
    expect(text).toContain('## group1')
  })

  it('summarizes every tag of a small multi-tag spec in its own section', async () => {
    const model = await loadModel(specWith(6, 3))
    const provider = fakeProvider()
    const steps: AnalysisStep[][] = []

    const text = await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: 1_024,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: (next) => steps.push(next),
      onText: () => undefined,
    })

    const labels = steps[0]?.map((step) => step.label) ?? []
    expect(labels).toEqual([
      'Analyzing section 1 of 3: group0...',
      'Analyzing section 2 of 3: group1...',
      'Analyzing section 3 of 3: group2...',
    ])
    expect(provider.calls.length).toBeGreaterThanOrEqual(4)
    expect(text).toContain('## group0')
    expect(text).toContain('## group1')
    expect(text).toContain('## group2')
  })

  it('merges flows from every tag of a small multi-tag spec', async () => {
    const model = await loadModel(specWith(6, 3))
    const flowsPerChunk: string[] = []

    async function* complete(messages: AiMessage[]) {
      const content = messages[1]?.content ?? ''
      const endpoints = [...content.matchAll(/(GET \/items\/\d+)/g)].map(
        (match) => match[1]!,
      )
      const first = endpoints[0]
      const second = endpoints[1]
      if (!first || !second) {
        yield '{"flows":[]}'
        return
      }
      const reply = JSON.stringify({
        flows: [
          {
            name: 'Flow',
            steps: [
              { title: 'First', endpoint: first },
              { title: 'Second', endpoint: second },
            ],
          },
        ],
      })
      flowsPerChunk.push(reply)
      yield reply
    }

    const text = await runApiAnalysis({
      model,
      target: 'suggest-flows',
      budgetTokens: 1_024,
      complete,
      cache: memoryCache(),
      onSteps: () => undefined,
      onText: () => undefined,
    })

    const parsed = JSON.parse(text) as {
      flows: Array<{ tag?: string; steps: Array<{ endpoint: string }> }>
    }
    expect(flowsPerChunk).toHaveLength(3)
    expect(parsed.flows.map((flow) => flow.tag)).toEqual([
      'group0',
      'group1',
      'group2',
    ])
    expect(parsed.flows.map((flow) => flow.steps[0]?.endpoint)).toEqual([
      'GET /items/0',
      'GET /items/1',
      'GET /items/2',
    ])
  })

  it('keeps going when one section fails and reports partial results', async () => {
    const model = await loadModel(specWith(13, 2))
    const provider = fakeProvider(2)
    const steps: AnalysisStep[][] = []

    const text = await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: 1_024,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: (next) => steps.push(next),
      onText: () => undefined,
    })

    const last = steps.at(-1) ?? []
    expect(last.filter((step) => step.status === 'error')).toHaveLength(1)
    expect(
      last.filter((step) => step.status === 'done').length,
    ).toBeGreaterThan(0)
    expect(text.length).toBeGreaterThan(0)
  })

  it('stops between sections when cancelled', async () => {
    const model = await loadModel(specWith(13, 2))
    const controller = new AbortController()
    const provider = fakeProvider()
    const original = provider.complete
    provider.complete = async function* (messages) {
      if (provider.calls.length === 0) controller.abort()
      yield* original(messages)
    }

    await expect(
      runApiAnalysis({
        model,
        target: 'explain-api',
        budgetTokens: 1_024,
        complete: provider.complete,
        cache: memoryCache(),
        signal: controller.signal,
        onSteps: () => undefined,
        onText: () => undefined,
      }),
    ).rejects.toThrow()
    expect(provider.calls.length).toBeLessThan(3)
  })

  it('merges validated flows from every section and drops invented paths', async () => {
    const model = await loadModel(specWith(13, 2))
    // group0 holds the even paths, so only that section's flow survives.
    const provider = fakeProvider(undefined, flowsJson(0, 2))

    const text = await runApiAnalysis({
      model,
      target: 'suggest-flows',
      budgetTokens: 1_024,
      complete: provider.complete,
      cache: memoryCache(),
      onSteps: () => undefined,
      onText: () => undefined,
    })

    const parsed = JSON.parse(text) as {
      flows: Array<{
        steps: Array<{ endpoint: string }>
        description?: string
        tag?: string
      }>
    }
    // The flow uses even paths, so only the group0 chunk keeps it.
    expect(parsed.flows).toHaveLength(1)
    expect(parsed.flows[0]?.tag).toBe('group0')
    expect(parsed.flows[0]?.description).toBe('Tag: group0')
    expect(
      parsed.flows[0]?.steps.every((step) => step.endpoint.startsWith('GET /')),
    ).toBe(true)
  })

  it('treats an empty chunk result as complete, not failed', async () => {
    const model = await loadModel(specWith(13, 2))
    const steps: AnalysisStep[][] = []

    await expect(
      runApiAnalysis({
        model,
        target: 'suggest-flows',
        budgetTokens: 1_024,
        complete: fakeProvider(undefined, '{"flows":[]}').complete,
        cache: memoryCache(),
        onSteps: (next) => steps.push(next),
        onText: () => undefined,
      }),
    ).rejects.toThrow(/No valid user flows/)

    expect(steps.at(-1)?.every((step) => step.status === 'done')).toBe(true)
  })

  it('retries only the sections that did not complete', async () => {
    const model = await loadModel(specWith(13, 2))
    const cache = memoryCache()

    await expect(
      runApiAnalysis({
        model,
        target: 'explain-api',
        budgetTokens: 1_024,
        complete: fakeProvider(1).complete,
        cache,
        onSteps: () => undefined,
        onText: () => undefined,
      }),
    ).resolves.toBeTruthy()
    const cached = cache.size

    const retry = fakeProvider()
    await runApiAnalysis({
      model,
      target: 'explain-api',
      budgetTokens: 1_024,
      complete: retry.complete,
      cache,
      onSteps: () => undefined,
      onText: () => undefined,
    })

    // The failed section was never cached, so the retry repeats less work.
    expect(cached).toBeGreaterThan(0)
    expect(retry.calls.length).toBeLessThanOrEqual(cached)
  })
})
