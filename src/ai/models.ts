/**
 * Model catalog with USD pricing per 1M tokens, per provider.
 *
 * Prices are standard-tier list prices checked against provider pricing
 * pages (Anthropic, OpenAI, Google). OpenRouter additionally supports
 * fetching its live catalog, since it hosts hundreds of models whose prices
 * change often. Where a price is not listed, the UI shows "—" instead of a
 * guessed number.
 */

import type { AiProviderId } from './providers.ts'

export type AiModelInfo = {
  /** Provider model id sent in API requests. */
  id: string
  name: string
  inputUsdPer1M?: number
  outputUsdPer1M?: number
  cachedInputUsdPer1M?: number
  contextWindowTokens?: number
  note?: string
}

const anthropicModels: AiModelInfo[] = [
  {
    id: 'claude-fable-5-2',
    name: 'Claude Fable 5.2',
    inputUsdPer1M: 8,
    outputUsdPer1M: 40,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-mythos-5-2',
    name: 'Claude Mythos 5.2',
    inputUsdPer1M: 8,
    outputUsdPer1M: 40,
    contextWindowTokens: 1_000_000,
    note: 'Limited availability',
  },
  {
    id: 'claude-fable-5-1',
    name: 'Claude Fable 5.1',
    inputUsdPer1M: 10,
    outputUsdPer1M: 50,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-mythos-5-1',
    name: 'Claude Mythos 5.1',
    inputUsdPer1M: 10,
    outputUsdPer1M: 50,
    contextWindowTokens: 1_000_000,
    note: 'Limited availability',
  },
  {
    id: 'claude-fable-5',
    name: 'Claude Fable 5',
    inputUsdPer1M: 10,
    outputUsdPer1M: 50,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-mythos-5',
    name: 'Claude Mythos 5',
    inputUsdPer1M: 10,
    outputUsdPer1M: 50,
    contextWindowTokens: 1_000_000,
    note: 'Limited availability',
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    inputUsdPer1M: 4,
    outputUsdPer1M: 20,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-opus-5',
    name: 'Claude Opus 5',
    inputUsdPer1M: 5,
    outputUsdPer1M: 25,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-opus-4-8',
    name: 'Claude Opus 4.8',
    inputUsdPer1M: 5,
    outputUsdPer1M: 25,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-opus-4-7',
    name: 'Claude Opus 4.7',
    inputUsdPer1M: 5,
    outputUsdPer1M: 25,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-opus-4-6',
    name: 'Claude Opus 4.6',
    inputUsdPer1M: 5,
    outputUsdPer1M: 25,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-opus-4-5',
    name: 'Claude Opus 4.5',
    inputUsdPer1M: 5,
    outputUsdPer1M: 25,
    contextWindowTokens: 200_000,
  },
  {
    id: 'claude-opus-4-1',
    name: 'Claude Opus 4.1',
    inputUsdPer1M: 15,
    outputUsdPer1M: 75,
    contextWindowTokens: 200_000,
    note: 'Retired',
  },
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    inputUsdPer1M: 2,
    outputUsdPer1M: 10,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-sonnet-5',
    name: 'Claude Sonnet 5',
    inputUsdPer1M: 2,
    outputUsdPer1M: 10,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    inputUsdPer1M: 3,
    outputUsdPer1M: 15,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'claude-sonnet-4-5',
    name: 'Claude Sonnet 4.5',
    inputUsdPer1M: 3,
    outputUsdPer1M: 15,
    contextWindowTokens: 200_000,
  },
  {
    id: 'claude-sonnet-4',
    name: 'Claude Sonnet 4',
    inputUsdPer1M: 3,
    outputUsdPer1M: 15,
    contextWindowTokens: 200_000,
    note: 'Retired',
  },
  {
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.5,
    note: 'Prompts up to 100K tokens; higher above that',
  },
  {
    id: 'claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    inputUsdPer1M: 1,
    outputUsdPer1M: 5,
    contextWindowTokens: 200_000,
  },
]

