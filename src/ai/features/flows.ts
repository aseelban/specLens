/**
 * Strict-JSON validation and Mermaid rendering for the "Suggest user flows"
 * feature. The model is asked to return JSON; we validate it with zod before
 * rendering anything.
 */

import { z } from 'zod'
import type { ApiEndpoint } from '../../core/model.ts'

const HTTP_METHODS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
  'TRACE',
  'QUERY',
])

export const flowStepSchema = z.object({
  title: z.string().min(1),
  endpoint: z.string().min(1),
  description: z.string().optional(),
})

export const userFlowSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  /** Set when flows from separate tag chunks are merged. */
  tag: z.string().min(1).optional(),
  steps: z.array(flowStepSchema).min(2),
})

export const flowsResponseSchema = z.object({
  // Whole-API results need at least one flow; merged tag chunks can exceed 3.
  flows: z.array(userFlowSchema).min(1),
})

/** One map-step chunk may legitimately have no connectable workflow. */
const flowsChunkResponseSchema = z.object({
  flows: z.array(userFlowSchema),
})

export type FlowStep = z.infer<typeof flowStepSchema>
export type UserFlow = z.infer<typeof userFlowSchema>
export type FlowsResponse = z.infer<typeof flowsResponseSchema>

export class FlowsValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FlowsValidationError'
  }
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Read the first present alias, ignoring casing, spaces, and underscores. */
function findField(record: JsonRecord, aliases: readonly string[]): unknown {
  const wanted = new Set(aliases.map(normalizeKey))
  for (const [key, value] of Object.entries(record)) {
    if (
      wanted.has(normalizeKey(key)) &&
      value !== undefined &&
      value !== null
    ) {
      return value
    }
  }
  return undefined
}

function asText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s+/g, ' ').trim()
  return trimmed || undefined
}

const METHOD_PATTERN = 'get|post|put|patch|delete|head|options|trace|query'
const METHOD_FIRST = new RegExp(
  `^(${METHOD_PATTERN})\\b[\\s:;-]*(\\/\\S*)`,
  'i',
)
const PATH_FIRST = new RegExp(
  `^(\\/\\S*?)[\\s,;:-]+(${METHOD_PATTERN})\\b`,
  'i',
)
const PATH_ONLY = /^(\/\S*)/

