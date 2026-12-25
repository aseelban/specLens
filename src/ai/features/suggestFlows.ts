import type { ApiModel } from '../../core/model.ts'
import {
  buildUserPrompt,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from '../prompts/suggestFlows.v1.ts'
import type { AiMessage } from '../providers.ts'
import { buildOverviewCatalog, summarizeApi } from './summary.ts'

export const SUGGEST_FLOWS_FEATURE = {
  id: 'suggest-flows',
  title: 'Suggest user flows',
  promptVersion: PROMPT_VERSION,
} as const

/** Build the chat messages that ask the model for strict-JSON user flows. */
export function buildSuggestFlowsMessages(model: ApiModel): AiMessage[] {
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

export {
  flowsResponseSchema,
  flowsToMermaid,
  FlowsValidationError,
  filterFlowsByEndpoints,
  parseFlowsResponse,
  type FlowsResponse,
  type MermaidKind,
  type UserFlow,
} from './flows.ts'
