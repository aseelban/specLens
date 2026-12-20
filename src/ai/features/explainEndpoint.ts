import type { ApiEndpoint, ApiModel } from '../../core/model.ts'
import {
  buildUserPrompt,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from '../prompts/explainEndpoint.v1.ts'
import type { AiMessage } from '../providers.ts'
import { summarizeEndpoint } from './summary.ts'

export const EXPLAIN_ENDPOINT_FEATURE = {
  id: 'explain-endpoint',
  title: 'Explain this endpoint',
  promptVersion: PROMPT_VERSION,
} as const

/** Build the chat messages for a single endpoint and its dependent schemas. */
export function buildExplainEndpointMessages(
  model: ApiModel,
  endpoint: ApiEndpoint,
): AiMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: buildUserPrompt(summarizeEndpoint(model, endpoint)),
    },
  ]
}
