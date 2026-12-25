import type { ApiModel } from '../../core/model.ts'
import {
  buildUserPrompt,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from '../prompts/explainApi.v1.ts'
import type { AiMessage } from '../providers.ts'
import { buildOverviewCatalog, summarizeApi } from './summary.ts'

export const EXPLAIN_API_FEATURE = {
  id: 'explain-api',
  title: 'Explain this API',
  promptVersion: PROMPT_VERSION,
} as const

/** Build the chat messages for the whole-API overview. */
export function buildExplainApiMessages(model: ApiModel): AiMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: buildUserPrompt(
        summarizeApi(model),
        buildOverviewCatalog(model),
      ),
    },
  ]
}
