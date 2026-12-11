/**
 * Pure, worker-safe diagram graph builder.
 *
 * `DiagramView` and the Web Worker both call this function. Keeping it here
 * (instead of inside the component) means the expensive Dagre layout can run
 * off the main thread while the exact same code stays unit testable.
 */

import {
  buildEndpointMap,
  buildSchemaGraph,
  layoutGraph,
  type GraphEdge,
  type GraphNode,
} from './graph.ts'
import type { ApiModel } from './model.ts'

export type DiagramMode = 'schemas' | 'endpoints'

export type DiagramGraphOptions = {
  mode: DiagramMode
  /** Tag filter. Omit or pass `undefined` for all tags. */
  tag?: string
  /** Restrict the schema graph to a schema neighborhood. */
  focus?: { schema: string; depth: number }
}

export type DiagramGraphResult = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  truncated: boolean
  warning?: string
  totalNodes?: number
  totalEndpoints?: number
  totalSchemas?: number
}

/**
 * Build (and lay out) the diagram for the requested view and filters.
 *
 * The returned nodes already have absolute positions from Dagre, so the result
 * can be structured-cloned between a worker and the main thread.
 */
export function buildDiagramGraph(
  model: ApiModel,
  options: DiagramGraphOptions,
): DiagramGraphResult {
  if (options.mode === 'schemas') {
    const result = buildSchemaGraph(model, {
      focus: options.focus,
      tag: options.tag,
    })

    return {
      ...result,
      nodes: layoutGraph(result.nodes, result.edges),
    }
  }

  return buildEndpointMap(model, { tag: options.tag })
}
