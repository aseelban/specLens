import { describe, expect, it } from 'vitest'
import petstore from '../../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from '../../core/buildModel.ts'
import type { ApiModel } from '../../core/model.ts'
import { parseSpec } from '../../core/parse.ts'
import { buildExplainApiMessages } from './explainApi.ts'
import { buildExplainEndpointMessages } from './explainEndpoint.ts'
import {
  flowsToMermaid,
  FlowsValidationError,
  parseFlowsResponse,
  type FlowsResponse,
} from './flows.ts'
import { buildSuggestFlowsMessages } from './suggestFlows.ts'
import {
  MAX_SUMMARY_ENDPOINTS,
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
