/**
 * Strict-JSON validation and Mermaid rendering for the "Suggest user flows"
 * feature. The model is asked to return JSON; we validate it with zod before
 * rendering anything.
 */

import { load as loadYaml } from 'js-yaml'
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
const METHOD_ONLY = new RegExp(`^(?:${METHOD_PATTERN})$`, 'i')
const METHOD_TOKEN = new RegExp(`^(${METHOD_PATTERN})$`, 'i')
const METHOD_FIRST = new RegExp(
  `^(${METHOD_PATTERN})\\b[\\s:;,-]*(\\/\\S*)`,
  'i',
)
const PATH_FIRST = new RegExp(
  `^(\\/\\S*?)[\\s,;:-]+(${METHOD_PATTERN})\\b`,
  'i',
)
const EMBEDDED_METHOD = new RegExp(
  `\\b(${METHOD_PATTERN})\\b\\s*[:;-]?\\s*(\\/\\S+)`,
  'i',
)
const PATH_ONLY = /^(\/\S*)/
const OPERATION_ID_FORM =
  /^(?:(get|post|put|patch|delete|head|options|trace|query)\s+)?([A-Za-z_$][\w$.-]*)$/i
const URL_PATTERN = /https?:\/\/[^\s,;]+/i
const PREFIX_LABEL =
  /^(?:endpoint|api|route|request|call|step)\b\s*\d*\s*[:=]\s*/i
const NUMBERED_STEP = /^(?:step\s*)?\d+\s*[.):-]\s*/i

