import { estimateTokens } from './tokens.ts'
import type { ApiSummary } from './summary.ts'

/** Tokens reserved for instructions and the model's reply inside one request. */
const PROMPT_OVERHEAD_TOKENS = 300
const LOCAL_CHUNK_CAP_TOKENS = 3_000
const CLOUD_CHUNK_CAP_TOKENS = 12_000
const DEFAULT_CONTEXT_TOKENS = 8_192

/**
 * Input tokens allowed per request. A quarter of the context window leaves
 * room for the reply and the reduce step; small local models get a lower cap
 * because they lose accuracy on long inputs.
 */
export function chunkBudgetTokens(
  contextWindowTokens: number | undefined,
  isLocal: boolean,
): number {
  const context = contextWindowTokens ?? DEFAULT_CONTEXT_TOKENS
  const cap = isLocal ? LOCAL_CHUNK_CAP_TOKENS : CLOUD_CHUNK_CAP_TOKENS
  return Math.max(1_024, Math.min(Math.floor(context * 0.25), cap))
}

/** True when the whole summary fits in one request, so no chunking is needed. */
export function fitsSingleRequest(summary: ApiSummary, budgetTokens: number) {
  return (
    estimateTokens(JSON.stringify(summary)) + PROMPT_OVERHEAD_TOKENS <=
    budgetTokens
  )
}

/** Greedily pack items into groups whose estimated tokens stay within budget. */
export function packByBudget<T>(
  items: readonly T[],
  budgetTokens: number,
  toText: (item: T) => string = (item) => JSON.stringify(item),
): T[][] {
  const groups: T[][] = []
  let current: T[] = []
  let currentTokens = 0
  for (const item of items) {
    const tokens = estimateTokens(toText(item))
    if (current.length > 0 && currentTokens + tokens > budgetTokens) {
      groups.push(current)
      current = []
      currentTokens = 0
    }
    current.push(item)
    currentTokens += tokens
  }
  if (current.length > 0) groups.push(current)
  return groups
}

export type RelationshipRecord =
  | { endpoint: string; requestSchema?: string; responseSchemas: string[] }
  | { schema: string; references: string[] }

export type ApiChunkPlan = {
  structure: Array<Record<string, unknown>>
  endpoints: ApiSummary['endpoints'][]
  schemas: ApiSummary['schemas'][]
  relationships: RelationshipRecord[][]
}

/**
 * Split the compact summary into logically grouped chunks. Endpoint and
 * schema records keep their own references (request/response schema names,
 * `references`), so relationships survive chunking without re-sending the
 * whole document.
 */
export function planApiChunks(
  summary: ApiSummary,
  budgetTokens: number,
): ApiChunkPlan {
  const structure = {
    title: summary.title,
    version: summary.version,
    description: summary.description,
    servers: summary.servers,
    auth: summary.auth,
    endpointCount: summary.endpointCount,
    schemaCount: summary.schemaCount,
    truncated: summary.truncated,
  }

  const relationships: RelationshipRecord[] = [
    ...summary.endpoints
      .filter((endpoint) => endpoint.requestSchema || endpoint.responseSchemas)
      .map<RelationshipRecord>((endpoint) => ({
        endpoint: `${endpoint.method} ${endpoint.path}`,
        ...(endpoint.requestSchema
          ? { requestSchema: endpoint.requestSchema }
          : {}),
        responseSchemas: [
          ...new Set(Object.values(endpoint.responseSchemas ?? {})),
        ],
      })),
    ...summary.schemas
      .filter((schema) => schema.references.length > 0)
      .map<RelationshipRecord>((schema) => ({
        schema: schema.name,
        references: schema.references,
      })),
  ]

  return {
    structure: [structure],
    endpoints: packByBudget(summary.endpoints, budgetTokens),
    schemas: packByBudget(summary.schemas, budgetTokens),
    relationships: packByBudget(relationships, budgetTokens),
  }
}
