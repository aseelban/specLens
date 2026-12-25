import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiModel } from './core/model.ts'
import { createSpeclensQueryClient } from './ui/queryClient.ts'
import App from './App.tsx'

class FakeWorker {
  static instances: FakeWorker[] = []

  messages: Array<Record<string, unknown>> = []
  terminated = false
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null

  constructor() {
    FakeWorker.instances.push(this)
  }

  postMessage(message: Record<string, unknown>): void {
    this.messages.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent<unknown>)
  }
}

const model: ApiModel = {
  info: { title: 'Demo API', version: '1.0.0' },
  servers: [],
  tags: [],
  endpoints: [
    {
      id: 'listItems',
      operationId: 'listItems',
      method: 'get',
      path: '/items',
      summary: 'List items',
      tags: ['items'],
      parameters: [],
      responses: {},
      security: [],
      deprecated: false,
    },
  ],
  schemas: {},
  securitySchemes: {},
}

const AI_SETTINGS_KEY = 'speclens.ai.settings.v1'
const QUERY_CACHE_KEY = 'speclens.query-cache.v1'

beforeEach(() => {
  FakeWorker.instances = []
  vi.stubGlobal('Worker', FakeWorker)
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('App load different spec', () => {
  it('clears the current spec and returns to the upload home screen', async () => {
    const user = userEvent.setup()
    const client = createSpeclensQueryClient()
    localStorage.setItem(QUERY_CACHE_KEY, '{"clientState":{"queries":[]}}')
    localStorage.setItem(
      AI_SETTINGS_KEY,
      JSON.stringify({
        providerId: 'openai',
        apiKey: 'test-key',
        model: 'gpt-4.1-mini',
        baseUrl: '',
        remember: true,
      }),
    )
    localStorage.setItem('local_ai_enabled', 'true')

    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    )

    // Load a spec through the real worker hook (fake Worker transport).
    const file = new File(['openapi: 3.0.3\n'], 'demo.yaml', {
      type: 'application/yaml',
    })
    await user.upload(screen.getByLabelText(/spec file input/i), file)

    const worker = FakeWorker.instances[0]!
    expect(worker).toBeTruthy()
    await screen.findByText('Parsing and validating the spec…')

    const { act } = await import('@testing-library/react')
    act(() => worker.emit({ type: 'load-result', id: 1, ok: true, model }))

    expect(
      await screen.findByRole('heading', { name: 'Demo API' }),
    ).toBeInTheDocument()
    expect(client.getQueryData(['api-model'])).toEqual(model)

    await user.click(
      screen.getByRole('button', { name: 'Load different spec' }),
    )
    await user.click(screen.getByRole('button', { name: 'Start New Spec' }))

    // Home/upload screen is shown again.
    expect(
      await screen.findByRole('heading', {
        name: 'Turn complex OpenAPI specs into visual clarity',
      }),
    ).toBeInTheDocument()

    // Spec data is gone: worker terminated, cache cleared in memory and
    // in localStorage so a reload cannot restore it.
    expect(worker.terminated).toBe(true)
    expect(client.getQueryData(['api-model']) ?? null).toBeNull()
    expect(localStorage.getItem(QUERY_CACHE_KEY)).toBeNull()

    // BYOK settings and the Local AI flag are preserved.
    expect(localStorage.getItem(AI_SETTINGS_KEY)).toContain('test-key')
    expect(localStorage.getItem('local_ai_enabled')).toBe('true')
  })
})