function cleanPath(value: string): string | null {
  let path = value.trim().split(/[?#]/, 1)[0] ?? ''
  path = path.replace(/[),.;:]+$/, '')
  return path.startsWith('/') ? path : null
}

/**
 * Canonicalize "METHOD /path" strings from small models: casing, extra
 * whitespace, markdown backticks, numbering, and trailing annotations.
 * Returns a path-only string when no method is present.
 */
function normalizeEndpoint(raw: unknown, method?: unknown): string | null {
  if (isRecord(raw)) {
    return normalizeEndpoint(
      findField(raw, ['path', 'url', 'route', 'uri']),
      findField(raw, ['method', 'verb', 'httpMethod']) ?? method,
    )
  }
  if (typeof raw !== 'string') return null

  let text = raw
    .trim()
    .replace(
      /^[\s`"'\u201c\u201d\u2018\u2019]+|[\s`"'\u201c\u201d\u2018\u2019]+$/g,
      '',
    )
  text = text.replace(/^(?:[-*\u2022]+|\d+[.)])\s*/, '')
  if (!text) return null

  const methodText = asText(method)?.toUpperCase()
  const explicitMethod =
    methodText && HTTP_METHODS.has(methodText) ? methodText : undefined

  const methodFirst = METHOD_FIRST.exec(text)
  if (methodFirst) {
    const path = cleanPath(methodFirst[2]!)
    if (!path) return null
    return `${methodFirst[1]!.toUpperCase()} ${path}`
  }

  const pathFirst = PATH_FIRST.exec(text)
  if (pathFirst) {
    const path = cleanPath(pathFirst[1]!)
    if (!path) return null
    return `${pathFirst[2]!.toUpperCase()} ${path}`
  }

  const pathOnly = PATH_ONLY.exec(text)
  if (!pathOnly) return null
  const path = cleanPath(pathOnly[1]!)
  if (!path) return null
  return explicitMethod ? `${explicitMethod} ${path}` : path
}

const TITLE_ALIASES = ['title', 'name', 'label', 'step', 'action', 'summary']
const STEP_DESCRIPTION_ALIASES = ['description', 'details', 'notes']
const STEP_ALIASES = ['steps', 'sequence', 'actions', 'stages']
const FLOW_LIST_ALIASES = ['flows', 'workflows', 'userFlows', 'items', 'data']
const FLOW_NAME_ALIASES = ['name', 'title', 'label', 'flow', 'workflow']
const FLOW_DESCRIPTION_ALIASES = ['description', 'summary', 'purpose']
const ENDPOINT_ALIASES = [
  'endpoint',
  'api',
  'route',
  'call',
  'operation',
  'request',
  'target',
  'url',
]
const METHOD_ALIASES = ['method', 'verb', 'httpMethod']
const PATH_ALIASES = ['path', 'route', 'uri']

function normalizeStep(raw: unknown): JsonRecord | null {
  if (typeof raw === 'string') {
    const endpoint = normalizeEndpoint(raw)
    if (!endpoint) return null
    return { title: endpoint, endpoint }
  }
  if (!isRecord(raw)) return null

  const method = findField(raw, METHOD_ALIASES)
  let endpoint = normalizeEndpoint(findField(raw, ENDPOINT_ALIASES), method)
  if (!endpoint) {
    endpoint = normalizeEndpoint(findField(raw, PATH_ALIASES), method)
  }
  if (!endpoint) return null

  const explicitTitle = asText(findField(raw, TITLE_ALIASES))
  let description = asText(findField(raw, STEP_DESCRIPTION_ALIASES))
  let title = explicitTitle
  if (!title && description) {
    title = description
    description = undefined
  }

  return {
    title: title ?? endpoint,
    endpoint,
    ...(description ? { description } : {}),
  }
}

function normalizeFlow(raw: unknown, index: number): JsonRecord | null {
  if (!isRecord(raw)) return null

  const stepsValue = findField(raw, STEP_ALIASES)
  let rawSteps: unknown[] = []
  if (Array.isArray(stepsValue)) {
    rawSteps = stepsValue
  } else if (isRecord(stepsValue)) {
    // A single step object, or a map such as {"1": {...}, "2": {...}}.
    const looksLikeStep =
      findField(stepsValue, ENDPOINT_ALIASES) !== undefined ||
      findField(stepsValue, PATH_ALIASES) !== undefined
    rawSteps = looksLikeStep ? [stepsValue] : Object.values(stepsValue)
  }
  const steps = rawSteps
    .map(normalizeStep)
    .filter((step): step is JsonRecord => step !== null)
  if (steps.length < 2) return null

  let name = asText(findField(raw, FLOW_NAME_ALIASES))
  let description = asText(findField(raw, FLOW_DESCRIPTION_ALIASES))
  if (!name && description) {
    name = description
    description = undefined
  }
  const tag = asText(findField(raw, ['tag']))

  return {
    name: name ?? `User flow ${index + 1}`,
    ...(description ? { description } : {}),
    ...(tag ? { tag } : {}),
    steps,
  }
}

function withMapName(value: unknown, key: string): unknown {
  if (!isRecord(value)) return value
  if (findField(value, FLOW_NAME_ALIASES) !== undefined) return value
  return { ...value, name: key }
}

/** Normalize list wrappers: `{flows: []}`, `{workflows: []}`, bare arrays, a single flow object. */
function toFlowArray(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json
  if (!isRecord(json)) return null

  const listed = findField(json, FLOW_LIST_ALIASES)
  if (listed !== undefined) {
    if (Array.isArray(listed)) return listed
    if (isRecord(listed)) {
      if (findField(listed, STEP_ALIASES) !== undefined) return [listed]
      const nested = toFlowArray(listed)
      if (nested) return nested
      // A map such as {"Browse pets": {steps: [...]}}.
      const entries = Object.entries(listed)
      if (
        entries.length > 0 &&
        entries.every(
          ([, value]) =>
            isRecord(value) && findField(value, STEP_ALIASES) !== undefined,
        )
      ) {
        return entries.map(([key, value]) => withMapName(value, key))
      }
    }
    return null
  }
  if (findField(json, STEP_ALIASES) !== undefined) return [json]
  // A bare map of flow names to flow objects.
  const entries = Object.entries(json)
  if (
    entries.length > 0 &&
    entries.every(
      ([, value]) =>
        isRecord(value) && findField(value, STEP_ALIASES) !== undefined,
    )
  ) {
    return entries.map(([key, value]) => withMapName(value, key))
  }
  return null
}

function normalizeFlowsResponse(json: unknown): { flows: unknown[] } | null {
  const rawFlows = toFlowArray(json)
  if (!rawFlows) return null
  return {
    flows: rawFlows
      .map(normalizeFlow)
      .filter((flow): flow is JsonRecord => flow !== null),
  }
}

/** Pull balanced JSON objects/arrays out of model prose or a fence. */
function extractBalancedValues(text: string): string[] {
  const values: string[] = []
  let cursor = 0
  while (cursor < text.length) {
    const start = text.slice(cursor).search(/[[{]/)
    if (start === -1) break
    const openIndex = cursor + start
    const stack: string[] = []
    let inString = false
    let escaped = false
    let end = -1
    for (let index = openIndex; index < text.length; index += 1) {
      const char = text[index]!
      if (inString) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') inString = false
        continue
      }
      if (char === '"') {
        inString = true
      } else if (char === '{' || char === '[') {
        stack.push(char)
      } else if (char === '}' || char === ']') {
        const expected = char === '}' ? '{' : '['
        if (stack.at(-1) !== expected) break
        stack.pop()
        if (stack.length === 0) {
          end = index
          break
        }
      }
    }
    if (end !== -1) {
      values.push(text.slice(openIndex, end + 1))
      cursor = end + 1
    } else {
      cursor = openIndex + 1
    }
  }
  return values
}

function jsonCandidates(text: string): string[] {
  const trimmed = text.trim().replace(/^\uFEFF/, '')
  const results: string[] = []
  const push = (value: string) => {
    if (!results.includes(value)) results.push(value)
  }

  const fenced = /```(?:json)?\s*([\s\S]*?)```/gi
  let match: RegExpExecArray | null
  while ((match = fenced.exec(trimmed))) {
    for (const value of extractBalancedValues(match[1]!.trim())) push(value)
  }
  for (const value of extractBalancedValues(trimmed)) push(value)

  for (const value of [...results]) {
    // Small models often leave a trailing comma before a closing bracket.
    const repaired = value.replace(/,\s*([}\]])/g, '$1')
    if (repaired !== value) push(repaired)
  }
  return results
}

