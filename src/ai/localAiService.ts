/**
 * Free in-browser AI via WebLLM (`@mlc-ai/web-llm`).
 *
 * The model is downloaded on demand (never on page load) and runs entirely
 * on the user's device with WebGPU — no backend, no account, no API key.
 * This class implements the same completion surface as the BYOK providers
 * in `providers.ts`, so callers can swap providers transparently.
 */

import { LOCAL_MODEL_ID } from './models.ts'
import {
  AiProviderError,
  type AiCompletionOptions,
  type AiMessage,
} from './providers.ts'

export type LocalAiState =
  'idle' | 'checking' | 'downloading' | 'ready' | 'error' | 'unsupported'

export type LocalAiProgress = {
  /** 0..1 fraction from WebLLM. */
  fraction: number
  /** 0..100 for display. */
  percentage: number
  text: string
  timeElapsed: number
}

export type LocalAiSnapshot = {
  state: LocalAiState
  progress: LocalAiProgress | null
  error: string | null
  modelId: string
}

/** localStorage flag: the model finished downloading at least once. */
export const LOCAL_AI_ENABLED_KEY = 'local_ai_enabled'

/** WebLLM needs at least this many storage buffers per shader stage. */
export const REQUIRED_STORAGE_BUFFERS_PER_SHADER_STAGE = 10

export type LocalAiSupport =
  | { supported: true; isFirefox: boolean }
  | { supported: false; reason: 'no_webgpu'; isFirefox: boolean }
  | { supported: false; reason: 'no_adapter'; isFirefox: boolean }
  | {
      supported: false
      reason: 'insufficient_limits'
      currentLimit: number
      isFirefox: boolean
    }

function detectFirefox(): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      navigator.userAgent.toLowerCase().includes('firefox')
    )
  } catch {
    return false
  }
}

/**
 * Strict WebGPU capability + limits check, run before any download.
 * Firefox passes a basic `navigator.gpu` check but caps
 * `maxStorageBuffersPerShaderStage` below WebLLM's requirement, which used
 * to crash at runtime after the ~1.1GB download.
 */
export async function checkLocalAiSupport(): Promise<LocalAiSupport> {
  const isFirefox = detectFirefox()

  if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
    return { supported: false, reason: 'no_webgpu', isFirefox }
  }

  const gpu = (navigator as unknown as Record<string, unknown>).gpu as
    { requestAdapter?: () => Promise<unknown> } | undefined
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return { supported: false, reason: 'no_webgpu', isFirefox }
  }

  let adapter: unknown
  try {
    adapter = await gpu.requestAdapter()
  } catch {
    return { supported: false, reason: 'no_adapter', isFirefox }
  }
  if (!adapter) {
    return { supported: false, reason: 'no_adapter', isFirefox }
  }

  const limits = (adapter as { limits?: Record<string, unknown> }).limits
  const currentLimit =
    typeof limits?.maxStorageBuffersPerShaderStage === 'number'
      ? limits.maxStorageBuffersPerShaderStage
      : undefined

  if (
    currentLimit !== undefined &&
    currentLimit < REQUIRED_STORAGE_BUFFERS_PER_SHADER_STAGE
  ) {
    return {
      supported: false,
      reason: 'insufficient_limits',
      currentLimit,
      isFirefox,
    }
  }

  return { supported: true, isFirefox }
}

/** Human-friendly English explanation for an unsupported result. */
export function unsupportedMessage(support: LocalAiSupport): string {
  if (support.supported) return ''

  if (support.reason === 'insufficient_limits') {
    return (
      `Local In-Browser AI is not supported in this browser. Your browser's ` +
      `WebGPU engine limits shader storage buffers to ${support.currentLimit} ` +
      `(10 required by WebLLM)${support.isFirefox ? ' — a known limitation in Firefox and older integrated GPUs' : ' — a known limitation of some browsers and older integrated GPUs'}. ` +
      'How to use AI for free: switch to Chrome, Edge, or Brave for local browser AI, or use the Bring Your Own Key (BYOK) tab with a free API key from Google AI Studio (Gemini) or OpenRouter.'
    )
  }

  return (
    'WebGPU Hardware Acceleration Unavailable. Your current browser or device ' +
    'does not have WebGPU enabled. Please enable hardware acceleration in your ' +
    'browser settings, try a Chromium-based browser (Chrome/Edge), or switch ' +
    'to the BYOK (API Key) option.'
  )
}

type WebLlmEngine = {
  chat: {
    completions: {
      create: (request: {
        messages: AiMessage[]
        stream: true
        temperature?: number
        max_tokens?: number
      }) => Promise<AsyncIterable<unknown>>
    }
  }
  unload: () => Promise<void>
}

type WebLlmModule = {
  CreateMLCEngine: (
    modelId: string,
    config?: {
      initProgressCallback?: (report: {
        progress: number
        timeElapsed: number
        text: string
      }) => void
    },
  ) => Promise<WebLlmEngine>
}

function storageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(key)
      : null
  } catch {
    return null
  }
}

function storageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage may be unavailable; the in-memory state still works.
  }
}

