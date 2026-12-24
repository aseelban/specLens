import type { ApiModel } from '../../core/model.ts'
import {
  buildChunkMessages,
  buildFlowsFromNotesMessages,
  buildOverviewFromNotesMessages,
  buildReduceMessages,
} from '../prompts/apiChunks.v1.ts'
import { SYSTEM_PROMPT as EXPLAIN_API_SYSTEM_PROMPT } from '../prompts/explainApi.v1.ts'
import { SYSTEM_PROMPT as SUGGEST_FLOWS_SYSTEM_PROMPT } from '../prompts/suggestFlows.v1.ts'
import type { AiMessage, AiProvider } from '../providers.ts'
import { buildExplainApiMessages } from './explainApi.ts'
import { fitsSingleRequest, packByBudget, planApiChunks } from './chunkPlan.ts'
import { buildSuggestFlowsMessages } from './suggestFlows.ts'
import { summarizeApi } from './summary.ts'
import { estimateTokens } from './tokens.ts'

export type AnalysisTarget = 'explain-api' | 'suggest-flows'
export type StepStatus = 'pending' | 'running' | 'done' | 'error'

export type AnalysisStep = {
  id: string
  label: string
  status: StepStatus
  done: number
  total: number
  error?: string
}

export type AnalysisCache = {
  get(messages: AiMessage[]): string | undefined
  set(messages: AiMessage[], text: string): void
}

export type AnalysisOptions = {
  model: ApiModel
  target: AnalysisTarget
  /** Input tokens allowed per request (see chunkBudgetTokens). */
  budgetTokens: number
  complete: AiProvider['complete']
  /** Results keyed by exact request messages, so retries never re-spend tokens. */
  cache: AnalysisCache
  signal?: AbortSignal
  onSteps: (steps: AnalysisStep[]) => void
  /** Streams the final answer (overview text or flows JSON). */
  onText: (text: string) => void
}

const STAGE_LABELS = {
  structure: 'Analyze API structure',
  endpoints: 'Analyze endpoints',
  schemas: 'Analyze schemas and data models',
  relationships: 'Identify endpoint relationships',
} as const

const CHUNK_MAX_TOKENS = 600
const FINAL_MAX_TOKENS = 2048
const PROMPT_OVERHEAD_TOKENS = 300

/**
 * Hierarchical analysis for "Explain this API" and "Suggest user flows".
 * Small specs take one request (the existing behavior). Large specs are split
 * into chunks, each summarized separately; the summaries are then combined
 * into the final answer. Every request result is cached, so a retry only
 * repeats the chunk that failed.
 */
export async function runApiAnalysis(
  options: AnalysisOptions,
): Promise<string> {
  const { model, target, budgetTokens } = options
  const summary = summarizeApi(model)
  const finalStep = {
    id: 'final',
    label:
      target === 'explain-api' ? 'Generate API overview' : 'Suggest user flows',
  }

  if (fitsSingleRequest(summary, budgetTokens)) {
    const messages =
      target === 'explain-api'
        ? buildExplainApiMessages(model)
        : buildSuggestFlowsMessages(model)
    return runSteps(
      options,
      [{ ...finalStep, status: 'pending', done: 0, total: 1 }],
      async (setStep) => {
        setStep('final', { status: 'running' })
        return request(options, messages, FINAL_MAX_TOKENS, options.onText)
      },
    )
  }

  const plan = planApiChunks(summary, budgetTokens - PROMPT_OVERHEAD_TOKENS)
  const stages = [
    {
      id: 'structure',
      label: STAGE_LABELS.structure,
      payloads: plan.structure,
    },
    {
      id: 'endpoints',
      label: STAGE_LABELS.endpoints,
      payloads: plan.endpoints,
    },
    { id: 'schemas', label: STAGE_LABELS.schemas, payloads: plan.schemas },
    {
      id: 'relationships',
      label: STAGE_LABELS.relationships,
      payloads: plan.relationships,
    },
  ]
  const initialSteps: AnalysisStep[] = [
    ...stages.map((stage) => ({
      id: stage.id,
      label: stage.label,
      status: 'pending' as const,
      done: 0,
      total: stage.payloads.length,
    })),
    { ...finalStep, status: 'pending', done: 0, total: 1 },
  ]

  return runSteps(options, initialSteps, async (setStep) => {
    const notes: string[] = []
    for (const stage of stages) {
      setStep(stage.id, { status: 'running', done: 0 })
      for (const [index, payload] of stage.payloads.entries()) {
        const text = await request(
          options,
          buildChunkMessages(
            stage.label,
            index,
            stage.payloads.length,
            payload,
          ),
          CHUNK_MAX_TOKENS,
        )
        notes.push(
          `${stage.label} (part ${index + 1} of ${stage.payloads.length}):\n${text}`,
        )
        setStep(stage.id, { done: index + 1 })
      }
      setStep(stage.id, { status: 'done' })
    }

    setStep('final', { status: 'running' })
    if (target === 'explain-api') {
      const fitted = await fitNotes(
        options,
        notes,
        budgetTokens - PROMPT_OVERHEAD_TOKENS,
      )
      return request(
        options,
        buildOverviewFromNotesMessages(EXPLAIN_API_SYSTEM_PROMPT, fitted),
        FINAL_MAX_TOKENS,
        options.onText,
      )
    }

    const endpointIndex = summary.endpoints.map(
      (endpoint) => `${endpoint.method} ${endpoint.path}`,
    )
    const indexTokens = estimateTokens(endpointIndex.join('\n'))
    const fitted = await fitNotes(
      options,
      notes,
      budgetTokens - PROMPT_OVERHEAD_TOKENS - indexTokens,
    )
    return request(
      options,
      buildFlowsFromNotesMessages(
        SUGGEST_FLOWS_SYSTEM_PROMPT,
        fitted,
        endpointIndex,
      ),
      FINAL_MAX_TOKENS,
      options.onText,
    )
  })
}