function cleanPath(value: string): string | null {
  let path = value.trim().split(/[?#]/, 1)[0] ?? ''
  path = path.replace(/[),.;:]+$/, '')
  // Models sometimes attach "(operationId)" to a path without a space.
  path = path.replace(/\([^/()]*\)$/, '')
  path = path.replace(/\/+$/, '') || '/'
  return path.startsWith('/') ? path : null
}

/**
 * Canonicalize "METHOD /path" strings from small models: casing, extra
 * whitespace, markdown/tag decoration, full URLs, numbering, trailing
 * annotations, and operation ids. Returns a path-only string when no method is
 * present, or an operation id (optionally method-prefixed) for the filter.
 */
function normalizeEndpoint(raw: unknown, method?: unknown): string | null {
  if (isRecord(raw)) {
    const methodField = findField(raw, ['method', 'verb', 'httpMethod'])
    const pathField = findField(raw, ['path', 'url', 'route', 'uri'])
    if (pathField !== undefined) {
      return normalizeEndpoint(pathField, methodField ?? method)
    }
    for (const [key, value] of Object.entries(raw)) {
      const keyMethod = key.trim().toUpperCase()
      if (
        HTTP_METHODS.has(keyMethod) &&
        (typeof value === 'string' || isRecord(value))
      ) {
        return normalizeEndpoint(value, keyMethod)
      }
    }
    return normalizeEndpoint(
      findField(raw, ['operationId', 'operation', 'id']),
      methodField ?? method,
    )
  }
  if (typeof raw !== 'string') return null

  let text = raw
    .replace(/[`"'“”‘’]/g, '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return null

  for (let pass = 0; pass < 3; pass += 1) {
    const before = text
    text = text
      .replace(/^[-*•]+\s*/, '')
      .replace(/^\[[^\]]+\]\s*/, '')
      .replace(PREFIX_LABEL, '')
      .replace(NUMBERED_STEP, '')
      .trim()
    if (before === text) break
  }
  if (!text) return null

  const methodText = asText(method)?.toUpperCase()
  const explicitMethod =
    methodText && HTTP_METHODS.has(methodText) ? methodText : undefined

  const url = URL_PATTERN.exec(text)
  if (url) {
    let pathname: string
    try {
      pathname = new URL(url[0]).pathname
    } catch {
      const match = /^https?:\/\/[^/]+(\/.*)?$/i.exec(url[0])
      pathname = match?.[1] ?? '/'
    }
    const prefixMethod = METHOD_TOKEN.exec(text.slice(0, url.index).trim())?.[1]
    text =
      `${(prefixMethod ?? explicitMethod ?? '').toUpperCase()} ${pathname}`.trim()
  }
  text = text.replace(/^https?\s+/i, '').trim()
  if (!text) return null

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

  const embedded = EMBEDDED_METHOD.exec(text)
  if (embedded) {
    const path = cleanPath(embedded[2]!)
    if (!path) return null
    return `${embedded[1]!.toUpperCase()} ${path}`
  }

  const pathOnly = PATH_ONLY.exec(text)
  if (pathOnly) {
    const path = cleanPath(pathOnly[1]!)
    if (!path) return null
    return explicitMethod ? `${explicitMethod} ${path}` : path
  }

  const operation = OPERATION_ID_FORM.exec(text)
  if (!operation) return null
  const operationMethod = operation[1]?.toUpperCase() ?? explicitMethod
  const id = operation[2]!
  return operationMethod ? `${operationMethod} ${id}` : id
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

  let method = findField(raw, METHOD_ALIASES)
  let endpointField = findField(raw, ENDPOINT_ALIASES)
  const endpointText = asText(endpointField)
  if (endpointText && METHOD_ONLY.test(endpointText)) {
    method = method ?? endpointText
    endpointField = undefined
  }
  let endpoint = normalizeEndpoint(endpointField, method)
  if (!endpoint) {
    endpoint = normalizeEndpoint(findField(raw, PATH_ALIASES), method)
  }
  if (!endpoint) {
    endpoint = normalizeEndpoint(
      findField(raw, ['operationId', 'operation', 'actionId']),
      method,
    )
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

/**
 * Tolerant parser for near-JSON from small models: single or smart quotes,
 * unquoted keys and values, comments, raw newlines in strings, trailing
 * commas, ellipsis placeholders, and responses truncated before the final
 * closing brackets. Values are still validated by the strict Zod schema.
 */
function parseLooseJson(input: string, startIndex: number): unknown {
  const text = input
    .replace(/[\u201c\u201d\u201e\u201f]/g, '"')
    .replace(/[\u2018\u2019\u201a\u201b]/g, "'")

  let pos = startIndex
  const len = text.length
  const MAX_DEPTH = 30

  function skipTrivia() {
    while (pos < len) {
      const ch = text[pos]
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        pos += 1
        continue
      }
      if (ch === '/' && text[pos + 1] === '/') {
        pos += 2
        while (pos < len && text[pos] !== '\n') pos += 1
        continue
      }
      if (ch === '/' && text[pos + 1] === '*') {
        pos += 2
        while (pos < len && !(text[pos] === '*' && text[pos + 1] === '/')) {
          pos += 1
        }
        if (pos < len) pos += 2
        continue
      }
      break
    }
  }

  function parseString(quote: string): string {
    pos += 1
    let out = ''
    while (pos < len) {
      const ch = text[pos]!
      pos += 1
      if (ch === '\\') {
        if (pos >= len) break
        const esc = text[pos]!
        pos += 1
        if (esc === 'u') {
          const hex = text.slice(pos, pos + 4)
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            out += String.fromCharCode(parseInt(hex, 16))
            pos += 4
          } else {
            out += 'u'
          }
        } else {
          const escapes: Record<string, string> = {
            n: '\n',
            r: '\r',
            t: '\t',
            b: '\b',
            f: '\f',
            '\\': '\\',
            '"': '"',
            "'": "'",
            '`': '`',
            '/': '/',
          }
          out += escapes[esc] ?? esc
        }
      } else if (ch === quote) {
        return out
      } else {
        out += ch
      }
    }
    return out
  }

  function parseObject(depth: number): JsonRecord {
    pos += 1
    const obj: JsonRecord = {}
    while (pos < len) {
      skipTrivia()
      if (pos >= len) break
      const ch = text[pos]!
      if (ch === '}') {
        pos += 1
        break
      }
      if (ch === ',') {
        pos += 1
        continue
      }
      if (text.startsWith('...', pos)) {
        pos += 3
        continue
      }

      let key: string | undefined
      if (ch === '"' || ch === "'" || ch === '`') {
        key = parseString(ch)
      } else {
        const match = /^[^:\s,{}[\]]+/.exec(text.slice(pos))
        if (!match) {
          pos += 1
          continue
        }
        key = match[0]
        pos += match[0].length
      }
      skipTrivia()
      if (text[pos] === ':') pos += 1
      skipTrivia()

      const beforeValue = pos
      const value = parseValue(depth + 1)
      if (value !== undefined && key) obj[key] = value
      if (pos === beforeValue) pos += 1

      skipTrivia()
      if (text[pos] === ',') {
        pos += 1
      } else if (text[pos] === '}') {
        pos += 1
        break
      }
    }
    return obj
  }

  function parseArray(depth: number): unknown[] {
    pos += 1
    const arr: unknown[] = []
    while (pos < len) {
      skipTrivia()
      if (pos >= len) break
      const ch = text[pos]!
      if (ch === ']') {
        pos += 1
        break
      }
      if (ch === ',') {
        pos += 1
        continue
      }
      if (text.startsWith('...', pos)) {
        pos += 3
        continue
      }
      const beforeValue = pos
      const value = parseValue(depth + 1)
      if (value !== undefined) arr.push(value)
      if (pos === beforeValue) pos += 1
    }
    return arr
  }

  function parseValue(depth: number): unknown {
    skipTrivia()
    if (pos >= len || depth > MAX_DEPTH) return undefined
    const ch = text[pos]!
    if (ch === '{') return parseObject(depth)
    if (ch === '[') return parseArray(depth)
    if (ch === '"' || ch === "'" || ch === '`') return parseString(ch)

    if (ch === '-' || ch === '+' || ch === '.' || (ch >= '0' && ch <= '9')) {
      const match = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(
        text.slice(pos),
      )
      if (match) {
        pos += match[0].length
        const num = Number(match[0])
        if (!Number.isNaN(num)) return num
      }
      if (text.startsWith('...', pos)) {
        pos += 3
        return undefined
      }
    }

    const ident = /^[A-Za-z_$][\w$]*/.exec(text.slice(pos))
    if (ident) {
      const lower = ident[0].toLowerCase()
      if (lower === 'true') {
        pos += ident[0].length
        return true
      }
      if (lower === 'false') {
        pos += ident[0].length
        return false
      }
      if (lower === 'null' || lower === 'none') {
        pos += ident[0].length
        return null
      }
    }

    // Bare value (for example an unquoted endpoint string).
    let end = pos
    while (end < len) {
      const c = text[end]!
      if (c === ',' || c === '}' || c === ']' || c === '\n' || c === '\r') {
        break
      }
      end += 1
    }
    const raw = text.slice(pos, end).trim()
    if (!raw) return undefined
    pos = end
    return raw
  }

  return parseValue(0)
}

