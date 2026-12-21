/**
 * Browser-only AI provider layer.
 *
 * Every provider uses plain `fetch` and streams text. Requests go directly from
 * the browser to the provider; there is no proxy or backend. API keys are sent
 * in headers only and are never included in URLs or logs.
 */

import {
  LOCAL_MODEL_ID,
  MODELS_BY_PROVIDER,
  type AiModelInfo,
} from './models.ts'
import { localAiService } from './localAiService.ts'

export type AiProviderId =
  'anthropic' | 'openai' | 'google' | 'openrouter' | 'custom' | 'local'

export type AiRole = 'system' | 'user' | 'assistant'

export type AiMessage = {
  role: AiRole
  content: string
}

export type AiCompletionOptions = {
  model?: string
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
}

export interface AiProvider {
  id: AiProviderId
  name: string
  complete(
    messages: AiMessage[],
    options?: AiCompletionOptions,
  ): AsyncIterable<string>
}

export type AiProviderConfig = {
  providerId: AiProviderId
  apiKey: string
  model: string
  baseUrl?: string
}

export type AiErrorKind =
  | 'config'
  | 'auth'
  | 'rate-limit'
  | 'network'
  | 'server'
  | 'request'
  | 'aborted'

export class AiProviderError extends Error {
  readonly kind: AiErrorKind
  readonly status?: number

  constructor(kind: AiErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'AiProviderError'
    this.kind = kind
    this.status = status
  }
}

export type AiProviderOption = {
  id: AiProviderId
  name: string
  defaultModel: string
  /** Catalog entries (id + pricing) shown in the model dropdown. */
  models: readonly AiModelInfo[]
  requiresKey: boolean
  needsBaseUrl?: boolean
  keyPlaceholder: string
  baseUrlPlaceholder?: string
}

export const AI_PROVIDER_OPTIONS: readonly AiProviderOption[] = [
  {
    id: 'local',
    name: 'Free Local AI (Browser-based — No API Key)',
    defaultModel: LOCAL_MODEL_ID,
    models: MODELS_BY_PROVIDER.local,
    requiresKey: false,
    keyPlaceholder: 'No API key needed',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    defaultModel: 'claude-sonnet-4-6',
    models: MODELS_BY_PROVIDER.anthropic,
    requiresKey: true,
    keyPlaceholder: 'sk-ant-…',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    defaultModel: 'gpt-4.1-mini',
    models: MODELS_BY_PROVIDER.openai,
    requiresKey: true,
    keyPlaceholder: 'sk-…',
  },
  {
    id: 'google',
    name: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    models: MODELS_BY_PROVIDER.google,
    requiresKey: true,
    keyPlaceholder: 'AIza…',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    defaultModel: 'openai/gpt-4.1-mini',
    models: MODELS_BY_PROVIDER.openrouter,
    requiresKey: true,
    keyPlaceholder: 'sk-or-…',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-compatible URL',
    defaultModel: 'llama3.2',
    models: MODELS_BY_PROVIDER.custom,
    requiresKey: false,
    needsBaseUrl: true,
    keyPlaceholder: 'Optional for local servers',
    baseUrlPlaceholder: 'http://localhost:11434/v1',
  },
]

export function getProviderOption(
  id: AiProviderId,
): AiProviderOption | undefined {
  return AI_PROVIDER_OPTIONS.find((option) => option.id === id)
}

/* -------------------------------------------------------------------------- */
/* Response helpers                                                           */
/* -------------------------------------------------------------------------- */

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function sanitize(text: string, apiKey: string): string {
  if (!apiKey) return text
  return text.split(apiKey).join('[redacted]')
}

function extractProviderMessage(raw: string, apiKey: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  let message = ''

  try {
    const parsed = JSON.parse(trimmed) as unknown
    const root = Array.isArray(parsed) ? asRecord(parsed[0]) : asRecord(parsed)
    const error = asRecord(root?.error)

    if (typeof error?.message === 'string') {
      message = error.message
    } else if (typeof root?.message === 'string') {
      message = root.message
    }
  } catch {
    message = trimmed
  }

  return sanitize(message, apiKey).slice(0, 300)
}

async function toResponseError(
  response: Response,
  apiKey: string,
): Promise<AiProviderError> {
  const raw = await response.text().catch(() => '')
  const detail = extractProviderMessage(raw, apiKey)
  const status = response.status

  if (status === 401 || status === 403) {
    return new AiProviderError(
      'auth',
      'The provider rejected this API key. Check the key and try again.',
      status,
    )
  }
  if (status === 429) {
    return new AiProviderError(
      'rate-limit',
      'The provider rate limit was reached. Wait a moment and try again.',
      status,
    )
  }
  if (status >= 500) {
    return new AiProviderError(
      'server',
      'The provider had a temporary server error. Try again in a moment.',
      status,
    )
  }

  return new AiProviderError(
    'request',
    `The provider rejected the request${detail ? `: ${detail}` : '.'}`,
    status,
  )
}

