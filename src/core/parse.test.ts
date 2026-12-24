import { describe, expect, it } from 'vitest'
import circularRefs from '../../tests/fixtures/circular-refs.yaml?raw'
import externalRef from '../../tests/fixtures/external-ref.yaml?raw'
import invalidYaml from '../../tests/fixtures/invalid.yaml?raw'
import missingRequired from '../../tests/fixtures/missing-required.yaml?raw'
import petstore2 from '../../tests/fixtures/petstore-2.0.yaml?raw'
import petstore3 from '../../tests/fixtures/petstore-3.0.yaml?raw'
import petstoreExample from '../../tests/fixtures/petstore.yaml?raw'
import { buildModel } from './buildModel.ts'
import { parseSpec } from './parse.ts'

function messages(result: Awaited<ReturnType<typeof parseSpec>>): string {
  return result.ok
    ? ''
    : result.errors.map((error) => error.message).join(' | ')
}

function paths(result: Awaited<ReturnType<typeof parseSpec>>): string[] {
  return result.ok ? [] : result.errors.map((error) => error.path)
}

describe('parseSpec', () => {
  it('parses a YAML OpenAPI 3.0 document', async () => {
    const result = await parseSpec(petstore3)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.version).toBe('3.0')
    expect(result.sourceVersion).toBe('3.0')
    expect(result.format).toBe('yaml')
    expect(result.spec.openapi).toBe('3.0.3')
    expect(result.spec.info?.title).toBe('Swagger Petstore')
  })

  it('reports progress while parsing', async () => {
    const events: Array<{ progress: number; message: string }> = []
    const result = await parseSpec(petstore3, (event) => events.push(event))

    expect(result.ok).toBe(true)
    expect(events.length).toBeGreaterThan(3)
    expect(
      events.some(
        (event) =>
          event.message.includes('Validating') ||
          event.message.includes('Checking'),
      ),
    ).toBe(true)
    expect(events.at(-1)?.progress).toBe(1)
  })

  it('parses the bundled Petstore example', async () => {
    const result = await parseSpec(petstoreExample)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.version).toBe('3.0')
    expect(result.spec.info?.title).toBe('Swagger Petstore')
  })

  it('detects an OpenAPI 3.1 document', async () => {
    const result = await parseSpec(
      'openapi: 3.1.0\ninfo:\n  title: Three One\n  version: 1.0.0\npaths:\n  /ping:\n    get:\n      responses:\n        "200":\n          description: ok\n',
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.version).toBe('3.1')
    expect(result.sourceVersion).toBe('3.1')
  })

  it('detects and parses a JSON document', async () => {
    const json = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'JSON API', version: '1.0.0' },
      paths: {
        '/ping': {
          get: { responses: { '200': { description: 'pong' } } },
        },
      },
    })

    const result = await parseSpec(json)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.format).toBe('json')
    expect(result.spec.info?.title).toBe('JSON API')
  })

  it('converts a Swagger 2.0 document to OpenAPI 3.x', async () => {
    const result = await parseSpec(petstore2)

    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.sourceVersion).toBe('2.0')
    expect(result.version).toBe('3.0')
    expect(result.spec.openapi).toMatch(/^3\./)
    expect(result.spec.definitions).toBeUndefined()

    const schemas = result.spec.components?.schemas as
      Record<string, unknown> | undefined
    expect(schemas).toBeDefined()
    expect(schemas?.Pet).toBeDefined()

    const servers = result.spec.servers as Array<{ url?: string }> | undefined
    expect(servers?.[0]?.url).toContain('petstore.swagger.io/v2')
  })

  it('handles circular references without hanging or crashing', async () => {
    const result = await parseSpec(circularRefs)

    expect(result.ok).toBe(true)
    if (!result.ok) return

    const schemas = result.spec.components?.schemas as
      Record<string, Record<string, unknown>> | undefined
    expect(Object.keys(schemas ?? {})).toEqual(
      expect.arrayContaining(['Node', 'A', 'B']),
    )

    // References are resolved for validation but intentionally left in place
    // so downstream code can build a name-based graph.
    const nodeProperties = schemas?.Node.properties as
      Record<string, { $ref?: string }> | undefined
    expect(nodeProperties?.next?.$ref).toBe('#/components/schemas/Node')
  }, 5000)

  it('reports invalid YAML with a line and column', async () => {
    const result = await parseSpec(invalidYaml)

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/Invalid YAML/)
    expect(messages(result)).toMatch(/line \d+, column \d+/)
    expect(paths(result)).toEqual(['$'])
  })

  it('reports invalid JSON with a location', async () => {
    const result = await parseSpec('{ "openapi": }')

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/Invalid JSON/)
  })

  it('reports missing required fields', async () => {
    const result = await parseSpec(missingRequired)

    expect(result.ok).toBe(false)
    const text = messages(result)
    expect(text).toMatch(/info\.version/)
    expect(text).toMatch(/paths/)
    expect(paths(result)).toEqual(
      expect.arrayContaining(['#/info/version', '#/paths']),
    )
  })

  it('reports external file references as a clear limitation', async () => {
    const result = await parseSpec(externalRef)

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/External \$ref/)
    expect(messages(result)).toMatch(/not supported/)
    expect(messages(result)).toMatch(/bundle/)
    expect(paths(result)[0]).toContain('/$ref')
  })

  it('rejects empty input', async () => {
    const result = await parseSpec('   ')

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/empty/i)
  })

  it('rejects a document whose root is not an object', async () => {
    const result = await parseSpec('- one\n- two\n')

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/root must be an object/)
  })

  it('rejects an unsupported version', async () => {
    const result = await parseSpec(
      'openapi: 4.0.0\ninfo:\n  title: Nope\n  version: 1.0.0\npaths: {}\n',
    )

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/Unsupported OpenAPI version/)
  })

  it('rejects a document with no version field', async () => {
    const result = await parseSpec(
      'info:\n  title: Nope\n  version: 1.0.0\npaths: {}\n',
    )

    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/Could not detect the spec version/)
  })
})

describe('OpenAPI 3.2 support', () => {
  function document(
    openapi: string,
    extra: Record<string, unknown> = {},
  ): string {
    return JSON.stringify({
      openapi,
      info: { title: 'Versioned', version: '1.0.0' },
      paths: {
        '/items': { get: { responses: { '200': { description: 'ok' } } } },
      },
      ...extra,
    })
  }

  it.each(['3.2.0', '3.2.1'])('accepts openapi %s', async (version) => {
    const result = await parseSpec(document(version))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.version).toBe('3.2')
    expect(result.sourceVersion).toBe('3.2')
  })

  it('accepts 3.2 documents that use the query method and additionalOperations', async () => {
    const result = await parseSpec(
      JSON.stringify({
        openapi: '3.2.0',
        info: { title: 'Search', version: '1.0.0' },
        paths: {
          '/search': {
            query: {
              responses: { '200': { description: 'results' } },
            },
            additionalOperations: {
              PROPFIND: {
                responses: { '207': { description: 'multi-status' } },
              },
            },
          },
        },
      }),
    )
    expect(messages(result)).not.toMatch(/Unsupported|must have|invalid/i)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const model = buildModel(result.spec)
    expect(
      model.endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`),
    ).toEqual(['query /search'])
  })

  it('still rejects versions newer than 3.2', async () => {
    const result = await parseSpec(document('3.3.0'))
    expect(result.ok).toBe(false)
    expect(messages(result)).toMatch(/Unsupported OpenAPI version "3\.3\.0"/)
  })
})