function normalizeWithSchema(
  json: unknown,
  schema: typeof flowsResponseSchema | typeof flowsChunkResponseSchema,
): FlowsResponse | null {
  const normalized = normalizeFlowsResponse(json)
  if (!normalized) return null
  const result = schema.safeParse(normalized)
  return result.success ? result.data : null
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
    const data = normalizeWithSchema(json, schema)
    if (data) return data
  }

  // Fallback for loose or truncated model output.
  const rawTexts: string[] = []
  const trimmed = text.trim().replace(/^\uFEFF/, '')
  const fenced = /```(?:json)?\s*([\s\S]*?)```/gi
  let match: RegExpExecArray | null
  while ((match = fenced.exec(trimmed))) rawTexts.push(match[1]!.trim())
  rawTexts.push(trimmed)

  // Try every bracket start so prose like "[Note] {flows: ...}" still parses.
  for (const raw of rawTexts) {
    const starts: number[] = []
    for (let index = 0; index < raw.length && starts.length < 64; index += 1) {
      const char = raw[index]
      if (char === '{' || char === '[') starts.push(index)
    }
    for (const start of starts) {
      const parsed = parseLooseJson(raw, start)
      if (parsed === undefined) continue
      sawJson = true
      const data = normalizeWithSchema(parsed, schema)
      if (data) return data
    }
  }

  // Some small models emit YAML-style flows despite the JSON instruction.
  for (const raw of rawTexts) {
    let parsed: unknown
    try {
      parsed = loadYaml(raw)
    } catch {
      continue
    }
    if (!isRecord(parsed) && !Array.isArray(parsed)) continue
    sawJson = true
    const data = normalizeWithSchema(parsed, schema)
    if (data) return data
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

type EndpointCandidate = Pick<ApiEndpoint, 'method' | 'path'> & {
  operationId?: string
  summary?: string
}

type CatalogEntry = {
  method: string
  path: string
  canonical: string
  shape: string
  operationId?: string
  summary?: string
}

function stripTrailingSlash(path: string): string {
  return path.replace(/\/+$/, '') || '/'
}

/** Compare paths ignoring template parameter names and extra slashes. */
function pathShape(path: string): string {
  return stripTrailingSlash(
    path
      .replace(/\/+/g, '/')
      .replace(/\$\{[^}/]+\}/g, '{}')
      .replace(/\{[^}/]+\}/g, '{}')
      .replace(/(^|\/):[^/]+/g, '$1{}')
      .replace(/(^|\/)<[^/]+>/g, '$1{}'),
  )
}

function operationKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function wordsOf(value: string): string[] {
  return (
    value
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[a-z0-9]+/g) ?? []
  )
}

function hasPathSuffix(candidate: string, suffix: string): boolean {
  if (suffix === '/') return candidate === '/'
  return candidate === suffix || candidate.endsWith(suffix)
}

/** Choose between methods sharing a path using the step's own wording. */
function pickByHint(
  entries: readonly CatalogEntry[],
  hints: { title?: string; description?: string },
): CatalogEntry | null {
  if (entries.length === 1) return entries[0] ?? null
  if (entries.length === 0) return null

  const hintText = [hints.title, hints.description]
    .filter((value): value is string => Boolean(value))
    .join(' ')
    .toLowerCase()
  const hintWords = new Set(wordsOf(hintText))
  if (hintWords.size === 0) return null

  const hintCompact = operationKey(hintText)
  let best: CatalogEntry | null = null
  let bestScore = 0
  let tied = false
  for (const entry of entries) {
    let score = 0
    if (entry.operationId) {
      const opKey = operationKey(entry.operationId)
      if (opKey && hintCompact.includes(opKey)) score += 4
      else {
        score += wordsOf(entry.operationId).filter((word) =>
          hintWords.has(word),
        ).length
      }
    }
    if (entry.summary) {
      const summary = entry.summary.toLowerCase()
      if (hintText.includes(summary) || summary.includes(hintText)) score += 3
      score += wordsOf(summary).filter(
        (word) => word.length > 1 && hintWords.has(word),
      ).length
    }
    if (score > bestScore) {
      best = entry
      bestScore = score
      tied = false
    } else if (score === bestScore && score > 0) {
      tied = true
    }
  }
  return best && !tied ? best : null
}

/**
 * Remove every AI-generated step that is not an active API endpoint. Tolerates
 * decorated output (tags, base paths, full URLs, template parameter names,
 * operation ids, and path-only steps) as long as it resolves uniquely to a real
 * endpoint in the catalog.
 */
