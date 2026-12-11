import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AiProviderError,
  createAiProvider,
  type AiProviderConfig,
} from './providers.ts'

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })

  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

async function collect(iterable: AsyncIterable<string>): Promise<string> {
  let text = ''
  for await (const chunk of iterable) text += chunk
  return text
}

function provider(config: Partial<AiProviderConfig> = {}) {
  return createAiProvider({
    providerId: 'openai',
    apiKey: 'test-key',
    model: 'test-model',
    ...config,
  })
}

function lastFetch() {
  const mock = vi.mocked(fetch)
  const call = mock.mock.calls.at(-1)
  if (!call) throw new Error('fetch was not called')
  return {
    url: String(call[0]),
    init: call[1] as RequestInit,
    headers: call[1]?.headers as Record<string, string>,
    body: JSON.parse(String(call[1]?.body)) as Record<string, unknown>,
  }
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Anthropic provider', () => {
  it('streams text and sends the direct-browser-access header', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      streamResponse([
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":" world"}}\n\n',
      ]),
    )

    const anthropic = provider({
      providerId: 'anthropic',
      apiKey: 'anthropic-secret',
      model: 'claude-sonnet-4-6',
    })
    const text = await collect(
      anthropic.complete([
        { role: 'system', content: 'Be concise.' },
        { role: 'user', content: 'Hi' },
      ]),
    )

    expect(text).toBe('Hello world')
    const request = lastFetch()
    expect(request.url).toBe('https://api.anthropic.com/v1/messages')
    expect(request.headers['x-api-key']).toBe('anthropic-secret')
    expect(request.headers['anthropic-version']).toBe('2023-06-01')
    expect(request.headers['anthropic-dangerous-direct-browser-access']).toBe(
      'true',
    )
    expect(request.body.system).toBe('Be concise.')
    expect(request.body.messages).toEqual([{ role: 'user', content: 'Hi' }])
    expect(request.body.stream).toBe(true)
  })
})

describe('OpenAI-compatible providers', () => {
  it('streams OpenAI chat completion chunks', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      streamResponse([
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    )

    const openai = provider({
      providerId: 'openai',
      apiKey: 'openai-secret',
      model: 'gpt-test',
    })
    const text = await collect(
      openai.complete([{ role: 'user', content: 'Hi' }]),
    )

    expect(text).toBe('Hello world')
    const request = lastFetch()
    expect(request.url).toBe('https://api.openai.com/v1/chat/completions')
    expect(request.headers.authorization).toBe('Bearer openai-secret')
    expect(request.body.model).toBe('gpt-test')
    expect(request.body.messages).toEqual([{ role: 'user', content: 'Hi' }])
    expect(request.body.stream).toBe(true)
  })

  it('streams OpenRouter chunks', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      streamResponse([
        'data: {"choices":[{"delta":{"content":"Router"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    )

    const openrouter = provider({
      providerId: 'openrouter',
      apiKey: 'router-secret',
      model: 'openai/gpt-test',
    })
    const text = await collect(
      openrouter.complete([{ role: 'user', content: 'Hi' }]),
    )

    expect(text).toBe('Router')
    const request = lastFetch()
    expect(request.url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(request.headers.authorization).toBe('Bearer router-secret')
  })

  it('supports custom OpenAI-compatible URLs and non-streaming JSON', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        choices: [{ message: { content: 'Local model' } }],
      }),
    )

    const custom = provider({
      providerId: 'custom',
      apiKey: '',
      model: 'llama3.2',
      baseUrl: 'http://localhost:11434/v1',
    })
    const text = await collect(
      custom.complete([{ role: 'user', content: 'Hi' }]),
    )

    expect(text).toBe('Local model')
    const request = lastFetch()
    expect(request.url).toBe('http://localhost:11434/v1/chat/completions')
    expect(request.headers.authorization).toBeUndefined()
  })
})

describe('Google Gemini provider', () => {
  it('streams text and keeps the key in a header, not the URL', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      streamResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":" says hi"}]}}]}\n\n',
      ]),
    )

    const gemini = provider({
      providerId: 'google',
      apiKey: 'gemini-secret',
      model: 'gemini-test',
    })
    const text = await collect(
      gemini.complete([
        { role: 'system', content: 'Be brief.' },
        { role: 'assistant', content: 'Earlier' },
        { role: 'user', content: 'Hi' },
      ]),
    )

    expect(text).toBe('Gemini says hi')
    const request = lastFetch()
    expect(request.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:streamGenerateContent?alt=sse',
    )
    expect(request.url).not.toContain('gemini-secret')
    expect(request.headers['x-goog-api-key']).toBe('gemini-secret')
    expect(request.body.contents).toEqual([
      { role: 'model', parts: [{ text: 'Earlier' }] },
      { role: 'user', parts: [{ text: 'Hi' }] },
    ])
    expect(request.body.systemInstruction).toEqual({
      parts: [{ text: 'Be brief.' }],
    })
  })
})

describe('errors', () => {
  it('maps invalid keys to a friendly auth error without leaking the key', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse(
        { error: { message: 'invalid key: super-secret-key' } },
        401,
      ),
    )

    const openai = provider({ apiKey: 'super-secret-key' })
    const error = await collect(
      openai.complete([{ role: 'user', content: 'Hi' }]),
    ).catch((cause: unknown) => cause)

    expect(error).toBeInstanceOf(AiProviderError)
    expect(error).toMatchObject({ kind: 'auth', status: 401 })
    expect((error as Error).message).not.toContain('super-secret-key')
  })

  it('maps rate limits and server failures', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({}, 429))
    const rateLimited = await collect(
      provider().complete([{ role: 'user', content: 'Hi' }]),
    ).catch((cause: unknown) => cause)
    expect(rateLimited).toMatchObject({ kind: 'rate-limit', status: 429 })

    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({}, 503))
    const server = await collect(
      provider().complete([{ role: 'user', content: 'Hi' }]),
    ).catch((cause: unknown) => cause)
    expect(server).toMatchObject({ kind: 'server', status: 503 })
  })

  it('maps fetch failures to a CORS/network message', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const error = await collect(
      provider().complete([{ role: 'user', content: 'Hi' }]),
    ).catch((cause: unknown) => cause)

    expect(error).toMatchObject({ kind: 'network' })
    expect((error as Error).message).toMatch(/CORS|network/i)
  })

  it('validates provider configuration', () => {
    expect(() =>
      createAiProvider({
        providerId: 'openai',
        apiKey: '',
        model: 'gpt-test',
      }),
    ).toThrow(/API key/i)

    expect(() =>
      createAiProvider({
        providerId: 'custom',
        apiKey: '',
        model: 'llama3.2',
        baseUrl: '',
      }),
    ).toThrow(/base URL/i)

    expect(() =>
      createAiProvider({
        providerId: 'custom',
        apiKey: '',
        model: 'llama3.2',
        baseUrl: 'ftp://localhost:11434/v1',
      }),
    ).toThrow(/http/i)
  })
})