const openAiModels: AiModelInfo[] = [
  {
    id: 'gpt-6.3-astra',
    name: 'GPT-6.3 Astra',
    inputUsdPer1M: 8,
    outputUsdPer1M: 40,
    cachedInputUsdPer1M: 0.4,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    inputUsdPer1M: 8,
    outputUsdPer1M: 40,
    cachedInputUsdPer1M: 0.4,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    inputUsdPer1M: 10,
    outputUsdPer1M: 50,
    cachedInputUsdPer1M: 1,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    inputUsdPer1M: 2,
    outputUsdPer1M: 10,
    cachedInputUsdPer1M: 0.1,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    inputUsdPer1M: 2,
    outputUsdPer1M: 10,
    cachedInputUsdPer1M: 0.1,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6-sol',
    name: 'GPT-6 Sol',
    inputUsdPer1M: 2,
    outputUsdPer1M: 10,
    cachedInputUsdPer1M: 0.2,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    inputUsdPer1M: 1,
    outputUsdPer1M: 5,
    cachedInputUsdPer1M: 0.05,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.5,
    cachedInputUsdPer1M: 0.01,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-5.6-sol',
    name: 'GPT-5.6 Sol',
    inputUsdPer1M: 5,
    outputUsdPer1M: 30,
    cachedInputUsdPer1M: 0.5,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-5.6-terra',
    name: 'GPT-5.6 Terra',
    inputUsdPer1M: 2,
    outputUsdPer1M: 12,
    cachedInputUsdPer1M: 0.2,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-5.6-luna',
    name: 'GPT-5.6 Luna',
    inputUsdPer1M: 0.2,
    outputUsdPer1M: 1.2,
    cachedInputUsdPer1M: 0.02,
    note: 'Short context; long-context rates higher',
  },
  {
    id: 'gpt-5.5',
    name: 'GPT-5.5',
    inputUsdPer1M: 5,
    outputUsdPer1M: 30,
    cachedInputUsdPer1M: 0.5,
    note: 'Under 272K context; higher above',
  },
  {
    id: 'gpt-5.5-pro',
    name: 'GPT-5.5 Pro',
    inputUsdPer1M: 30,
    outputUsdPer1M: 180,
    note: 'Under 272K context; higher above',
  },
  {
    id: 'gpt-5.4',
    name: 'GPT-5.4',
    inputUsdPer1M: 2.5,
    outputUsdPer1M: 15,
    cachedInputUsdPer1M: 0.25,
    note: 'Under 272K context; higher above',
  },
  {
    id: 'gpt-5.4-pro',
    name: 'GPT-5.4 Pro',
    inputUsdPer1M: 30,
    outputUsdPer1M: 180,
    note: 'Under 272K context; higher above',
  },
  {
    id: 'gpt-5.4-mini',
    name: 'GPT-5.4 Mini',
    inputUsdPer1M: 0.75,
    outputUsdPer1M: 4.5,
    cachedInputUsdPer1M: 0.075,
  },
  {
    id: 'gpt-5.4-nano',
    name: 'GPT-5.4 Nano',
    inputUsdPer1M: 0.2,
    outputUsdPer1M: 1.25,
    cachedInputUsdPer1M: 0.02,
  },
  {
    id: 'gpt-5.3-codex',
    name: 'GPT-5.3 Codex',
    inputUsdPer1M: 1.75,
    outputUsdPer1M: 14,
    cachedInputUsdPer1M: 0.175,
  },
  {
    id: 'gpt-5.2',
    name: 'GPT-5.2',
    inputUsdPer1M: 1.75,
    outputUsdPer1M: 14,
    cachedInputUsdPer1M: 0.175,
  },
  {
    id: 'gpt-5.2-pro',
    name: 'GPT-5.2 Pro',
    inputUsdPer1M: 21,
    outputUsdPer1M: 168,
  },
  {
    id: 'gpt-5.1',
    name: 'GPT-5.1',
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 10,
    cachedInputUsdPer1M: 0.125,
  },
  {
    id: 'gpt-4.1',
    name: 'GPT-4.1',
    inputUsdPer1M: 2,
    outputUsdPer1M: 8,
    cachedInputUsdPer1M: 0.5,
  },
  {
    id: 'gpt-4.1-mini',
    name: 'GPT-4.1 Mini',
    inputUsdPer1M: 0.4,
    outputUsdPer1M: 1.6,
    cachedInputUsdPer1M: 0.1,
  },
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    inputUsdPer1M: 2.5,
    outputUsdPer1M: 10,
    cachedInputUsdPer1M: 1.25,
  },
  {
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    inputUsdPer1M: 0.15,
    outputUsdPer1M: 0.6,
    cachedInputUsdPer1M: 0.075,
  },
]

