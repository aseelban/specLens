import { describe, expect, it } from 'vitest'
import { buildModel } from './buildModel.ts'
import type { ApiModel, Schema } from './model.ts'
import {
  createSeededRandom,
  DEFAULT_MOCK_SEED,
  generateMockJson,
  generateMockResponse,
  generateMockValue,
  pickSuccessResponse,
} from './mock.ts'
import { parseSpec } from './parse.ts'

const fixture = `
openapi: 3.0.3
info:
  title: Mock API
  version: 1.0.0
paths:
  /users:
    get:
      operationId: listUsers
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/User'
    post:
      operationId: createUser
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/User'
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/User'
components:
  schemas:
    Status:
      type: string
      enum: [active, paused]
    User:
      type: object
      required: [id, email, createdAt, score, status, tags]
      properties:
        id:
          type: string
          format: uuid
        email:
          type: string
          format: email
        createdAt:
          type: string
          format: date-time
        score:
          type: number
          minimum: 10
          maximum: 20
        nickname:
          type: string
          minLength: 8
          maxLength: 10
        status:
          $ref: '#/components/schemas/Status'
        tags:
          type: array
          minItems: 2
          maxItems: 2
          items:
            type: string
        fixed:
          type: string
          example: from-example
        defaulted:
          type: integer
          default: 7
`

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const model = await loadModel(fixture)

function endpoint(id: string) {
  const found = model.endpoints.find((item) => item.operationId === id)
  if (!found) throw new Error(`Endpoint ${id} missing`)
  return found
}

describe('generateMockValue', () => {
  it('respects formats, enums, ranges, lengths, examples, and defaults', () => {
    const value = generateMockValue(model, model.schemas.User) as Record<
      string,
      unknown
    >

    expect(value.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(value.email).toMatch(/^[^@]+@example\.com$/)
    expect(value.createdAt).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    )
    expect(value.score).toBeGreaterThanOrEqual(10)
    expect(value.score).toBeLessThanOrEqual(20)
    expect((value.nickname as string).length).toBeGreaterThanOrEqual(8)
    expect((value.nickname as string).length).toBeLessThanOrEqual(10)
    expect(['active', 'paused']).toContain(value.status)
    expect(value.tags).toHaveLength(2)
    expect(value.fixed).toBe('from-example')
    expect(value.defaulted).toBe(7)
  })

  it('is deterministic for a given seed', () => {
    const first = generateMockValue(model, model.schemas.User, {
      seed: DEFAULT_MOCK_SEED,
    })
    const second = generateMockValue(model, model.schemas.User, {
      seed: DEFAULT_MOCK_SEED,
    })

    expect(second).toEqual(first)
  })

  it('uses the seeded random stream deterministically', () => {
    const first = createSeededRandom(1)
    const second = createSeededRandom(1)
    const different = createSeededRandom(2)

    const firstValues = [first(), first(), first()]
    expect([second(), second(), second()]).toEqual(firstValues)
    expect([different(), different(), different()]).not.toEqual(firstValues)
  })

  it('handles nullable and recursive schemas without hanging', () => {
    const nodeSchema: Schema = {
      name: 'Node',
      kind: 'object',
      required: ['name'],
      references: ['Node'],
      properties: [
        {
          name: 'name',
          kind: 'primitive',
          type: 'string',
          required: true,
        },
        {
          name: 'child',
          kind: 'object',
          schemaName: 'Node',
          required: false,
        },
      ],
    }

    const value = generateMockValue(
      { ...model, schemas: { Node: nodeSchema } },
      nodeSchema,
      { maxDepth: 4 },
    ) as Record<string, unknown>

    expect(value.name).toEqual(expect.any(String))
    expect(value.child).toBeNull()
  })
})

describe('endpoint mock responses', () => {
  it('prefers 200/201 success responses and generates arrays from the response schema', () => {
    const list = endpoint('listUsers')
    const response = pickSuccessResponse(list)

    expect(response?.status).toBe('200')

    const mock = generateMockResponse(model, list)
    expect(mock?.status).toBe('200')
    expect(Array.isArray(mock?.value)).toBe(true)
    expect((mock?.value as unknown[]).length).toBeGreaterThan(0)

    const created = generateMockResponse(model, endpoint('createUser'))
    expect(created?.status).toBe('201')
    expect(created?.value).toMatchObject({ fixed: 'from-example' })
  })

  it('returns parseable JSON', () => {
    const json = generateMockJson(model, endpoint('createUser'))

    expect(() => JSON.parse(json)).not.toThrow()
  })
})
