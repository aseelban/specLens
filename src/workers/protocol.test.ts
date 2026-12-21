import { describe, expect, it } from 'vitest'
import type { DiagramGraphResult } from '../core/diagram.ts'
import {
  isDiagramGraphOptions,
  isWorkerRequest,
  isWorkerResponse,
  type WorkerRequest,
  type WorkerResponse,
} from './protocol.ts'

const loadRequest: WorkerRequest = {
  type: 'load',
  id: 1,
  raw: 'openapi: 3.0.3',
}

const layoutRequest: WorkerRequest = {
  type: 'layout',
  id: 2,
  options: { mode: 'schemas', tag: 'pets', focus: { schema: 'Pet', depth: 2 } },
}

const model = {
  info: { title: 'Petstore', version: '1.0.0' },
  servers: [],
  tags: [],
  endpoints: [],
  schemas: {},
  securitySchemes: {},
}

const graph = {
  nodes: [
    { id: 'schema:Pet', position: { x: 10, y: 20 } },
    { id: 'schema:Owner', position: { x: 40, y: 20 } },
  ],
  edges: [{ id: 'edge:1', source: 'schema:Pet', target: 'schema:Owner' }],
  truncated: false,
} as unknown as DiagramGraphResult

describe('worker request guards', () => {
  it('accepts typed load and layout requests', () => {
    expect(isWorkerRequest(loadRequest)).toBe(true)
    expect(isWorkerRequest(layoutRequest)).toBe(true)
    expect(
      isDiagramGraphOptions(
        layoutRequest.type === 'layout' && layoutRequest.options,
      ),
    ).toBe(true)
  })

  it('accepts endpoint-context requests', () => {
    expect(
      isWorkerRequest({
        type: 'endpoint-context',
        id: 3,
        path: '/payments',
        method: 'post',
      }),
    ).toBe(true)
    expect(
      isWorkerRequest({ type: 'endpoint-context', id: 3, path: '/payments' }),
    ).toBe(false)
  })

  it('accepts endpoint-context results', () => {
    expect(
      isWorkerResponse({
        type: 'endpoint-context-result',
        id: 3,
        ok: true,
        contextJson: '{}',
      }),
    ).toBe(true)
    expect(
      isWorkerResponse({
        type: 'endpoint-context-result',
        id: 3,
        ok: false,
        error: { message: 'No spec loaded' },
      }),
    ).toBe(true)
    expect(
      isWorkerResponse({
        type: 'endpoint-context-result',
        id: 3,
        ok: true,
      }),
    ).toBe(false)
  })

  it('rejects malformed requests', () => {
    expect(isWorkerRequest(null)).toBe(false)
    expect(isWorkerRequest({ type: 'load', raw: 'x' })).toBe(false)
    expect(isWorkerRequest({ type: 'load', id: 1.5, raw: 'x' })).toBe(false)
    expect(isWorkerRequest({ type: 'load', id: 1, raw: 42 })).toBe(false)
    expect(
      isWorkerRequest({ type: 'layout', id: 1, options: { mode: 'nope' } }),
    ).toBe(false)
    expect(
      isWorkerRequest({
        type: 'layout',
        id: 1,
        options: { mode: 'schemas', focus: { schema: 'Pet', depth: 'one' } },
      }),
    ).toBe(false)
  })
})

describe('worker response guards', () => {
  it('accepts progress, load results, and layout results', () => {
    const progress: WorkerResponse = {
      type: 'progress',
      id: 1,
      phase: 'parse',
      percent: 45,
      message: 'Parsing YAML…',
    }
    const loaded: WorkerResponse = {
      type: 'load-result',
      id: 1,
      ok: true,
      model,
    }
    const failed: WorkerResponse = {
      type: 'load-result',
      id: 1,
      ok: false,
      errors: [{ message: 'Bad spec', path: '$' }],
    }
    const laidOut: WorkerResponse = {
      type: 'layout-result',
      id: 2,
      ok: true,
      graph,
    }
    const layoutFailed: WorkerResponse = {
      type: 'layout-result',
      id: 2,
      ok: false,
      error: { message: 'Layout failed', path: '$' },
    }

    for (const message of [progress, loaded, failed, laidOut, layoutFailed]) {
      expect(isWorkerResponse(message)).toBe(true)
    }
  })

  it('rejects out-of-range progress and malformed payloads', () => {
    expect(
      isWorkerResponse({
        type: 'progress',
        id: 1,
        phase: 'parse',
        percent: 120,
        message: 'Too far',
      }),
    ).toBe(false)

    expect(
      isWorkerResponse({
        type: 'load-result',
        id: 1,
        ok: true,
        model: { info: {} },
      }),
    ).toBe(false)

    expect(
      isWorkerResponse({
        type: 'layout-result',
        id: 2,
        ok: true,
        graph: { nodes: [{ id: 'x' }], edges: [], truncated: false },
      }),
    ).toBe(false)

    expect(isWorkerResponse({ type: 'unknown', id: 1 })).toBe(false)
  })
})