function toNetworkError(cause: unknown): AiProviderError {
  if (
    cause instanceof Error &&
    (cause.name === 'AbortError' || cause.name === 'TimeoutError')
  ) {
    return new AiProviderError('aborted', 'The request was cancelled.')
  }

  return new AiProviderError(
    'network',
    'The request could not reach the provider. This usually means the provider blocks direct browser requests (CORS) or the network is offline.',
  )
}

async function request(
  url: string,
  init: RequestInit,
  apiKey: string,
): Promise<Response> {
  let response: Response

  try {
    response = await fetch(url, init)
  } catch (cause) {
    throw toNetworkError(cause)
  }

  if (!response.ok) {
    throw await toResponseError(response, apiKey)
  }

  return response
}

/* -------------------------------------------------------------------------- */
/* Streaming helpers                                                          */
/* -------------------------------------------------------------------------- */

type SseEvent = {
  event?: string
  data: string
}

function parseSseEvent(raw: string): SseEvent | null {
  let event: string | undefined
  const data: string[] = []

  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      event = line.slice(6).trim()
      continue
    }
    if (line.startsWith('data:')) {
      data.push(line.slice(5).replace(/^ /, ''))
    }
  }

  return data.length > 0 ? { event, data: data.join('\n') } : null
}

async function* sseEvents(response: Response): AsyncIterable<SseEvent> {
  if (!response.body) {
    throw new AiProviderError(
      'request',
      'The provider returned an empty streaming response.',
    )
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')

    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      const raw = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const event = parseSseEvent(raw)
      if (event) yield event
      boundary = buffer.indexOf('\n\n')
    }
  }

  buffer += decoder.decode()
  const finalEvent = parseSseEvent(buffer)
  if (finalEvent) yield finalEvent
}

type ChunkExtractor = (json: unknown) => string

async function* streamText(
  response: Response,
  extractSse: ChunkExtractor,
  extractJson: ChunkExtractor,
): AsyncIterable<string> {
  const contentType = response.headers.get('content-type') ?? ''

  if (contentType.includes('text/event-stream')) {
    for await (const event of sseEvents(response)) {
      if (event.data.trim() === '[DONE]') continue

      let json: unknown
      try {
        json = JSON.parse(event.data)
      } catch {
        continue
      }

      const text = extractSse(json)
      if (text) yield text
    }
    return
  }

  const raw = await response.text()
  if (!raw.trim()) return

  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new AiProviderError(
      'request',
      'The provider returned an unexpected response format.',
    )
  }

  if (Array.isArray(json)) {
    for (const item of json) {
      const text = extractJson(item)
      if (text) yield text
    }
    return
  }

  const text = extractJson(json)
  if (text) yield text
}

/* -------------------------------------------------------------------------- */
/* Provider-specific extractors                                               */
/* -------------------------------------------------------------------------- */

function openAiText(json: unknown): string {
  const root = asRecord(json)
  const choices = Array.isArray(root?.choices) ? root.choices : []

  for (const choice of choices) {
    const item = asRecord(choice)
    const delta = asRecord(item?.delta)
    if (typeof delta?.content === 'string') return delta.content

    const message = asRecord(item?.message)
    if (typeof message?.content === 'string') return message.content
    if (typeof item?.text === 'string') return item.text
  }

  return ''
}

function anthropicText(json: unknown): string {
  const root = asRecord(json)

  if (root?.type === 'content_block_delta') {
    const delta = asRecord(root.delta)
    if (typeof delta?.text === 'string') return delta.text
  }

  if (Array.isArray(root?.content)) {
    return root.content
      .map((block) => {
        const item = asRecord(block)
        return item?.type === 'text' && typeof item.text === 'string'
          ? item.text
          : ''
      })
      .join('')
  }

  return ''
}

function geminiText(json: unknown): string {
  const root = asRecord(json)
  const candidates = Array.isArray(root?.candidates) ? root.candidates : []
  const candidate = asRecord(candidates[0])
  const content = asRecord(candidate?.content)
  const parts = Array.isArray(content?.parts) ? content.parts : []

  return parts
    .map((part) => {
      const item = asRecord(part)
      return typeof item?.text === 'string' ? item.text : ''
    })
    .join('')
}

/* -------------------------------------------------------------------------- */
/* Provider implementations                                                   */
/* -------------------------------------------------------------------------- */

function ensureMessages(messages: AiMessage[]): void {
  if (messages.length === 0) {
    throw new AiProviderError('config', 'Add at least one message.')
  }
}

function splitSystemMessages(messages: AiMessage[]): {
  system: string
  chat: AiMessage[]
} {
  return {
    system: messages
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n\n'),
    chat: messages.filter((message) => message.role !== 'system'),
  }
}