type StepPatch = Partial<Pick<AnalysisStep, 'status' | 'done'>>

async function runSteps(
  options: AnalysisOptions,
  initialSteps: AnalysisStep[],
  body: (setStep: (id: string, patch: StepPatch) => void) => Promise<string>,
): Promise<string> {
  let steps = initialSteps
  let activeId: string | null = null
  const emit = () => options.onSteps(steps)
  const setStep = (id: string, patch: StepPatch) => {
    activeId = patch.status === 'running' ? id : activeId
    steps = steps.map((step) => {
      if (step.id !== id) return step
      const next = { ...step, ...patch }
      // A stage with nothing to analyze is complete as soon as it starts.
      if (patch.status === 'running' && next.total === 0) next.status = 'done'
      return next
    })
    emit()
  }

  emit()
  try {
    const text = await body(setStep)
    setStep('final', { status: 'done', done: 1 })
    return text
  } catch (cause) {
    const message =
      cause instanceof Error ? cause.message : 'The request failed.'
    if (activeId) {
      steps = steps.map((step) =>
        step.id === activeId
          ? { ...step, status: 'error', error: message }
          : step,
      )
      emit()
    }
    throw cause
  }
}

async function request(
  options: AnalysisOptions,
  messages: AiMessage[],
  maxTokens: number,
  onText?: (text: string) => void,
): Promise<string> {
  const cached = options.cache.get(messages)
  if (cached !== undefined) {
    onText?.(cached)
    return cached
  }

  let text = ''
  for await (const delta of options.complete(messages, {
    maxTokens,
    signal: options.signal,
  })) {
    text += delta
    onText?.(text)
  }
  options.cache.set(messages, text)
  return text
}

/**
 * Combine partial notes until they fit the budget. Groups are merged with one
 * request each, so the final prompt never exceeds the context window.
 */
async function fitNotes(
  options: AnalysisOptions,
  notes: string[],
  budgetTokens: number,
): Promise<string[]> {
  const limit = Math.max(256, budgetTokens)
  let current = notes
  while (estimateTokens(current.join('\n\n')) > limit && current.length > 1) {
    const packed = packByBudget(current, limit, (text) => text)
    const groups = packed.length < current.length ? packed : pairs(current)
    const next: string[] = []
    for (const group of groups) {
      next.push(
        group.length === 1
          ? group[0]!
          : await request(
              options,
              buildReduceMessages(group),
              CHUNK_MAX_TOKENS,
            ),
      )
    }
    current = next
  }
  return current
}

function pairs(items: string[]): string[][] {
  const groups: string[][] = []
  for (let index = 0; index < items.length; index += 2) {
    groups.push(items.slice(index, index + 2))
  }
  return groups
}
