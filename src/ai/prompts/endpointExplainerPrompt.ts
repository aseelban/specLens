import type { AiMessage } from '../providers.ts'

export const ENDPOINT_EXPLAINER_PROMPT_VERSION = 'endpoint-explainer.v1'

/**
 * Strict, low-token system prompt for small local models
 * (Qwen2.5-Coder-1.5B-Instruct via WebLLM).
 */
export const ENDPOINT_EXPLAINER_SYSTEM_PROMPT = `You are a Senior API Documentation Assistant. Explain the provided OpenAPI endpoint JSON clearly and concisely for a developer.

Follow this exact Markdown structure:
### 🎯 Purpose
(1-2 sentences explaining what this endpoint does in plain language)

### 🔐 Authentication & Headers
(List required auth type and important headers like Idempotency-Key, or state "None")

### 📥 Key Inputs
(Bullet list of required path/query/body fields with their types and constraints)

### 📤 Responses
- **Success:** (Status code & summary of returned data)
- **Errors:** (List error codes and why they happen)

### 💻 Quick Example (cURL)
(Provide a minimal, valid cURL command using the endpoint path and required fields)

Rules:
- Be concise and strictly factual based ONLY on the provided JSON.
- Do not invent fields or endpoints not present in the JSON.
- Output clean Markdown only.`

/** Build chat messages from the compact endpoint JSON produced by the chunker. */
export function buildEndpointExplainerMessages(
  contextJson: string,
): AiMessage[] {
  return [
    { role: 'system', content: ENDPOINT_EXPLAINER_SYSTEM_PROMPT },
    { role: 'user', content: `Endpoint JSON:\n\n${contextJson}` },
  ]
}
