import { describe, expect, it } from 'vitest'
import {
  AI_SETTINGS_STORAGE_KEY,
  clearAiSettings,
  DEFAULT_AI_SETTINGS,
  loadAiSettings,
  saveAiSettings,
  validateAiSettings,
  type AiSettings,
} from './settings.ts'

class MemoryStorage implements Storage {
  private data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  clear(): void {
    this.data.clear()
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
}

function settings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    ...DEFAULT_AI_SETTINGS,
    apiKey: 'test-key',
    remember: true,
    ...overrides,
  }
}

describe('AI settings storage', () => {
  it('does not store keys unless "remember" is checked', () => {
    const storage = new MemoryStorage()
    saveAiSettings(settings({ remember: false }), storage)

    expect(storage.getItem(AI_SETTINGS_STORAGE_KEY)).toBeNull()
  })

  it('round-trips remembered settings', () => {
    const storage = new MemoryStorage()
    const saved = settings({
      providerId: 'custom',
      apiKey: 'local-key',
      model: 'llama3.2',
      baseUrl: 'http://localhost:11434/v1',
    })

    saveAiSettings(saved, storage)
    expect(loadAiSettings(storage)).toEqual(saved)
  })

  it('removes a previously stored key when remembering is turned off', () => {
    const storage = new MemoryStorage()
    saveAiSettings(settings(), storage)
    expect(loadAiSettings(storage)).not.toBeNull()

    saveAiSettings(settings({ remember: false }), storage)
    expect(loadAiSettings(storage)).toBeNull()
    expect(storage.getItem(AI_SETTINGS_STORAGE_KEY)).toBeNull()
  })

  it('clears stored settings', () => {
    const storage = new MemoryStorage()
    saveAiSettings(settings(), storage)

    clearAiSettings(storage)
    expect(loadAiSettings(storage)).toBeNull()
  })

  it('ignores malformed or incomplete stored settings', () => {
    const storage = new MemoryStorage()

    storage.setItem(AI_SETTINGS_STORAGE_KEY, '{not json')
    expect(loadAiSettings(storage)).toBeNull()

    storage.setItem(
      AI_SETTINGS_STORAGE_KEY,
      JSON.stringify({ providerId: 'unknown', apiKey: 'x', model: 'm' }),
    )
    expect(loadAiSettings(storage)).toBeNull()

    storage.setItem(
      AI_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        providerId: 'openai',
        apiKey: '',
        model: 'gpt',
        remember: true,
      }),
    )
    expect(loadAiSettings(storage)).toBeNull()
  })
})

describe('validateAiSettings', () => {
  it('allows an empty key so users can save a cleared key', () => {
    expect(validateAiSettings(settings({ apiKey: '' }))).toBeNull()
    expect(
      validateAiSettings(settings({ apiKey: '   ', remember: true })),
    ).toBeNull()
  })

  it('requires a valid base URL for custom providers', () => {
    expect(
      validateAiSettings(
        settings({ providerId: 'custom', apiKey: '', baseUrl: '' }),
      ),
    ).toMatch(/base URL/i)

    expect(
      validateAiSettings(
        settings({
          providerId: 'custom',
          apiKey: '',
          baseUrl: 'not a url',
        }),
      ),
    ).toMatch(/valid base URL/i)
  })

  it('accepts custom local servers without a key', () => {
    expect(
      validateAiSettings(
        settings({
          providerId: 'custom',
          apiKey: '',
          model: 'llama3.2',
          baseUrl: 'http://localhost:11434/v1',
        }),
      ),
    ).toBeNull()
  })
})
