import type { ApiModel } from '../../core/model.ts'
import {
  buildExecutiveOverviewMessages,
  buildSectionFlowsMessages,
  buildSectionSummaryMessages,
} from '../prompts/apiChunks.v1.ts'
import type { AiMessage, AiProvider } from '../providers.ts'
import { buildExplainApiMessages } from './explainApi.ts'
import {
  filterFlowsByEndpoints,
  parseFlowsChunkResponse,
  type UserFlow,
} from './flows.ts'
import {
  fitsSinglePass,
  formatChunkEndpoints,
  planOverviewChunks,
  type OverviewChunk,
} from './overviewChunker.ts'
import { buildSuggestFlowsMessages } from './suggestFlows.ts'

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

const CHUNK_MAX_TOKENS = 600
const FINAL_MAX_TOKENS = 2048
/**
 * Tag-based map-reduce analysis for "Explain this API" and "Suggest user flows".
 *
 * Specs with 12 endpoints or fewer take one request, exactly as before. Larger
 * specs are split by primary tag (10 endpoints per chunk at most) and processed
 * one chunk at a time, so small in-browser models stay within their context
 * window and memory limits. A failed chunk is recorded and skipped; the rest
 * still complete. Every request result is cached, so a retry only repeats the
 * chunks that did not finish.
 */
export async function runApiAnalysis(
  options: AnalysisOptions,
): Promise<string> {
  const { model, target } = options

  if (fitsSinglePass(model)) {
    const messages =
      target === 'explain-api'
        ? buildExplainApiMessages(model)
        : buildSuggestFlowsMessages(model)
    return runSteps(
      options,
      [
        {
          id: 'final',
          label: finalLabel(target),
          status: 'pending',
          done: 0,
          total: 1,
        },
      ],
      async (setStep) => {
        setStep('final', { status: 'running' })
        return request(options, messages, FINAL_MAX_TOKENS, options.onText)
      },
    )
  }

  const chunks = planOverviewChunks(model)
  const initialSteps: AnalysisStep[] = chunks.map((chunk) => ({
    id: chunkStepId(chunk),
    label: analyzingLabel(chunk, chunks.length),
    status: 'pending',
    done: 0,
    total: 1,
  }))

  return runSteps(options, initialSteps, (setStep) =>
    target === 'explain-api'
      ? reduceOverview(options, chunks, setStep)
      : reduceFlows(options, chunks, setStep),
  )
}

function finalLabel(target: AnalysisTarget): string {
  return target === 'explain-api'
    ? 'Generate API overview'
    : 'Suggest user flows'
}

function chunkStepId(chunk: OverviewChunk): string {
  return `chunk-${chunk.index}`
}

/** "Analyzing section 2 of 5: Billing..." */
function analyzingLabel(chunk: OverviewChunk, total: number): string {
  return `Analyzing section ${chunk.index} of ${total}: ${chunk.tag}...`
}

