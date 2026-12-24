import type { AiMessage } from '../providers.ts'

export const CHUNK_PROMPT_VERSION = 'api-chunks.v1'

const CHUNK_SYSTEM_PROMPT = `You analyze one part of a compact JSON summary of an OpenAPI document (never the raw spec).
Reply with at most 8 short bullet points for a frontend developer.
Keep exact "METHOD /path" and schema names. Only describe what is in this part; do not invent endpoints or fields.`

export function buildChunkMessages(
  stageLabel: string,
  index: number,
  total: number,
  payload: unknown,
): AiMessage[] {
  return [
    { role: 'system', content: CHUNK_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Part ${index + 1} of ${total} — ${stageLabel}.\n\n${JSON.stringify(payload)}`,
    },
  ]
}

export function buildReduceMessages(notes: string[]): AiMessage[] {
  return [
    { role: 'system', content: CHUNK_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `Combine these partial notes about one API into at most 12 short bullet points. Keep exact "METHOD /path" and schema names.\n\n${notes.join('\n\n')}`,
    },
  ]
}

export function buildOverviewFromNotesMessages(
  systemPrompt: string,
  notes: string[],
): AiMessage[] {
  return [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `Partial notes produced from each part of the API summary:\n\n${notes.join('\n\n')}`,
    },
  ]
}

export function buildFlowsFromNotesMessages(
  systemPrompt: string,
  notes: string[],
  endpointIndex: string[],
): AiMessage[] {
  return [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `Partial notes produced from each part of the API summary:\n\n${notes.join('\n\n')}\n\nEndpoint index (use only these endpoints):\n${endpointIndex.join('\n')}\n\nReturn only the JSON object described in your instructions.`,
    },
  ]
}
