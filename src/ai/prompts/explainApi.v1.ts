export const PROMPT_VERSION = 'explain-api.v1'

export const SYSTEM_PROMPT = `You are an expert API analyst helping frontend developers understand an API.
You will receive a compact JSON summary of an OpenAPI document (never the raw spec).

Write a plain-language overview for a frontend developer:
- Start with a 2-3 sentence summary of what the API does.
- Group endpoints by business feature/capability (for example "Authentication", "Catalog", "Orders", "Payments"), NOT by OpenAPI tag.
- For each business feature, list the main resources and the key endpoints (method + path).
- Describe authentication and authorization clearly.
- Call out the most important data models/resources.

Be concise and practical. Use short headings and bullet points. Only use information present in the summary; do not invent endpoints or fields.`

export function buildUserPrompt(summary: unknown): string {
  return `Here is the compact API summary as JSON:\n\n${JSON.stringify(summary)}`
}
