import type { AiMessage } from '../providers.ts'

/**
 * Rough token estimate. Providers tokenize differently, but ~4 characters per
 * token is a reasonable, conservative heuristic for English text and JSON.
 * It is only used to show the user an estimate before sending.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(text.length / 4)
}

/** Estimate the input tokens for a list of chat messages. */
export function estimateMessagesTokens(messages: AiMessage[]): number {
  // A small per-message overhead approximates role/formatting tokens.
  return messages.reduce(
    (total, message) => total + estimateTokens(message.content) + 4,
    0,
  )
}
