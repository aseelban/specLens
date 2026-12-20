import { useCallback } from 'react'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'

type Setter<T> = T | ((previous: T) => T)

/**
 * `useState` backed by the React Query cache.
 *
 * Unlike component state, the value survives unmounting (for example when
 * switching between the Details, Diagram, and AI tabs) and — because the
 * query cache is persisted to localStorage — also survives a page reload.
 *
 * Keys should be namespaced under `['ui', ...]` and, when the value belongs
 * to one spec, should include {@link modelCacheKey} so a different spec
 * starts from the initial value instead of stale UI state.
 */
export function usePersistedState<T>(
  key: QueryKey,
  initial: T | (() => T),
): [T, (next: Setter<T>) => void] {
  const queryClient = useQueryClient()
  const initialValue =
    typeof initial === 'function' ? (initial as () => T)() : initial

  const { data } = useQuery<T>({
    queryKey: key,
    // Prefer anything already cached (e.g. set before this query resolved,
    // or restored from localStorage after a reload).
    queryFn: async () => queryClient.getQueryData<T>(key) ?? initialValue,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  })

  const keyJson = JSON.stringify(key)

  const setValue = useCallback(
    (next: Setter<T>) => {
      queryClient.setQueryData<T>(key, (previous) => {
        const current = previous ?? initialValue
        return typeof next === 'function'
          ? (next as (previous: T) => T)(current)
          : next
      })
    },
    // keyJson captures the (serializable) key; initialValue is recomputed
    // per render but only used as a fallback before the query resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, keyJson],
  )

  return [data ?? initialValue, setValue]
}

/** Simple stable string hash (FNV-1a) for cache keys. */
export function hashString(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}
