/**
 * AI settings and key storage.
 *
 * Keys live in React memory by default. They are written to localStorage only
 * when the user explicitly checks "Remember on this device". Storage helpers
 * accept an optional Storage so they can be tested without a browser.
 */

import { LOCAL_MODEL_ID } from './models.ts'
import {
  AI_PROVIDER_OPTIONS,
  getProviderOption,
  type AiProviderId,
} from './providers.ts'

export type AiSettings = {
  providerId: AiProviderId
  apiKey: string
  model: string
  /** Only used by the custom OpenAI-compatible provider. */
  baseUrl: string
  remember: boolean
}

export const AI_SETTINGS_STORAGE_KEY = 'speclens.ai.settings.v1'

// Default to Free Local AI (no key); users can switch to a BYOK provider.
const DEFAULT_PROVIDER =
  AI_PROVIDER_OPTIONS.find((option) => option.id === 'local') ??
  AI_PROVIDER_OPTIONS[0]!

export const DEFAULT_AI_SETTINGS: AiSettings = {
  providerId: DEFAULT_PROVIDER.id,
  apiKey: '',
  model: LOCAL_MODEL_ID,
  baseUrl: '',
  remember: false,
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

function isProviderId(value: unknown): value is AiProviderId {
  return (
    typeof value === 'string' &&
    AI_PROVIDER_OPTIONS.some((option) => option.id === value)
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Load remembered settings, or `null` when nothing valid is stored. */
export function loadAiSettings(
  storage: Storage | undefined = browserStorage(),
): AiSettings | null {
  if (!storage) return null

  let raw: string | null
  try {
    raw = storage.getItem(AI_SETTINGS_STORAGE_KEY)
  } catch {
    return null
  }
  if (!raw) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (!isProviderId(parsed.providerId)) return null
  if (typeof parsed.apiKey !== 'string' || !parsed.apiKey.trim()) return null
  if (typeof parsed.model !== 'string' || !parsed.model.trim()) return null
  if (parsed.baseUrl !== undefined && typeof parsed.baseUrl !== 'string') {
    return null
  }
  if (parsed.remember !== true) return null

  return {
    providerId: parsed.providerId,
    apiKey: parsed.apiKey,
    model: parsed.model,
    baseUrl: parsed.baseUrl ?? '',
    remember: true,
  }
}

/**
 * Persist settings only when remembering is enabled and a key is present.
 * Saving with "remember" unchecked removes any previously stored key.
 */
export function saveAiSettings(
  settings: AiSettings,
  storage: Storage | undefined = browserStorage(),
): void {
  if (!storage) return

  try {
    if (!settings.remember || !settings.apiKey.trim()) {
      storage.removeItem(AI_SETTINGS_STORAGE_KEY)
      return
    }

    storage.setItem(
      AI_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        providerId: settings.providerId,
        apiKey: settings.apiKey,
        model: settings.model,
        baseUrl: settings.baseUrl,
        remember: true,
      }),
    )
  } catch {
    // Storage can be unavailable (private mode, quota, disabled cookies).
  }
}

export function clearAiSettings(
  storage: Storage | undefined = browserStorage(),
): void {
  if (!storage) return
  try {
    storage.removeItem(AI_SETTINGS_STORAGE_KEY)
  } catch {
    // Ignore storage failures.
  }
}

/** Validate the settings form. Returns a human-friendly message or `null`. */
export function validateAiSettings(settings: AiSettings): string | null {
  const option = getProviderOption(settings.providerId)
  if (!option) return 'Choose an AI provider.'

  if (!settings.model.trim()) {
    return 'Choose or enter a model name.'
  }

  // An empty key is valid: it means "cleared / not configured yet". Saving
  // with no key must succeed so the user can remove a stored key; the AI
  // panel already prompts to add one when a BYOK provider has none.

  if (option.needsBaseUrl) {
    const baseUrl = settings.baseUrl.trim()
    if (!baseUrl) {
      return 'Enter the base URL for your OpenAI-compatible server.'
    }

    let parsed: URL
    try {
      parsed = new URL(baseUrl)
    } catch {
      return 'Enter a valid base URL, for example http://localhost:11434/v1.'
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'The base URL must start with http:// or https://.'
    }
  }

  return null
}