/** First non-empty line of a section summary, kept short for the final pass. */
function oneLine(text: string): string {
  const line = text
    .split('\n')
    .map((part) => part.replace(/^[#\-*\s]+/, '').trim())
    .find((part) => part.length > 0)
  return (line ?? '').slice(0, 240)
}

/**
 * Map: summarize each tag's endpoints. Reduce: assemble the section summaries
 * by tag, then one lightweight call writes the executive overview paragraph.
 * A chunk that fails is noted and skipped instead of aborting the run.
 */
async function reduceOverview(
  options: AnalysisOptions,
  chunks: OverviewChunk[],
  setStep: StepSetter,
): Promise<string> {
  const summaries: Array<{ chunk: OverviewChunk; text: string }> = []
  for (const chunk of chunks) {
    throwIfAborted(options.signal)
    const id = chunkStepId(chunk)
    setStep(id, { status: 'running' })
    try {
      const text = await request(
        options,
        buildSectionSummaryMessages(chunk.tag, formatChunkEndpoints(chunk)),
        CHUNK_MAX_TOKENS,
      )
      summaries.push({ chunk, text })
      setStep(id, { status: 'done', done: 1 })
    } catch (cause) {
      if (options.signal?.aborted) throw cause
      setStep(id, { status: 'error', error: messageOf(cause) })
    }
  }

  if (summaries.length === 0) {
    throw new Error('Every section failed to analyze. Try again.')
  }

  const byTag = new Map<string, string[]>()
  for (const { chunk, text } of summaries) {
    const lines = byTag.get(chunk.tag) ?? []
    lines.push(text.trim())
    byTag.set(chunk.tag, lines)
  }

  const document = [...byTag.entries()]
    .map(([tag, texts]) => `## ${tag}\n\n${texts.join('\n\n')}`)
    .join('\n\n')

  const sectionLines = [...byTag.entries()]
    .map(
      ([tag, texts]) =>
        `- ${tag}: ${texts.map(oneLine).filter(Boolean).join(' ')}`,
    )
    .join('\n')

  let overview: string
  try {
    overview = await request(
      options,
      buildExecutiveOverviewMessages(
        {
          title: options.model.info.title,
          version: options.model.info.version,
          ...(options.model.info.description
            ? { description: options.model.info.description }
            : {}),
        },
        sectionLines,
      ),
      CHUNK_MAX_TOKENS,
    )
  } catch (cause) {
    if (options.signal?.aborted) throw cause
    overview = ''
  }

  const markdown = [overview.trim(), document].filter(Boolean).join('\n\n')
  options.onText(markdown)
  return markdown
}

/**
 * Map: ask each chunk for 1-2 workflows and keep only steps whose path exists
 * in that chunk. Reduce: concatenate every valid flow; there is no final model
 * call, so a chunk failure cannot discard the flows already collected.
 */
async function reduceFlows(
  options: AnalysisOptions,
  chunks: OverviewChunk[],
  setStep: StepSetter,
): Promise<string> {
  const flows: UserFlow[] = []
  for (const chunk of chunks) {
    throwIfAborted(options.signal)
    const id = chunkStepId(chunk)
    setStep(id, { status: 'running' })
    try {
      const text = await request(
        options,
        buildSectionFlowsMessages(chunk.tag, formatChunkEndpoints(chunk)),
        CHUNK_MAX_TOKENS,
      )
      const parsed = parseFlowsChunkResponse(text)
      const valid = filterFlowsByEndpoints(parsed, chunk.endpoints)
      if (valid) {
        flows.push(
          ...valid.flows.map((flow) => ({
            ...flow,
            tag: chunk.tag,
            description: flow.description ?? `Tag: ${chunk.tag}`,
          })),
        )
      }
      setStep(id, { status: 'done', done: 1 })
    } catch (cause) {
      if (options.signal?.aborted) throw cause
      setStep(id, { status: 'error', error: messageOf(cause) })
    }
  }

  if (flows.length === 0) {
    throw new Error(
      'No valid user flows could be built from the available endpoints. Try again.',
    )
  }

  const json = JSON.stringify({ flows })
  options.onText(json)
  return json
}

function throwIfAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) {
    throw signal.reason instanceof Error
      ? signal.reason
      : new DOMException('The operation was aborted.', 'AbortError')
  }
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : 'The request failed.'
}

type StepPatch = Partial<Pick<AnalysisStep, 'status' | 'done' | 'error'>>
type StepSetter = (id: string, patch: StepPatch) => void

async function runSteps(
  options: AnalysisOptions,
  initialSteps: AnalysisStep[],
  body: (setStep: (id: string, patch: StepPatch) => void) => Promise<string>,
): Promise<string> {
  let steps = initialSteps
  const emit = () => options.onSteps(steps)
  const setStep = (id: string, patch: StepPatch) => {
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
    steps = steps.map((step) =>
      step.status === 'running'
        ? { ...step, status: 'done', done: step.total }
        : step,
    )
    emit()
    return text
  } catch (cause) {
    const message = messageOf(cause)
    if (steps.some((step) => step.status === 'running')) {
      steps = steps.map((step) =>
        step.status === 'running'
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
