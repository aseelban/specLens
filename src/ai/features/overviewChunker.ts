import type { ApiModel, HttpMethod } from '../../core/model.ts'

export const UNTAGGED_TAG = 'General'
export const MAX_ENDPOINTS_PER_CHUNK = 10
/** Specs at or below this size take one request, exactly as before. */
export const SINGLE_PASS_ENDPOINT_LIMIT = 12

export type OverviewEndpoint = {
  method: HttpMethod
  path: string
  summary?: string
}

export type OverviewChunk = {
  /** 1-based position in the sequential pass. */
  index: number
  tag: string
  /** 1-based part number when a tag is split, otherwise undefined. */
  part?: number
  parts?: number
  endpoints: OverviewEndpoint[]
}

/** Compact line sent to the model: `- METHOD /path : summary`. */
export function formatEndpointLine(endpoint: OverviewEndpoint): string {
  const summary = endpoint.summary?.replace(/\s+/g, ' ').trim()
  return `- ${endpoint.method.toUpperCase()} ${endpoint.path}${summary ? ` : ${summary}` : ''}`
}

export function formatChunkEndpoints(chunk: OverviewChunk): string {
  return chunk.endpoints.map(formatEndpointLine).join('\n')
}

/**
 * Group endpoints by their primary tag (`General` when untagged) and split any
 * tag with more than 10 endpoints into sub-chunks of at most 10.
 */
export function planOverviewChunks(model: ApiModel): OverviewChunk[] {
  const groups = new Map<string, OverviewEndpoint[]>()
  for (const endpoint of model.endpoints) {
    const tag = endpoint.tags[0]?.trim() || UNTAGGED_TAG
    const group = groups.get(tag) ?? []
    group.push({
      method: endpoint.method,
      path: endpoint.path,
      ...(endpoint.summary ? { summary: endpoint.summary } : {}),
    })
    groups.set(tag, group)
  }

  const chunks: OverviewChunk[] = []
  for (const [tag, endpoints] of groups) {
    const partCount = Math.ceil(endpoints.length / MAX_ENDPOINTS_PER_CHUNK)
    for (let part = 0; part < partCount; part += 1) {
      chunks.push({
        index: chunks.length + 1,
        tag,
        ...(partCount > 1 ? { part: part + 1, parts: partCount } : {}),
        endpoints: endpoints.slice(
          part * MAX_ENDPOINTS_PER_CHUNK,
          (part + 1) * MAX_ENDPOINTS_PER_CHUNK,
        ),
      })
    }
  }
  return chunks
}

/** Specs with 12 endpoints or fewer skip chunking entirely. */
export function fitsSinglePass(model: ApiModel): boolean {
  return model.endpoints.length <= SINGLE_PASS_ENDPOINT_LIMIT
}