function storageRemove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Ignore storage failures.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractDeltaText(chunk: unknown): string {
  if (!isRecord(chunk)) return ''
  const choices = Array.isArray(chunk.choices) ? chunk.choices : []
  for (const choice of choices) {
    const record = isRecord(choice) ? choice : undefined
    const delta = record && isRecord(record.delta) ? record.delta : undefined
    if (typeof delta?.content === 'string') return delta.content
    const message =
      record && isRecord(record.message) ? record.message : undefined
    if (typeof message?.content === 'string') return message.content
  }
  return ''
}

export class LocalAiService {
  private engine: WebLlmEngine | null = null
  private initPromise: Promise<boolean> | null = null
  private listeners = new Set<() => void>()
  private snapshot: LocalAiSnapshot = {
    state: 'idle',
    progress: null,
    error: null,
    modelId: LOCAL_MODEL_ID,
  }

  getState(): LocalAiSnapshot {
    return this.snapshot
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** True when the model finished downloading on a previous visit. */
  hasCachedModel(): boolean {
    return storageGet(LOCAL_AI_ENABLED_KEY) === 'true'
  }

  private setSnapshot(partial: Partial<LocalAiSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial }
    for (const listener of this.listeners) listener()
  }

  /**
   * Strict WebGPU limits check only; does not download anything.
   * Updates the service state to `unsupported` when the check fails.
   */
  async checkSupport(): Promise<LocalAiSupport> {
    this.setSnapshot({ state: 'checking', error: null })
    const support = await checkLocalAiSupport()
    if (!support.supported) {
      this.setSnapshot({
        state: 'unsupported',
        progress: null,
        error: unsupportedMessage(support),
      })
      return support
    }
    this.setSnapshot({ state: this.engine ? 'ready' : 'idle', error: null })
    return support
  }

  /**
   * Load the model into memory, downloading it on first use.
   * Only call this from an explicit user action (button click).
   * Resolves `false` (and sets state) when unsupported or on failure.
   */
  initialize(): Promise<boolean> {
    if (this.engine && this.snapshot.state === 'ready') {
      return Promise.resolve(true)
    }
    if (this.initPromise) return this.initPromise

    this.initPromise = this.initializeInternal().finally(() => {
      this.initPromise = null
    })
    return this.initPromise
  }

  private async initializeInternal(): Promise<boolean> {
    this.setSnapshot({ state: 'checking', progress: null, error: null })

    const support = await checkLocalAiSupport()
    if (!support.supported) {
      this.setSnapshot({
        state: 'unsupported',
        progress: null,
        error: unsupportedMessage(support),
      })
      return false
    }

    this.setSnapshot({ state: 'downloading', error: null })

    try {
      const webllm =
        (await import('@mlc-ai/web-llm')) as unknown as WebLlmModule
      const engine = await webllm.CreateMLCEngine(LOCAL_MODEL_ID, {
        initProgressCallback: (report) => {
          const fraction = Math.max(0, Math.min(1, report.progress))
          this.setSnapshot({
            state: 'downloading',
            progress: {
              fraction,
              percentage: Math.round(fraction * 100),
              text: report.text,
              timeElapsed: report.timeElapsed,
            },
          })
        },
      })

      this.engine = engine
      storageSet(LOCAL_AI_ENABLED_KEY, 'true')
      this.setSnapshot({
        state: 'ready',
        progress: {
          fraction: 1,
          percentage: 100,
          text: 'Model ready.',
          timeElapsed: this.snapshot.progress?.timeElapsed ?? 0,
        },
        error: null,
      })
      return true
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : 'The local model could not be loaded.'
      this.setSnapshot({ state: 'error', progress: null, error: message })
      return false
    }
  }

  /** Free the model from GPU/CPU memory. The download stays cached. */
  async unloadModel(): Promise<void> {
    const engine = this.engine
    this.engine = null
    storageRemove(LOCAL_AI_ENABLED_KEY)
    this.setSnapshot({
      state: 'idle',
      progress: null,
      error: null,
    })

    if (engine) {
      try {
        await engine.unload()
      } catch {
        // Already released; nothing else to do.
      }
    }
  }

  /** Reset to idle (used by tests and sign-out style flows). */
  async reset(): Promise<void> {
    await this.unloadModel()
    this.listeners.clear()
  }

  get isReady(): boolean {
    return this.snapshot.state === 'ready' && this.engine !== null
  }

  /**
   * Stream a completion from the loaded model. Implements the same
   * contract as the BYOK providers (`AiProvider.complete`).
   */
  async *generateStream(
    messages: AiMessage[],
    options?: AiCompletionOptions,
  ): AsyncIterable<string> {
    if (!this.engine) {
      throw new AiProviderError(
        'config',
        'Local AI is not loaded yet. Open AI settings and choose "Activate & Download Model" first.',
      )
    }
    if (messages.length === 0) {
      throw new AiProviderError('config', 'Add at least one message.')
    }

    const stream = await this.engine.chat.completions.create({
      messages,
      stream: true,
      ...(options?.temperature !== undefined
        ? { temperature: options.temperature }
        : {}),
      ...(options?.maxTokens !== undefined
        ? { max_tokens: options.maxTokens }
        : {}),
    })

    for await (const chunk of stream) {
      if (options?.signal?.aborted) {
        throw new AiProviderError('aborted', 'The request was cancelled.')
      }
      const text = extractDeltaText(chunk)
      if (text) yield text
    }
  }
}

/** App-wide singleton: one engine, one download. */
export const localAiService = new LocalAiService()