export function filterFlowsByEndpoints(
  response: FlowsResponse,
  endpoints: readonly EndpointCandidate[],
): FlowsResponse | null {
  const entries: CatalogEntry[] = endpoints.map((endpoint) => ({
    method: endpoint.method.toUpperCase(),
    path: stripTrailingSlash(endpoint.path),
    canonical: `${endpoint.method.toUpperCase()} ${stripTrailingSlash(endpoint.path)}`,
    shape: pathShape(endpoint.path),
    ...(endpoint.operationId ? { operationId: endpoint.operationId } : {}),
    ...(endpoint.summary ? { summary: endpoint.summary } : {}),
  }))

  const byCanonical = new Map<string, CatalogEntry>()
  const byShape = new Map<string, CatalogEntry[]>()
  const byMethodShape = new Map<string, CatalogEntry[]>()
  const byOperation = new Map<string, CatalogEntry[]>()
  const push = (
    map: Map<string, CatalogEntry[]>,
    key: string,
    entry: CatalogEntry,
  ) => {
    const list = map.get(key) ?? []
    list.push(entry)
    map.set(key, list)
  }
  for (const entry of entries) {
    byCanonical.set(entry.canonical, entry)
    push(byShape, entry.shape, entry)
    push(byMethodShape, `${entry.method} ${entry.shape}`, entry)
    if (entry.operationId) {
      push(byOperation, operationKey(entry.operationId), entry)
    }
  }

  const longestSuffixMatches = (
    candidates: readonly CatalogEntry[],
    target: string,
    shape: string,
  ): CatalogEntry[] => {
    const matching = candidates.filter(
      (entry) =>
        hasPathSuffix(target, entry.path) || hasPathSuffix(shape, entry.shape),
    )
    if (matching.length <= 1) return matching
    const longest = Math.max(
      ...matching.map((entry) =>
        Math.max(entry.path.length, entry.shape.length),
      ),
    )
    return matching.filter(
      (entry) => Math.max(entry.path.length, entry.shape.length) === longest,
    )
  }

  const resolve = (
    value: string,
    hints: { title?: string; description?: string },
  ): string | null => {
    const normalized = normalizeEndpoint(value)
    if (!normalized) return null
    const exact = byCanonical.get(normalized)
    if (exact) return exact.canonical

    const methodMatch =
      /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE|QUERY)\s+(.+)$/i.exec(
        normalized,
      )
    const method = methodMatch?.[1]?.toUpperCase()
    const target = methodMatch?.[2] ?? normalized

    if (target.startsWith('/')) {
      const shape = pathShape(target)
      if (method) {
        const sameMethod = entries.filter((entry) => entry.method === method)
        const exactPath = byCanonical.get(`${method} ${target}`)
        if (exactPath) return exactPath.canonical
        const shaped = byMethodShape.get(`${method} ${shape}`)
        if (shaped?.length === 1) return shaped[0]!.canonical
        const suffix = longestSuffixMatches(sameMethod, target, shape)
        if (suffix.length === 1) return suffix[0]!.canonical
        return null
      }

      const exactShaped = byShape.get(shape) ?? []
      const candidates =
        exactShaped.length > 0
          ? exactShaped
          : longestSuffixMatches(entries, target, shape)
      if (candidates.length === 1) return candidates[0]!.canonical
      return pickByHint(candidates, hints)?.canonical ?? null
    }

    // Operation id form: "listPets" or "GET listPets".
    const operations = byOperation.get(operationKey(target)) ?? []
    const candidates = method
      ? operations.filter((entry) => entry.method === method)
      : operations
    if (candidates.length === 1) return candidates[0]!.canonical
    return null
  }

  const flows = response.flows
    .map((flow) => ({
      ...flow,
      steps: flow.steps
        .map((step) => {
          const endpoint = resolve(step.endpoint, {
            title: step.title,
            description: step.description,
          })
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
