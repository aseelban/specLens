import { describe, expect, it } from 'vitest'
import {
  extractEndpointContext,
  extractEndpointContextObject,
  MAX_CONTEXT_CHARS,
} from './swaggerChunker.ts'

const spec = {
  openapi: '3.0.3',
  info: { title: 'Payments API', version: '2.4.0', description: 'Pay things.' },
  servers: [
    {
      url: 'https://{region}.example.com/v1',
      variables: { region: { default: 'eu' } },
    },
  ],
  security: [{ bearerAuth: [] }],
  paths: {
    '/payments': {
      post: {
        summary: 'Create payment',
        operationId: 'createPayment',
        parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreatePaymentRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/PaymentTransaction' },
              },
            },
          },
          '400': { description: 'Bad request' },
        },
      },
      get: { summary: 'List payments', responses: {} },
    },
    '/other': {
      get: {
        summary: 'Unrelated',
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Unrelated' },
              },
            },
          },
        },
      },
    },
  },
  components: {
    parameters: {
      IdempotencyKey: {
        name: 'Idempotency-Key',
        in: 'header',
        required: true,
        schema: { type: 'string' },
      },
    },
    schemas: {
      CreatePaymentRequest: {
        type: 'object',
        required: ['amount'],
        properties: {
          amount: { type: 'integer' },
          transaction: { $ref: '#/components/schemas/PaymentTransaction' },
        },
      },
      PaymentTransaction: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          parent: { $ref: '#/components/schemas/PaymentTransaction' },
          error: { $ref: '#/components/schemas/ErrorResponse' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: { code: { type: 'string' } },
      },
      Unrelated: {
        type: 'object',
        properties: { secret: { type: 'string' } },
      },
    },
  },
}

describe('extractEndpointContext', () => {
  it('extracts only the target endpoint plus metadata', () => {
    const context = extractEndpointContextObject(spec, '/payments', 'post')

    expect(context).not.toBeNull()
    expect(context?.info).toMatchObject({ title: 'Payments API' })
    expect(context?.servers).toEqual([{ url: 'https://eu.example.com/v1' }])
    expect(context?.security).toEqual([{ bearerAuth: [] }])

    const paths = context?.paths as Record<string, Record<string, unknown>>
    expect(Object.keys(paths)).toEqual(['/payments'])
    expect(Object.keys(paths['/payments']!)).toEqual(['post'])
  })

  it('resolves nested refs up to 3 levels and stops at cycles', () => {
    const context = extractEndpointContextObject(spec, '/payments', 'POST')
    const components = context?.components as {
      schemas: Record<string, unknown>
      parameters: Record<string, unknown>
    }

    // Level 1: direct refs from the endpoint.
    expect(components.parameters.IdempotencyKey).toMatchObject({
      name: 'Idempotency-Key',
    })
    expect(components.schemas.CreatePaymentRequest).toBeTruthy()
    expect(components.schemas.PaymentTransaction).toBeTruthy()

    // Level 2+: refs inside referenced schemas.
    expect(components.schemas.ErrorResponse).toMatchObject({
      type: 'object',
    })

    // Unrelated schemas are not pulled in, and circular refs terminate.
    expect(components.schemas.Unrelated).toBeUndefined()
  })

  it('keeps operation security over global security', () => {
    const withSecurity = {
      ...spec,
      paths: {
        '/payments': {
          post: { summary: 'x', security: [], responses: {} },
        },
      },
    }

    const context = extractEndpointContextObject(
      withSecurity,
      '/payments',
      'post',
    )
    expect(context?.security).toBeUndefined()
  })

  it('returns an empty object for unknown endpoints', () => {
    expect(extractEndpointContextObject(spec, '/nope', 'get')).toBeNull()
    expect(extractEndpointContext(spec, '/payments', 'delete')).toBe('{}')
  })

  it('is deterministic', () => {
    const first = extractEndpointContext(spec, '/payments', 'post')
    const second = extractEndpointContext(spec, '/payments', 'post')
    expect(second).toBe(first)
  })

  it('strips bulky fields when the payload exceeds the budget', () => {
    const bulky = {
      ...spec,
      paths: {
        '/payments': {
          post: {
            summary: 'Create payment',
            externalDocs: { url: 'https://example.com/docs' },
            description: 'x'.repeat(9000),
            responses: {
              '201': {
                description: 'Created',
                content: {
                  'application/json': {
                    examples: { a: { value: 1 }, b: { value: 2 } },
                    schema: { $ref: '#/components/schemas/PaymentTransaction' },
                  },
                },
              },
            },
          },
        },
      },
    }

    const json = extractEndpointContext(bulky, '/payments', 'post')

    expect(json.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS)
    expect(json).not.toContain('externalDocs')
    expect(() => JSON.parse(json)).not.toThrow()
  })
})
