import type { AiMessage } from '../providers.ts'

export const CHUNK_PROMPT_VERSION = 'api-chunks.v2'

const SECTION_SYSTEM_PROMPT = `You summarize one section of an API for a frontend developer.
Use only the endpoints listed. Do not invent endpoints, fields, or behavior.
Reply in Markdown with 2 to 3 concise sentences followed by up to 4 bullet points of key capabilities.`

export function buildSectionSummaryMessages(
  tag: string,
  endpoints: string,
): AiMessage[] {
  return [
    { role: 'system', content: SECTION_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Summarize only the "${tag}" section of this API. Endpoints:\n\n${endpoints}`,
    },
  ]
}

const SECTION_FLOWS_SYSTEM_PROMPT = `You design user workflows from one section of an API.
Return ONLY strict JSON, with no markdown or commentary, matching exactly:
{"flows":[{"name":"string","steps":[{"title":"string","endpoint":"METHOD /path"}]}]}
Rules:
- Return 1 or 2 workflows, each with 2 or more sequential steps.
- Every step's "endpoint" must be copied exactly from the endpoints listed below as "METHOD /path", for example "GET /pets". Never include summaries, operation ids, full URLs, backticks, or base path prefixes in the endpoint value.
- Do not invent paths. If fewer than 2 listed endpoints can be connected, return {"flows":[]}.`

export function buildSectionFlowsMessages(
  tag: string,
  endpoints: string,
): AiMessage[] {
  return [
    { role: 'system', content: SECTION_FLOWS_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Section "${tag}". Use only these exact endpoints:\n\n${endpoints}\n\nReturn only the JSON object.`,
    },
  ]
}

const EXECUTIVE_OVERVIEW_SYSTEM_PROMPT = `You write a short executive overview of an API for a frontend developer and a business reader.
Use only the API info and the one-line section summaries provided. Do not invent capabilities.
Reply with exactly one Markdown paragraph of 3 to 5 sentences under the heading "## Executive Overview".`

export function buildExecutiveOverviewMessages(
  info: { title: string; version: string; description?: string },
  sectionSummaries: string,
): AiMessage[] {
  const description = info.description
    ? `\nDescription: ${info.description}`
    : ''
  return [
    { role: 'system', content: EXECUTIVE_OVERVIEW_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `API: ${info.title} (version ${info.version})${description}\n\nSection summaries, one line each:\n${sectionSummaries}`,
    },
  ]
}
