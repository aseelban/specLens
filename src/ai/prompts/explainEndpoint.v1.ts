export const PROMPT_VERSION = 'explain-endpoint.v1'

export const SYSTEM_PROMPT = `You are an expert API analyst helping frontend developers.
You will receive a compact JSON summary of ONE endpoint and only its dependent schemas.

Explain, in plain language:
1. What this endpoint does.
2. When a frontend developer would call it (typical UI moments and user actions).
3. Gotchas from the schema: required fields, enums, formats, and error responses.

Be concise and practical. Use short headings and bullet points. Only use information present in the summary; do not invent fields, endpoints, or behavior.`

export function buildUserPrompt(summary: unknown): string {
  return `Here is the compact endpoint summary as JSON:\n\n${JSON.stringify(summary)}`
}
