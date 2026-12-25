import { describe, expect, it } from 'vitest'
import petstore from '../../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from '../../core/buildModel.ts'
import type { ApiModel } from '../../core/model.ts'
import { parseSpec } from '../../core/parse.ts'
import { buildExplainApiMessages } from './explainApi.ts'
import { buildExplainEndpointMessages } from './explainEndpoint.ts'
import {
  filterFlowsByEndpoints,
  flowsToMermaid,
  FlowsValidationError,
  parseFlowsChunkResponse,
  parseFlowsResponse,
  type FlowsResponse,
} from './flows.ts'
import { buildSuggestFlowsMessages } from './suggestFlows.ts'
import {
  MAX_SUMMARY_ENDPOINTS,
  buildOverviewCatalog,
  summarizeApi,
  summarizeEndpoint,
} from './summary.ts'
import { estimateMessagesTokens, estimateTokens } from './tokens.ts'

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const model = await loadModel(petstore)

function endpoint(id: string) {
  const found = model.endpoints.find((item) => item.operationId === id)
  if (!found) throw new Error(`Endpoint ${id} missing`)
  return found
}

describe('token estimation', () => {
  it('estimates tokens from text length and message overhead', () => {
    expect(estimateTokens('')).toBe(0)
    expect(estimateTokens('abcd')).toBe(1)
    expect(estimateTokens('abcdefgh')).toBe(2)

    const total = estimateMessagesTokens([
      { role: 'system', content: 'abcd' },
      { role: 'user', content: 'abcd' },
    ])
    expect(total).toBe(1 + 4 + 1 + 4)
  })
})

describe('compact summaries', () => {
  it('builds a catalog containing every active endpoint', () => {
    const catalog = buildOverviewCatalog(model)

    expect(catalog).toContain(`API: ${model.info.title}`)
    expect(catalog).toContain('Available Endpoints:')
    for (const endpoint of model.endpoints) {
      expect(catalog).toContain(
        `${endpoint.method.toUpperCase()} ${endpoint.path}`,
      )
    }
  })

  it('summarizes the API without the raw spec and caps endpoints', () => {
    const summary = summarizeApi(model)

    expect(summary.title).toBe('Swagger Petstore')
    expect(summary.endpoints.length).toBeGreaterThan(0)
    expect(summary.endpoints.length).toBeLessThanOrEqual(MAX_SUMMARY_ENDPOINTS)
    expect(summary.endpoints[0]).toMatchObject({
      method: expect.any(String),
      path: expect.any(String),
    })

    const serialized = JSON.stringify(summary)
    expect(serialized).not.toContain('openapi: 3.0.3')
    expect(serialized).toContain('/pets')
  })

  it('summarizes only the endpoint and its dependent schemas', () => {
    const summary = summarizeEndpoint(model, endpoint('getPet'))

    expect(summary.endpoint.path).toBe('/pets/{petId}')
    expect(Object.keys(summary.schemas).sort()).toEqual(['Pet', 'PetStatus'])
    expect(summary.schemas.Pet?.fields.length).toBeGreaterThan(0)

    const serialized = JSON.stringify(summary)
    expect(serialized).not.toContain('openapi: 3.0.3')
  })
})

describe('feature message builders', () => {
  it('builds explain-API messages from a compact summary', () => {
    const messages = buildExplainApiMessages(model)

    expect(messages).toHaveLength(2)
    expect(messages[0]?.role).toBe('system')
    expect(messages[1]?.role).toBe('user')
    expect(messages[1]?.content).toContain('"title"')
    expect(messages[0]?.content).toContain('What This API Does')
    expect(messages[0]?.content).toContain('Typical Integration Lifecycle')
    expect(messages[1]?.content).toContain('complete endpoint catalog')
    expect(messages[1]?.content).toContain('GET /pets')
    expect(messages[1]?.content).not.toContain('openapi: 3.0.3')
  })

  it('builds explain-endpoint messages for one endpoint', () => {
    const messages = buildExplainEndpointMessages(model, endpoint('createPet'))

    expect(messages[1]?.content).toContain('/pets')
    expect(messages[1]?.content).toContain('Pet')
    expect(messages[1]?.content).not.toContain('openapi: 3.0.3')
  })

  it('asks for strict JSON in the flows feature', () => {
    const messages = buildSuggestFlowsMessages(model)

    expect(messages[0]?.content).toMatch(/strict JSON/i)
    expect(messages[0]?.content).toContain('"flows"')
    expect(messages[0]?.content).toContain('Cover ALL or as many endpoints')
    expect(messages[0]?.content).toContain('2+ steps')
    expect(messages[1]?.content).toContain('Complete endpoint catalog')
    expect(messages[1]?.content).toContain('GET /pets')
    expect(messages[1]?.content).not.toContain('register -> login')
  })
})