async function* completeAnthropic(
  config: AiProviderConfig,
  messages: AiMessage[],
  options?: AiCompletionOptions,
): AsyncIterable<string> {
  ensureMessages(messages)
  const { system, chat } = splitSystemMessages(messages)
  const model = options?.model?.trim() || config.model

  const response = await request(
    'https://api.anthropic.com/v1/messages',
    {
      method: 'POST',
      signal: options?.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
        // Required by Anthropic for direct browser requests.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: options?.maxTokens ?? 1024,
        stream: true,
        messages: chat.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        ...(system ? { system } : {}),
        ...(options?.temperature !== undefined
          ? { temperature: options.temperature }
          : {}),
      }),
    },
    config.apiKey,
  )

  yield* streamText(response, anthropicText, anthropicText)
}

async function* completeOpenAiCompatible(
  url: string,
  config: AiProviderConfig,
  messages: AiMessage[],
  options?: AiCompletionOptions,
): AsyncIterable<string> {
  ensureMessages(messages)
  const model = options?.model?.trim() || config.model
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }
  if (config.apiKey.trim()) {
    headers.authorization = `Bearer ${config.apiKey.trim()}`
  }

  const response = await request(
    url,
    {
      method: 'POST',
      signal: options?.signal,
      headers,
      body: JSON.stringify({
        model,
        messages: messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        stream: true,
        ...(options?.temperature !== undefined
          ? { temperature: options.temperature }
          : {}),
        ...(options?.maxTokens !== undefined
          ? { max_tokens: options.maxTokens }
          : {}),
      }),
    },
    config.apiKey,
  )

  yield* streamText(response, openAiText, openAiText)
}

function customChatUrl(baseUrl: string): string {
  let parsed: URL
  try {
    parsed = new URL(baseUrl.trim())
  } catch {
    throw new AiProviderError(
      'config',
      'Enter a valid custom base URL, for example http://localhost:11434/v1.',
    )
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AiProviderError(
      'config',
      'The custom base URL must start with http:// or https://.',
    )
  }

  const base = parsed.toString().replace(/\/+$/, '')
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`
}

async function* completeGemini(
  config: AiProviderConfig,
  messages: AiMessage[],
  options?: AiCompletionOptions,
): AsyncIterable<string> {
  ensureMessages(messages)
  const { system, chat } = splitSystemMessages(messages)
  const model = options?.model?.trim() || config.model
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:streamGenerateContent?alt=sse`

  const response = await request(
    url,
    {
      method: 'POST',
      signal: options?.signal,
      headers: {
        'content-type': 'application/json',
        // Header auth keeps the key out of the URL.
        'x-goog-api-key': config.apiKey,
      },
      body: JSON.stringify({
        contents: chat.map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }],
        })),
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        ...(options?.temperature !== undefined ||
        options?.maxTokens !== undefined
          ? {
              generationConfig: {
                ...(options.temperature !== undefined
                  ? { temperature: options.temperature }
                  : {}),
                ...(options.maxTokens !== undefined
                  ? { maxOutputTokens: options.maxTokens }
                  : {}),
              },
            }
          : {}),
      }),
    },
    config.apiKey,
  )

  yield* streamText(response, geminiText, geminiText)
}

/**
 * Create a provider for the given configuration.
 *
 * Configuration problems throw immediately. Request and network errors are
 * surfaced as {@link AiProviderError} while iterating `complete`.
 */
export function createAiProvider(config: AiProviderConfig): AiProvider {
  const option = getProviderOption(config.providerId)
  if (!option) {
    throw new AiProviderError('config', 'Choose an AI provider.')
  }
  if (!config.model.trim()) {
    throw new AiProviderError('config', 'Choose or enter a model name.')
  }
  if (option.requiresKey && !config.apiKey.trim()) {
    throw new AiProviderError(
      'config',
      'Paste an API key for the selected provider.',
    )
  }

  if (config.providerId === 'anthropic') {
    return {
      id: option.id,
      name: option.name,
      complete: (messages, options) =>
        completeAnthropic(config, messages, options),
    }
  }

  if (config.providerId === 'google') {
    return {
      id: option.id,
      name: option.name,
      complete: (messages, options) =>
        completeGemini(config, messages, options),
    }
  }

  if (config.providerId === 'local') {
    // Runs 100% in the browser via WebLLM; see localAiService.ts.
    return {
      id: option.id,
      name: option.name,
      complete: (messages, options) =>
        localAiService.generateStream(messages, options),
    }
  }

  if (config.providerId === 'custom') {
    const url = customChatUrl(config.baseUrl ?? '')
    return {
      id: option.id,
      name: option.name,
      complete: (messages, options) =>
        completeOpenAiCompatible(url, config, messages, options),
    }
  }

  const url =
    config.providerId === 'openrouter'
      ? 'https://openrouter.ai/api/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions'

  return {
    id: option.id,
    name: option.name,
    complete: (messages, options) =>
      completeOpenAiCompatible(url, config, messages, options),
  }
}
