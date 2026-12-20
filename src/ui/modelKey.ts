import type { ApiModel } from '../core/model.ts'
import { hashString } from './usePersistedState.ts'

/**
 * Stable identifier for one parsed spec, used in React Query keys.
 *
 * Derived only from endpoint identity and schema names, so it is identical
 * after a reload restores the persisted model, but changes when a different
 * spec is loaded.
 */
export function modelCacheKey(model: ApiModel): string {
  let hash = 0x811c9dc5
  const mix = (value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index)
      hash = Math.imul(hash, 0x01000193)
    }
  }

  mix(`${model.info.title}|${model.info.version}|`)
  for (const endpoint of model.endpoints) {
    mix(`${endpoint.method} ${endpoint.path} ${endpoint.operationId ?? ''};`)
  }
  mix('|')
  for (const name of Object.keys(model.schemas)) {
    mix(`${name},`)
  }

  return hashString(String(hash >>> 0))
}