describe('flows validation and Mermaid', () => {
  const valid = {
    flows: [
      {
        name: 'Adopt a pet',
        steps: [
          { title: 'List pets', endpoint: 'GET /pets' },
          { title: 'Create pet', endpoint: 'POST /pets' },
        ],
      },
    ],
  }

  it('parses valid JSON, including code fences', () => {
    expect(parseFlowsResponse(JSON.stringify(valid))).toEqual(valid)
    expect(
      parseFlowsResponse('```json\n' + JSON.stringify(valid) + '\n```'),
    ).toEqual(valid)
    expect(
      parseFlowsResponse('[Note] Here is the JSON: ' + JSON.stringify(valid)),
    ).toEqual(valid)
  })

  it('accepts an empty chunk result but not an empty whole-API result', () => {
    expect(parseFlowsChunkResponse('{"flows":[]}')).toEqual({ flows: [] })
    expect(() => parseFlowsChunkResponse('{"flows": {}}')).toThrow(
      FlowsValidationError,
    )
  })

  it('normalizes common small-model flow shapes instead of rejecting them', () => {
    const wrapped = parseFlowsResponse(
      'Here is the flow set:\n```json\n' +
        JSON.stringify({
          workflows: {
            title: 'Buy a pet',
            steps: [
              '1. get  /pets - List available pets',
              { name: 'Adopt', method: 'post', path: '/pets' },
              { endpoint: { method: 'delete', path: '/pets/{id}' } },
            ],
          },
        }) +
        '\n```\nHope this helps {not json}',
    )
    expect(wrapped.flows).toEqual([
      {
        name: 'Buy a pet',
        steps: [
          { title: 'GET /pets', endpoint: 'GET /pets' },
          { title: 'Adopt', endpoint: 'POST /pets' },
          {
            title: 'DELETE /pets/{id}',
            endpoint: 'DELETE /pets/{id}',
          },
        ],
      },
    ])

    const bare = parseFlowsResponse(
      JSON.stringify([
        {
          name: 'Rename pet',
          steps: [
            { title: 'Read', endpoint: 'get /pets/{id} (fetch)' },
            { title: 'Rename', endpoint: '/pets/{id} PATCH' },
          ],
        },
      ]),
    )
    expect(bare.flows[0]?.steps.map((step) => step.endpoint)).toEqual([
      'GET /pets/{id}',
      'PATCH /pets/{id}',
    ])
  })

  it('accepts name-keyed flow maps and step maps', () => {
    const parsed = parseFlowsResponse(
      JSON.stringify({
        flows: {
          'Pet lifecycle': {
            steps: {
              '1': { title: 'List', method: 'GET', path: '/pets' },
              '2': { description: 'Create', endpoint: 'post /pets' },
            },
          },
        },
      }),
    )

    expect(parsed.flows).toEqual([
      {
        name: 'Pet lifecycle',
        steps: [
          { title: 'List', endpoint: 'GET /pets' },
          { title: 'Create', endpoint: 'POST /pets' },
        ],
      },
    ])
  })

  it('drops unusable flows and repairs trailing commas', () => {
    const parsed = parseFlowsResponse(
      '{"flows":[{"name":"Too short","steps":[{"title":"Only","endpoint":"GET /pets"}]},{"name":"Good","steps":[{"title":"List","endpoint":"GET /pets"},{"title":"Create","endpoint":"POST /pets",},],},],}',
    )

    expect(parsed.flows).toHaveLength(1)
    expect(parsed.flows[0]?.name).toBe('Good')
    expect(parsed.flows[0]?.steps).toHaveLength(2)
  })

  it('recovers near-JSON such as single quotes, unquoted keys, comments, and raw newlines', () => {
    const loose = `{
      // Local models often add comments or leave strings unquoted.
      flows: [
        {
          name: 'Adopt a pet',
          steps: [
            { title: 'List pets', endpoint: 'GET /pets' },
            { title: 'Create a new
pet', endpoint: 'post /pets' },
            ...
          ],
        },
      ],
    }`
    const parsed = parseFlowsResponse(loose)

    expect(parsed.flows).toEqual([
      {
        name: 'Adopt a pet',
        steps: [
          { title: 'List pets', endpoint: 'GET /pets' },
          { title: 'Create a new pet', endpoint: 'POST /pets' },
        ],
      },
    ])
  })

  it('recovers smart quotes and loose JSON after a prose bracket', () => {
    const smart = parseFlowsResponse(
      '{“flows”:[{“name”:“Buy a pet”,“steps”:[{“title”:“List”,“endpoint”:“GET /pets”},{“title”:“Create”,“endpoint”:“POST /pets”}]}]}',
    )
    expect(smart.flows[0]?.name).toBe('Buy a pet')

    const prefixed = parseFlowsResponse(
      "[Note] Here is the flow set: { flows: [ { name: 'Buy a pet', steps: [ { title: 'List', endpoint: 'GET /pets' }, { title: 'Create', endpoint: 'POST /pets' } ] } ] }",
    )
    expect(prefixed.flows[0]?.steps.map((step) => step.endpoint)).toEqual([
      'GET /pets',
      'POST /pets',
    ])
  })

  it('salvages complete flows and steps from truncated output', () => {
    const parsed = parseFlowsResponse(
      '{"flows":[{"name":"Care","steps":[{"title":"List","endpoint":"GET /pets"},{"title":"Create","endpoint":"POST /pets"},{"title":"Trunca',
    )

    expect(parsed).toEqual({
      flows: [
        {
          name: 'Care',
          steps: [
            { title: 'List', endpoint: 'GET /pets' },
            { title: 'Create', endpoint: 'POST /pets' },
          ],
        },
      ],
    })
  })

  it('accepts YAML-style flows from small models', () => {
    const parsed = parseFlowsResponse(
      `
      flows:
        - name: Adopt a pet
          steps:
            - title: List pets
              endpoint: GET /pets
            - title: Create pet
              endpoint: POST /pets
      `,
    )

    expect(parsed.flows).toEqual([
      {
        name: 'Adopt a pet',
        steps: [
          { title: 'List pets', endpoint: 'GET /pets' },
          { title: 'Create pet', endpoint: 'POST /pets' },
        ],
      },
    ])
  })

  it('rejects invalid JSON and invalid shapes', () => {
    expect(() => parseFlowsResponse('not json')).toThrow(FlowsValidationError)
    expect(() => parseFlowsResponse('{"flows":[]}')).toThrow(
      FlowsValidationError,
    )
    expect(() =>
      parseFlowsResponse('{"flows":[{"name":"x","steps":[]}]}'),
    ).toThrow(FlowsValidationError)
  })

  it('removes hallucinated endpoints before rendering', () => {
    const response = parseFlowsResponse(
      JSON.stringify({
        flows: [
          {
            name: 'Pet flow',
            steps: [
              { title: 'List pets', endpoint: 'GET /pets' },
              { title: 'Create pet', endpoint: 'POST /pets' },
              { title: 'Login', endpoint: 'POST /admin/v2/login' },
            ],
          },
        ],
      }),
    )

    const filtered = filterFlowsByEndpoints(response, model.endpoints)

    expect(filtered?.flows[0]?.steps).toEqual([
      { title: 'List pets', endpoint: 'GET /pets' },
      { title: 'Create pet', endpoint: 'POST /pets' },
    ])
    expect(flowsToMermaid(filtered!, 'sequence')).not.toContain('login')
  })

  it('resolves path-only steps and method casing against real endpoints', () => {
    const response = parseFlowsResponse(
      JSON.stringify({
        flows: [
          {
            name: 'Pet flow',
            steps: [
              { title: 'List', endpoint: '/pets' },
              { title: 'Create', endpoint: 'post /orders - add an order' },
            ],
          },
        ],
      }),
    )

    const filtered = filterFlowsByEndpoints(response, [
      { method: 'get', path: '/pets' },
      { method: 'post', path: '/orders' },
    ] as const)
    expect(filtered?.flows[0]?.steps.map((step) => step.endpoint)).toEqual([
      'GET /pets',
      'POST /orders',
    ])
  })

  it('resolves decorated endpoints, base paths, URLs, template names, and operation ids', () => {
    const response = parseFlowsResponse(
      JSON.stringify({
        flows: [
          {
            name: 'Full lifecycle',
            steps: [
              {
                title: 'List pets',
                endpoint: '[pets] GET /pets : List pets (listPets)',
              },
              {
                title: 'Create pet',
                endpoint: 'POST https://petstore.swagger.io/v2/pets',
              },
              {
                title: 'Read pet',
                endpoint: 'Endpoint: GET /v2/pets/{id}/',
              },
              {
                title: 'Delete pet',
                endpoint: 'delete /pets/:petId',
              },
              { title: 'Fetch via operation id', endpoint: 'GET getPet' },
              { title: 'Create via operation id', endpoint: 'createPet' },
              { title: 'Method field', endpoint: 'GET', path: '/pets' },
              { title: 'Method key', endpoint: { GET: '/pets/{petId}' } },
              {
                title: 'Operation object',
                endpoint: { operationId: 'listPets' },
              },
              { title: 'Dollar template', endpoint: 'GET /v2/pets/${petId}' },
            ],
          },
        ],
      }),
    )

    const filtered = filterFlowsByEndpoints(response, model.endpoints)

    expect(filtered?.flows[0]?.steps.map((step) => step.endpoint)).toEqual([
      'GET /pets',
      'POST /pets',
      'GET /pets/{petId}',
      'DELETE /pets/{petId}',
      'GET /pets/{petId}',
      'POST /pets',
      'GET /pets',
      'GET /pets/{petId}',
      'GET /pets',
      'GET /pets/{petId}',
    ])
  })

  it('uses step wording to pick the right method for path-only steps', () => {
    const response = parseFlowsResponse(
      JSON.stringify({
        flows: [
          {
            name: 'Browse and manage',
            steps: [
              { title: 'List pets', endpoint: '/pets' },
              { title: 'Create a pet', endpoint: '/pets' },
              { title: 'Get a pet by id', endpoint: '/pets/{id}' },
              { title: 'Delete a pet', endpoint: '/pets/{id}' },
            ],
          },
        ],
      }),
    )

    const filtered = filterFlowsByEndpoints(response, model.endpoints)

    expect(filtered?.flows[0]?.steps.map((step) => step.endpoint)).toEqual([
      'GET /pets',
      'POST /pets',
      'GET /pets/{petId}',
      'DELETE /pets/{petId}',
    ])
  })

  it('still rejects invented endpoints and unsupported methods', () => {
    const response = parseFlowsResponse(
      JSON.stringify({
        flows: [
          {
            name: 'Invented',
            steps: [
              { title: 'Login', endpoint: 'POST /admin/v2/login' },
              { title: 'Bad method', endpoint: 'POST /pets/{petId}' },
              { title: 'Also invented', endpoint: '/not-in-catalog' },
            ],
          },
        ],
      }),
    )

    expect(filterFlowsByEndpoints(response, model.endpoints)).toBeNull()
  })

  it('renders flowchart and sequence Mermaid diagrams', () => {
    const response = parseFlowsResponse(JSON.stringify(valid))

    const flowchart = flowsToMermaid(response, 'flowchart')
    expect(flowchart).toContain('flowchart TD')
    expect(flowchart).toContain('GET /pets')
    expect(flowchart).toContain('-->')

    const sequence = flowsToMermaid(response, 'sequence')
    expect(sequence).toContain('sequenceDiagram')
    expect(sequence).toContain('User->>API:')
  })

  it('escapes unsafe label content', () => {
    const response: FlowsResponse = {
      flows: [
        {
          name: 'Unsafe " <script>',
          steps: [{ title: 'Say "hi" <b>', endpoint: 'GET /pets' }],
        },
      ],
    }

    const mermaid = flowsToMermaid(response)
    expect(mermaid).toContain('#quot;')
    expect(mermaid).toContain('&lt;script&gt;')
    expect(mermaid).not.toContain('<script>')
  })
})
