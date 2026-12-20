import { QueryClient } from '@tanstack/react-query'
import type {
  PersistedClient,
  Persister,
} from '@tanstack/react-query-persist-client'

/**
 * Shared React Query setup.
 *
 * Data that should survive tab switches (and reloads) lives in the query
 * cache: the parsed API model, diagram layouts, AI results, and a few pieces
 * of UI state. The cache is persisted to localStorage, so a reload restores
 * the previous spec without re-uploading. API keys are never put in query
 * keys or cached data by this app.
 */

export const QUERY_CACHE_STORAGE_KEY = 'speclens.query-cache.v1'
export const QUERY_CACHE_BUSTER = 'speclens-v1'
export const QUERY_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000

/** React Query key holding the current parsed API model (persisted). */
export const API_MODEL_QUERY_KEY = ['api-model'] as const

export function createSpeclensQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Our cached data is immutable for a given key (a spec, a layout,
        // an AI answer), so it never needs to be refetched.
        staleTime: Infinity,
        gcTime: QUERY_CACHE_MAX_AGE,
        retry: false,
        refetchOnWindowFocus: false,
      },
    },
  })
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window !== 'undefined' ? window.localStorage : undefined
  } catch {
    return undefined
  }
}

/** localStorage persister. Storage failures (quota, private mode) are ignored. */
export const localStoragePersister: Persister = {
  persistClient(client) {
    try {
      browserStorage()?.setItem(QUERY_CACHE_STORAGE_KEY, JSON.stringify(client))
    } catch {
      // Quota exceeded or storage unavailable: caching simply degrades to
      // in-memory for this session.
    }
  },
  restoreClient() {
    try {
      const raw = browserStorage()?.getItem(QUERY_CACHE_STORAGE_KEY)
      return raw ? (JSON.parse(raw) as PersistedClient) : undefined
    } catch {
      return undefined
    }
  },
  removeClient() {
    try {
      browserStorage()?.removeItem(QUERY_CACHE_STORAGE_KEY)
    } catch {
      // Ignore storage failures.
    }
  },
}
