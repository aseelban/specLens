import { describe, expect, it } from 'vitest'
import { buildModel } from '../../core/buildModel.ts'
import { parseSpec } from '../../core/parse.ts'
import {
  fitsSinglePass,
  formatEndpointLine,
  planOverviewChunks,
} from './overviewChunker.ts'

function specWith(endpoints: Array<{ path: string; tags?: string[] }>): string {
  const paths: Record<string, unknown> = {}
  for (const endpoint of endpoints) {
    paths[endpoint.path] = {
      get: {
        ...(endpoint.tags ? { tags: endpoint.tags } : {}),
        summary: `Read ${endpoint.path}`,
        responses: { '200': { description: 'ok' } },
      },
    }
  }
  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Chunked', version: '1' },
    paths,
  })
}

async function chunksFor(count: number, tagCount: number) {
  const raw = specWith(
    Array.from({ length: count }, (_, index) => ({
      path: `/items/${index}`,
      tags: [`group${index % tagCount}`],
    })),
  )
  const parsed = await parseSpec(raw)
  if (!parsed.ok) throw new Error('invalid spec')
  return planOverviewChunks(buildModel(parsed.spec))
}

describe('planOverviewChunks', () => {
  it('groups endpoints by their primary tag and formats them compactly', async () => {
    const chunks = await chunksFor(4, 2)

    expect(chunks.map((chunk) => chunk.tag)).toEqual(['group0', 'group1'])
    expect(chunks[0]?.endpoints).toHaveLength(2)
    expect(formatEndpointLine(chunks[0]!.endpoints[0]!)).toBe(
      '- GET /items/0 : Read /items/0',
    )
  })

  it('uses General for endpoints without a tag', async () => {
    const parsed = await parseSpec(
      specWith([{ path: '/ping' }, { path: '/health' }]),
    )
    if (!parsed.ok) throw new Error('invalid spec')
    const chunks = planOverviewChunks(buildModel(parsed.spec))

    expect(chunks).toHaveLength(1)
    expect(chunks[0]?.tag).toBe('General')
  })

  it('splits a tag with more than 10 endpoints into sub-chunks', async () => {
    const chunks = await chunksFor(25, 1)

    expect(chunks).toHaveLength(3)
    expect(chunks.map((chunk) => chunk.endpoints.length)).toEqual([10, 10, 5])
    expect(chunks.map((chunk) => chunk.part)).toEqual([1, 2, 3])
    expect(chunks.every((chunk) => chunk.tag === 'group0')).toBe(true)
  })

  it('treats 12 endpoints or fewer as a single pass', async () => {
    for (const [count, expected] of [
      [12, true],
      [13, false],
    ] as const) {
      const parsed = await parseSpec(
        specWith(
          Array.from({ length: count }, (_, index) => ({
            path: `/x/${index}`,
          })),
        ),
      )
      if (!parsed.ok) throw new Error('invalid spec')
      expect(fitsSinglePass(buildModel(parsed.spec))).toBe(expected)
    }
  })

  it('does not use a single pass when a small spec has multiple tags', async () => {
    const parsed = await parseSpec(
      specWith([
        { path: '/login', tags: ['Login'] },
        { path: '/projects', tags: ['Projects'] },
        { path: '/leads', tags: ['Leads'] },
      ]),
    )
    if (!parsed.ok) throw new Error('invalid spec')
    const model = buildModel(parsed.spec)

    expect(fitsSinglePass(model)).toBe(false)
    expect(planOverviewChunks(model).map((chunk) => chunk.tag)).toEqual([
      'Login',
      'Projects',
      'Leads',
    ])
  })

  it('flattens whitespace in endpoint summaries', () => {
    expect(
      formatEndpointLine({
        method: 'post',
        path: '/pets',
        summary: '  Create a\n  new pet  ',
      }),
    ).toBe('- POST /pets : Create a new pet')
  })
})