const googleModels: AiModelInfo[] = [
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    inputUsdPer1M: 4,
    outputUsdPer1M: 20,
    contextWindowTokens: 1_000_000,
    note: 'Includes thinking tokens',
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    inputUsdPer1M: 3,
    outputUsdPer1M: 15,
    contextWindowTokens: 1_000_000,
    note: 'Includes thinking tokens',
  },
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    inputUsdPer1M: 1.5,
    outputUsdPer1M: 7.5,
    contextWindowTokens: 1_000_000,
    note: 'Includes thinking tokens',
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    inputUsdPer1M: 1.5,
    outputUsdPer1M: 7.5,
    contextWindowTokens: 1_000_000,
    note: 'Includes thinking tokens',
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    contextWindowTokens: 1_000_000,
    note: 'Check Google pricing',
  },
  {
    id: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash',
    contextWindowTokens: 1_000_000,
    note: 'Check Google pricing',
  },
  {
    id: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro Preview',
    contextWindowTokens: 1_000_000,
    note: 'Check Google pricing',
  },
  {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash Preview',
    contextWindowTokens: 1_000_000,
    note: 'Check Google pricing',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 10,
    contextWindowTokens: 1_000_000,
    note: 'Rates above 200K context are higher',
  },
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    inputUsdPer1M: 0.3,
    outputUsdPer1M: 2.5,
    contextWindowTokens: 1_000_000,
  },
  {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash-Lite',
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.4,
    contextWindowTokens: 1_000_000,
  },
]

const openRouterFallbackModels: AiModelInfo[] = [
  {
    id: 'openai/gpt-4.1-mini',
    name: 'OpenAI GPT-4.1 Mini',
    inputUsdPer1M: 0.4,
    outputUsdPer1M: 1.6,
  },
  {
    id: 'openai/gpt-4.1',
    name: 'OpenAI GPT-4.1',
    inputUsdPer1M: 2,
    outputUsdPer1M: 8,
  },
  {
    id: 'anthropic/claude-sonnet-4',
    name: 'Anthropic Claude Sonnet 4',
    inputUsdPer1M: 3,
    outputUsdPer1M: 15,
  },
  {
    id: 'anthropic/claude-haiku-4.5',
    name: 'Anthropic Claude Haiku 4.5',
    inputUsdPer1M: 1,
    outputUsdPer1M: 5,
  },
  {
    id: 'google/gemini-2.5-flash',
    name: 'Google Gemini 2.5 Flash',
    inputUsdPer1M: 0.3,
    outputUsdPer1M: 2.5,
  },
  {
    id: 'google/gemini-2.5-pro',
    name: 'Google Gemini 2.5 Pro',
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 10,
  },
  {
    id: 'deepseek/deepseek-chat',
    name: 'DeepSeek Chat',
    inputUsdPer1M: 0.27,
    outputUsdPer1M: 1.1,
  },
  {
    id: 'meta-llama/llama-4-maverick',
    name: 'Meta Llama 4 Maverick',
    inputUsdPer1M: 0.2,
    outputUsdPer1M: 0.6,
  },
]

/** Primary free local (WebLLM) model, downloaded on demand into the browser. */
export const LOCAL_MODEL_ID = 'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC'

const localModels: AiModelInfo[] = [
  {
    id: LOCAL_MODEL_ID,
    name: 'Qwen2.5-Coder 1.5B Instruct (local)',
    inputUsdPer1M: 0,
    outputUsdPer1M: 0,
    contextWindowTokens: 32_768,
    note: 'Runs on your device · ~1.1GB one-time download',
  },
]

const customModels: AiModelInfo[] = [
  { id: 'llama3.2', name: 'Llama 3.2 (local)', note: 'Runs on your server' },
  {
    id: 'qwen2.5-coder',
    name: 'Qwen 2.5 Coder (local)',
    note: 'Runs on your server',
  },
  { id: 'mistral', name: 'Mistral (local)', note: 'Runs on your server' },
  { id: 'gemma3', name: 'Gemma 3 (local)', note: 'Runs on your server' },
  { id: 'phi4', name: 'Phi-4 (local)', note: 'Runs on your server' },
  {
    id: 'deepseek-r1',
    name: 'DeepSeek R1 (local)',
    note: 'Runs on your server',
  },
]

