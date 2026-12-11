import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DiagramGraphResult } from '../core/diagram.ts'
import type { ApiModel } from '../core/model.ts'
import type { WorkerResponse } from '../workers/protocol.ts'
import { useSpecWorker } from './useSpecWorker.ts'

type SentMessage = {
  type: string
  id: number
  [key: string]: unknown
}

class FakeWorker {
  static instances: FakeWorker[] = []

  readonly url: URL
  readonly options?: WorkerOptions
  messages: SentMessage[] = []
  terminated = false
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null

  constructor(url: URL, options?: WorkerOptions) {
    this.url = url
    this.options = options
    FakeWorker.instances.push(this)
  }

  postMessage(message: SentMessage): void {
    this.messages.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emit(message: WorkerResponse | unknown): void {
    this.onmessage?.({ data: message } as MessageEvent<unknown>)
  }
}

const model: ApiModel = {
  info: { title: 'Test API', version: '1.0.0' },
  servers: [],
  tags: [],
  endpoints: [],
  schemas: {},
  securitySchemes: {},
}

const emptyGraph: DiagramGraphResult = {
  nodes: [],
  edges: [],
  truncated: false,
}

beforeEach(() => {
  FakeWorker.instances = []
  vi.stubGlobal('Worker', FakeWorker)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useSpecWorker', () => {
  it('loads a spec, reports progress, and exposes the model', () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('openapi: 3.0.3'))
    expect(result.current.status).toBe('loading')

    const worker = FakeWorker.instances[0]!
    expect(worker.messages[0]).toMatchObject({
      type: 'load',
      raw: 'openapi: 3.0.3',
    })

    act(() =>
      worker.emit({
        type: 'progress',
        id: 1,
        phase: 'parse',
        percent: 42,
        message: 'Parsing YAML…',
      }),
    )
    expect(result.current.progress).toMatchObject({
      percent: 42,
      message: 'Parsing YAML…',
    })

    act(() => worker.emit({ type: 'load-result', id: 1, ok: true, model }))
    expect(result.current.status).toBe('ready')
    expect(result.current.model).toBe(model)
    expect(result.current.progress).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('surfaces parse errors', () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('bad'))
    const worker = FakeWorker.instances[0]!

    act(() =>
      worker.emit({
        type: 'load-result',
        id: 1,
        ok: false,
        errors: [{ message: 'Invalid YAML', path: '$' }],
      }),
    )

    expect(result.current.status).toBe('error')
    expect(result.current.model).toBeNull()
    expect(result.current.error).toEqual([
      { message: 'Invalid YAML', path: '$' },
    ])
  })

  it('terminates the old worker and ignores stale responses', () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('first'))
    const first = FakeWorker.instances[0]!

    act(() => result.current.load('second'))
    const second = FakeWorker.instances[1]!

    expect(first.terminated).toBe(true)
    expect(second).not.toBe(first)
    expect(result.current.status).toBe('loading')
    expect(result.current.model).toBeNull()

    // A late message from the terminated worker must not win.
    act(() => first.emit({ type: 'load-result', id: 1, ok: true, model }))
    expect(result.current.model).toBeNull()

    act(() => second.emit({ type: 'load-result', id: 2, ok: true, model }))
    expect(result.current.status).toBe('ready')
    expect(result.current.model).toBe(model)
  })

  it('lays out diagrams in the worker and resolves the request', async () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('spec'))
    const worker = FakeWorker.instances[0]!
    act(() => worker.emit({ type: 'load-result', id: 1, ok: true, model }))

    let pending!: Promise<DiagramGraphResult>
    act(() => {
      pending = result.current.layoutDiagram({
        mode: 'schemas',
        tag: 'pets',
      })
    })

    const request = worker.messages.find((message) => message.type === 'layout')
    expect(request).toMatchObject({
      type: 'layout',
      options: { mode: 'schemas', tag: 'pets' },
    })

    act(() =>
      worker.emit({
        type: 'layout-result',
        id: request!.id,
        ok: true,
        graph: emptyGraph,
      }),
    )

    await expect(pending).resolves.toEqual(emptyGraph)
  })

  it('rejects pending layout work when a new load starts', async () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('first'))
    const worker = FakeWorker.instances[0]!
    act(() => worker.emit({ type: 'load-result', id: 1, ok: true, model }))

    const pending = result.current.layoutDiagram({ mode: 'schemas' })
    const expectation = expect(pending).rejects.toThrow(/cancelled/i)

    act(() => result.current.load('second'))
    await expectation
  })

  it('turns a worker crash into an error and rejects pending layout work', async () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('spec'))
    const worker = FakeWorker.instances[0]!
    act(() => worker.emit({ type: 'load-result', id: 1, ok: true, model }))

    const pending = result.current.layoutDiagram({ mode: 'endpoints' })
    const expectation = expect(pending).rejects.toThrow(/worker exploded/i)

    act(() => {
      worker.onerror?.(new ErrorEvent('error', { message: 'worker exploded' }))
    })

    await expectation
    expect(worker.terminated).toBe(true)
    expect(result.current.status).toBe('error')
    expect(result.current.error).toEqual([
      { message: 'worker exploded', path: '$' },
    ])
  })

  it('resets back to the idle state', () => {
    const { result } = renderHook(() => useSpecWorker())

    act(() => result.current.load('spec'))
    const worker = FakeWorker.instances[0]!
    act(() => worker.emit({ type: 'load-result', id: 1, ok: true, model }))

    act(() => result.current.reset())

    expect(worker.terminated).toBe(true)
    expect(result.current.status).toBe('idle')
    expect(result.current.model).toBeNull()
    expect(result.current.error).toBeNull()
    expect(result.current.progress).toBeNull()
  })
})