function parseWithSchema(
  text: string,
  schema: typeof flowsResponseSchema | typeof flowsChunkResponseSchema,
): FlowsResponse {
  let sawJson = false
  for (const candidate of jsonCandidates(text)) {
    let json: unknown
    try {
      json = JSON.parse(candidate)
    } catch {
      continue
    }
    sawJson = true

    const normalized = normalizeFlowsResponse(json)
    if (!normalized) continue
    const result = schema.safeParse(normalized)
    if (result.success) return result.data
  }

  if (!sawJson) {
    throw new FlowsValidationError(
      'The model did not return valid JSON. Try again.',
    )
  }
  throw new FlowsValidationError(
    'The model returned an unexpected flow format. Try again.',
  )
}

/** Parse and validate the model's flows JSON. Throws on invalid output. */
export function parseFlowsResponse(text: string): FlowsResponse {
  return parseWithSchema(text, flowsResponseSchema)
}

/**
 * Parse a single tag-chunk response. Unlike the whole-API response, an empty
 * `flows` list is valid: a small section may not contain two connectable
 * endpoints.
 */
export function parseFlowsChunkResponse(text: string): FlowsResponse {
  return parseWithSchema(text, flowsChunkResponseSchema)
}

/**
 * Remove every AI-generated step that is not an active API endpoint. Path-only
 * steps resolve when exactly one endpoint uses that path.
 */
export function filterFlowsByEndpoints(
  response: FlowsResponse,
  endpoints: readonly Pick<ApiEndpoint, 'method' | 'path'>[],
): FlowsResponse | null {
  const available = new Set<string>()
  const byPath = new Map<string, Set<string>>()
  for (const endpoint of endpoints) {
    const canonical = `${endpoint.method.toUpperCase()} ${endpoint.path}`
    available.add(canonical)
    const matches = byPath.get(endpoint.path) ?? new Set<string>()
    matches.add(canonical)
    byPath.set(endpoint.path, matches)
  }

  const resolve = (value: string): string | null => {
    const canonical = normalizeEndpoint(value)
    if (!canonical) return null
    if (available.has(canonical)) return canonical
    if (!canonical.includes(' ')) {
      const matches = byPath.get(canonical)
      if (matches?.size === 1) return [...matches][0] ?? null
    }
    return null
  }

  const flows = response.flows
    .map((flow) => ({
      ...flow,
      steps: flow.steps
        .map((step) => {
          const endpoint = resolve(step.endpoint)
          return endpoint ? { ...step, endpoint } : null
        })
        .filter((step): step is FlowStep => step !== null),
    }))
    .filter((flow) => flow.steps.length >= 2)

  return flows.length > 0 ? { flows } : null
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '#quot;')
    .replace(/\r?\n/g, ' ')
}

export type MermaidKind = 'flowchart' | 'sequence'

/** Render validated flows as a Mermaid diagram. */
export function flowsToMermaid(
  response: FlowsResponse,
  kind: MermaidKind = 'flowchart',
): string {
  if (kind === 'sequence') {
    const lines = [
      'sequenceDiagram',
      '  autonumber',
      '  actor User',
      '  participant API',
    ]

    response.flows.forEach((flow, flowIndex) => {
      if (flowIndex > 0)
        lines.push('  Note over User,API: ' + escapeText(flow.name))
      for (const step of flow.steps) {
        lines.push(
          `  User->>API: ${escapeText(`${step.title} — ${step.endpoint}`)}`,
        )
      }
    })

    return lines.join('\n')
  }

  const lines = ['flowchart TD']

  response.flows.forEach((flow, flowIndex) => {
    const flowId = `flow${flowIndex}`
    lines.push(`  subgraph ${flowId}["${escapeText(flow.name)}"]`)
    lines.push('    direction TB')

    flow.steps.forEach((step, stepIndex) => {
      const nodeId = `${flowId}s${stepIndex}`
      const label = `${escapeText(`${stepIndex + 1}. ${step.title}`)}<br/>${escapeText(step.endpoint)}`
      lines.push(`    ${nodeId}["${label}"]`)
      if (stepIndex > 0) {
        lines.push(`    ${flowId}s${stepIndex - 1} --> ${nodeId}`)
      }
    })

    lines.push('  end')
  })

  return lines.join('\n')
}