/** Static catalogs shown in the model dropdown. OpenRouter merges a live list. */
export const MODELS_BY_PROVIDER: Record<AiProviderId, readonly AiModelInfo[]> =
  {
    anthropic: anthropicModels,
    openai: openAiModels,
    google: googleModels,
    openrouter: openRouterFallbackModels,
    custom: customModels,
    local: localModels,
  }

export function getModelInfo(
  providerId: AiProviderId | undefined,
  modelId: string | undefined,
): AiModelInfo | undefined {
  if (!providerId || !modelId) return undefined
  return MODELS_BY_PROVIDER[providerId]?.find((model) => model.id === modelId)
}

/** `$8`, `$0.40`, `$0.125`, `Free`, or `—` when the price is not listed. */
export function formatUsdPer1M(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—'
  if (value === 0) return 'Free'
  const trimmed = value.toFixed(4).replace(/\.?0+$/, '')
  return `$${trimmed}`
}

export function formatContextWindow(tokens: number | undefined): string {
  if (!tokens) return ''
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`
  }
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`
  return String(tokens)
}

/** Dropdown label with prices, e.g. `GPT-4.1 Mini — $0.40 in / $1.60 out per 1M`. */
export function modelOptionLabel(model: AiModelInfo): string {
  const parts: string[] = []

  if (model.inputUsdPer1M !== undefined) {
    parts.push(`${formatUsdPer1M(model.inputUsdPer1M)} in`)
  }
  if (model.outputUsdPer1M !== undefined) {
    parts.push(`${formatUsdPer1M(model.outputUsdPer1M)} out`)
  }

  const price =
    parts.length > 0 ? ` — ${parts.join(' / ')} per 1M` : ' — pricing varies'
  const context = formatContextWindow(model.contextWindowTokens)
  const contextText = context ? ` · ${context} ctx` : ''

  return `${model.name}${price}${contextText}`
}

/** One-line pricing/context summary for the selected model. */
export function modelDetailLine(model: AiModelInfo): string {
  const parts: string[] = []

  if (model.inputUsdPer1M !== undefined) {
    parts.push(`Input ${formatUsdPer1M(model.inputUsdPer1M)} / 1M tokens`)
  }
  if (model.outputUsdPer1M !== undefined) {
    parts.push(`Output ${formatUsdPer1M(model.outputUsdPer1M)} / 1M tokens`)
  }
  const context = formatContextWindow(model.contextWindowTokens)
  if (context) parts.push(`${context} context`)
  if (model.note) parts.push(model.note)

  return parts.length > 0
    ? parts.join(' · ')
    : 'Pricing depends on the provider'
}

/* -------------------------------------------------------------------------- */
/* OpenRouter live catalog                                                    */
/* -------------------------------------------------------------------------- */

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function perTokenToPer1M(value: unknown): number | undefined {
  const number =
    typeof value === 'string'
      ? Number(value)
      : typeof value === 'number'
        ? value
        : undefined
  if (number === undefined || !Number.isFinite(number) || number < 0) {
    return undefined
  }
  if (number === 0) return 0
  return number * 1_000_000
}

/** Parse `GET https://openrouter.ai/api/v1/models` into catalog entries. */
export function parseOpenRouterModels(json: unknown): AiModelInfo[] {
  const root = asRecord(json)
  const data = Array.isArray(root?.data) ? root.data : []
  const models: AiModelInfo[] = []

  for (const item of data) {
    const record = asRecord(item)
    const id = typeof record?.id === 'string' ? record.id : ''
    if (!id) continue

    const pricing = asRecord(record?.pricing)
    const context =
      typeof record?.context_length === 'number' &&
      Number.isFinite(record.context_length) &&
      record.context_length > 0
        ? record.context_length
        : undefined

    models.push({
      id,
      name: typeof record?.name === 'string' && record.name ? record.name : id,
      inputUsdPer1M: perTokenToPer1M(pricing?.prompt),
      outputUsdPer1M: perTokenToPer1M(pricing?.completion),
      contextWindowTokens: context,
    })
  }

  return models.sort((a, b) => a.name.localeCompare(b.name))
}

/** Fetch OpenRouter's live model catalog (public endpoint, no key needed). */
export async function fetchOpenRouterModels(
  signal?: AbortSignal,
): Promise<AiModelInfo[]> {
  const response = await fetch('https://openrouter.ai/api/v1/models', {
    signal,
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`OpenRouter model list failed (${response.status})`)
  }
  return parseOpenRouterModels(await response.json())
}
