const LOCAL_CHUNK_CAP_TOKENS = 3_000
const CLOUD_CHUNK_CAP_TOKENS = 12_000
const DEFAULT_CONTEXT_TOKENS = 8_192

/**
 * Input tokens allowed per request. A quarter of the context window leaves
 * room for the reply and the reduce step; small local models get a lower cap
 * because they lose accuracy on long inputs.
 */
export function chunkBudgetTokens(
  contextWindowTokens: number | undefined,
  isLocal: boolean,
): number {
  const context = contextWindowTokens ?? DEFAULT_CONTEXT_TOKENS
  const cap = isLocal ? LOCAL_CHUNK_CAP_TOKENS : CLOUD_CHUNK_CAP_TOKENS
  return Math.max(1_024, Math.min(Math.floor(context * 0.25), cap))
}
