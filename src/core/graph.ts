/**
 * Pure graph builders for the explorer diagrams.
 *
 * React Flow consumes the node/edge shapes returned here, but nothing in this
 * module imports React or the DOM. That keeps the graph logic easy to unit test
 * and lets the UI stay a thin rendering layer.
 *
 * Diagram conventions:
 * - Schema graph: one node per named schema, one edge per referenced schema.
 * - Endpoint map: one group node per tag, endpoint children inside the group,
 *   and one node per schema used by the visible endpoints. Edges go from an
 *   endpoint to the schemas it uses.
 */

import { graphlib, layout as dagreLayout } from '@dagrejs/dagre'
import type { Edge, Node } from '@xyflow/react'
import type {
  ApiEndpoint,
  ApiModel,
  ApiTag,
  HttpMethod,
  Schema,
  SchemaKind,
  SchemaRef,
} from './model.ts'
import { schemaTypeLabel } from './schemaLabel.ts'

export { schemaTypeLabel } from './schemaLabel.ts'

/* -------------------------------------------------------------------------- */
/* Constants and public types                                                 */
/* -------------------------------------------------------------------------- */

export const DEFAULT_MAX_SCHEMA_NODES = 300
export const DEFAULT_MAX_ENDPOINT_NODES = 200
export const DEFAULT_MAX_ENDPOINT_SCHEMAS = 80

export const SCHEMA_NODE_WIDTH = 240
export const SCHEMA_NODE_HEIGHT = 148
export const ENDPOINT_NODE_WIDTH = 220
export const ENDPOINT_NODE_HEIGHT = 56
export const TAG_HEADER_HEIGHT = 34
export const TAG_PADDING = 14
export const TAG_COLUMNS = 2
export const TAG_GAP = 12
/** Approximate rendered height of one schema preview property row. */
export const SCHEMA_PREVIEW_ROW_HEIGHT = 18

export type SchemaPreviewProperty = {
  name: string
  type: string
  required: boolean
}

export type SchemaNodeData = {
  kind: 'schema'
  name: string
  schemaKind: SchemaKind
  description?: string
  /** First fields shown in the collapsed card. */
  properties: SchemaPreviewProperty[]
  /** Remaining fields, revealed when the card is expanded. */
  hiddenProperties: SchemaPreviewProperty[]
  moreCount: number
  /** Set by the UI while the card is expanded. */
  expanded?: boolean
  /** Set by the UI; toggles the expanded state. */
  onToggleExpand?: () => void
} & Record<string, unknown>

export type EndpointNodeData = {
  kind: 'endpoint'
  endpointId: string
  method: HttpMethod
  path: string
  summary?: string
  tags: string[]
  schemaNames: string[]
} & Record<string, unknown>

export type TagNodeData = {
  kind: 'tag'
  name: string
  description?: string
  endpointCount: number
} & Record<string, unknown>

export type SchemaGraphNode = Node<SchemaNodeData, 'schema'>
export type EndpointGraphNode = Node<EndpointNodeData, 'endpoint'>
export type TagGraphNode = Node<TagNodeData, 'tag'>
export type GraphNode = SchemaGraphNode | EndpointGraphNode | TagGraphNode

export type SchemaEdgeData = {
  kind: 'reference'
  labels: string[]
  array: boolean
  optional: boolean
} & Record<string, unknown>

export type EndpointEdgeData = {
  kind: 'uses'
  method: HttpMethod
} & Record<string, unknown>

export type SchemaGraphEdge = Edge<SchemaEdgeData, 'reference'>
export type EndpointGraphEdge = Edge<EndpointEdgeData, 'uses'>
export type GraphEdge = SchemaGraphEdge | EndpointGraphEdge

export type SchemaReference = {
  source: string
  target: string
  /** Property (or composition) names that create the edge. */
  labels: string[]
  array: boolean
  optional: boolean
}

export type SchemaGraphOptions = {
  /** Maximum number of schema nodes. Defaults to 300. */
  maxNodes?: number
  /** How many properties to preview per node. Defaults to 5. */
  maxProperties?: number
  /** Restrict the graph to the neighborhood of one schema. */
  focus?: { schema: string; depth?: number }
  /** Restrict to schemas used by endpoints carrying this tag. */
  tag?: string
}

export type SchemaGraphResult = {
  nodes: SchemaGraphNode[]
  edges: SchemaGraphEdge[]
  truncated: boolean
  /** Number of schema nodes before the cap was applied. */
  totalNodes: number
  warning?: string
}

export type EndpointMapOptions = {
  /** Maximum number of endpoint child nodes. Defaults to 200. */
  maxEndpoints?: number
  /** Maximum number of schema nodes. Defaults to 80. */
  maxSchemas?: number
  /** Restrict to endpoints carrying this tag. */
  tag?: string
}

export type EndpointMapResult = {
  nodes: GraphNode[]
  edges: EndpointGraphEdge[]
  truncated: boolean
  /** Number of endpoints before the cap was applied. */
  totalEndpoints: number
  /** Number of distinct schemas before the cap was applied. */
  totalSchemas: number
  warning?: string
}

export type LayoutOptions = {
  rankdir?: 'TB' | 'BT' | 'LR' | 'RL'
  nodesep?: number
  ranksep?: number
  marginx?: number
  marginy?: number
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

function schemaNodeId(name: string): string {
  return `schema:${name}`
}

export function endpointNodeId(id: string): string {
  return `endpoint:${id}`
}

function tagNodeId(name: string): string {
  return `tag:${name}`
}

/** Sort a response status map into the order people expect to read it. */
export function compareResponseStatuses(a: string, b: string): number {
  const numeric = (status: string) => /^\d+$/.test(status)
  if (numeric(a) && numeric(b)) return Number(a) - Number(b)
  if (numeric(a)) return -1
  if (numeric(b)) return 1
  if (a === 'default') return 1
  if (b === 'default') return -1
  return a.localeCompare(b)
}

/** Schema dependency edges including the property labels that created them. */
export function getSchemaReferences(schema: Schema): SchemaReference[] {
  type Occurrence = {
    labels: Set<string>
    array: boolean
    optional: boolean
  }

  const occurrences = new Map<string, Occurrence>()

  function add(
    target: string | undefined,
    label: string,
    optional: boolean,
    array: boolean,
  ) {
    if (!target) return

    const existing = occurrences.get(target)
    if (existing) {
      if (label) existing.labels.add(label)
      existing.array = existing.array || array
      existing.optional = existing.optional || optional
      return
    }

    occurrences.set(target, {
      labels: new Set(label ? [label] : []),
      array,
      optional,
    })
  }

  function walk(
    node: SchemaRef,
    path: string[],
    required: boolean,
    arrayContext: boolean,
  ) {
    if (node.schemaName) {
      add(node.schemaName, path.join('.'), !required, arrayContext)
    }

    if (node.kind === 'array' && node.items) {
      walk(node.items, path, required, true)
    }

    for (const property of node.properties ?? []) {
      walk(property, [...path, property.name], property.required, arrayContext)
    }

    const compositions: Array<'oneOf' | 'allOf' | 'anyOf'> = [
      'oneOf',
      'allOf',
      'anyOf',
    ]
    for (const key of compositions) {
      for (const name of node[key] ?? []) {
        add(name, path.join('.') || key, !required, arrayContext)
      }
    }
  }

  walk(schema, [], true, false)

  // `references` is a superset of what the walk above finds (it also covers
  // references nested inside inline compositions). Keep any leftovers visible.
  for (const name of schema.references) {
    if (!occurrences.has(name)) add(name, '', false, false)
  }

  return [...occurrences.entries()]
    .map(([target, occurrence]) => ({
      source: schema.name,
      target,
      labels: [...occurrence.labels],
      array: occurrence.array,
      optional: occurrence.optional,
    }))
    .sort((a, b) => a.target.localeCompare(b.target))
}

/**
 * Rendered height for a schema preview card.
 * Capped at 12 rows: expanded cards with more fields scroll vertically
 * inside the card instead of growing without bound.
 */
export function schemaNodeHeight(propertyCount: number): number {
  return Math.max(
    SCHEMA_NODE_HEIGHT,
    58 + Math.min(propertyCount, 12) * SCHEMA_PREVIEW_ROW_HEIGHT,
  )
}

function createSchemaNode(
  schema: Schema,
  maxProperties: number,
): SchemaGraphNode {
  const allPreview: SchemaPreviewProperty[] = (schema.properties ?? []).map(
    (property) => ({
      name: property.name,
      type: schemaTypeLabel(property),
      required: property.required,
    }),
  )
  const preview = allPreview.slice(0, maxProperties)
  const hiddenProperties = allPreview.slice(maxProperties)

  return {
    id: schemaNodeId(schema.name),
    type: 'schema',
    position: { x: 0, y: 0 },
    width: SCHEMA_NODE_WIDTH,
    height: schemaNodeHeight(preview.length),
    ariaLabel: `Schema ${schema.name}`,
    data: {
      kind: 'schema',
      name: schema.name,
      schemaKind: schema.kind,
      description: schema.description,
      properties: preview,
      hiddenProperties,
      moreCount: hiddenProperties.length,
    },
  }
}

function referenceEdgeStyle(
  reference: Pick<SchemaReference, 'array' | 'optional'>,
): { strokeDasharray?: string } {
  if (reference.array && reference.optional) return { strokeDasharray: '2 2' }
  if (reference.array) return { strokeDasharray: '6 3' }
  if (reference.optional) return { strokeDasharray: '2 3' }
  return {}
}

function createSchemaEdges(
  names: Set<string>,
  model: ApiModel,
): SchemaGraphEdge[] {
  const edges: SchemaGraphEdge[] = []

  for (const name of names) {
    const schema = model.schemas[name]
    if (!schema) continue

    for (const reference of getSchemaReferences(schema)) {
      if (!names.has(reference.target)) continue

      edges.push({
        id: `schema-edge:${name}->${reference.target}`,
        type: 'reference',
        source: schemaNodeId(name),
        target: schemaNodeId(reference.target),
        label:
          reference.labels.length > 0 ? reference.labels.join(', ') : undefined,
        style: referenceEdgeStyle(reference),
        markerEnd: { type: 'arrowclosed', width: 14, height: 14 },
        data: {
          kind: 'reference',
          labels: reference.labels,
          array: reference.array,
          optional: reference.optional,
        },
      })
    }
  }

  return edges.sort((a, b) => a.id.localeCompare(b.id))
}

/** Schema adjacency (both directions) used by focus mode and highlighting. */
export function buildSchemaAdjacency(
  model: ApiModel,
): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>()

  for (const name of Object.keys(model.schemas)) {
    adjacency.set(name, new Set())
  }

  for (const [name, schema] of Object.entries(model.schemas)) {
    const source = adjacency.get(name)
    if (!source) continue

    for (const target of schema.references) {
      if (!adjacency.has(target)) continue
      source.add(target)
      adjacency.get(target)?.add(name)
    }
  }

  return adjacency
}

function neighborhoodNames(
  adjacency: Map<string, Set<string>>,
  root: string,
  depth: number,
): Set<string> {
  const seen = new Set<string>([root])
  let frontier = [root]

  for (let level = 0; level < Math.max(0, depth); level += 1) {
    const next: string[] = []

    for (const name of frontier) {
      for (const neighbor of adjacency.get(name) ?? []) {
        if (seen.has(neighbor)) continue
        seen.add(neighbor)
        next.push(neighbor)
      }
    }

    frontier = next
    if (frontier.length === 0) break
  }

  return seen
}

/** Named schemas referenced by an endpoint (parameters, body, responses). */
export function endpointSchemaNames(endpoint: ApiEndpoint): string[] {
  const names = new Set<string>()

  for (const parameter of endpoint.parameters) {
    if (parameter.schemaName) names.add(parameter.schemaName)
  }
  if (endpoint.requestBody?.schemaName) {
    names.add(endpoint.requestBody.schemaName)
  }
  for (const response of Object.values(endpoint.responses)) {
    if (response.schemaName) names.add(response.schemaName)
  }

  return [...names]
}

/* -------------------------------------------------------------------------- */
/* Schema graph                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Build the schema relationship graph.
 *
 * When the selection exceeds `maxNodes`, the graph is capped and `truncated`
 * is set so the UI can prompt the user to search, filter by tag, or focus on a
 * schema.
 */
export function buildSchemaGraph(
  model: ApiModel,
  options: SchemaGraphOptions = {},
): SchemaGraphResult {
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_SCHEMA_NODES
  const maxProperties = options.maxProperties ?? 5

  let selected = new Set(Object.keys(model.schemas))

  if (options.tag) {
    // Start from the schemas the tagged endpoints use directly, then include
    // their one-hop references so the graph has enough context to be useful.
    const used = new Set<string>()
    for (const endpoint of model.endpoints) {
      if (!endpoint.tags.includes(options.tag)) continue
      for (const name of endpointSchemaNames(endpoint)) {
        if (model.schemas[name]) used.add(name)
      }
    }

    for (const name of [...used]) {
      for (const target of model.schemas[name]?.references ?? []) {
        if (model.schemas[target]) used.add(target)
      }
    }

    selected = used
  }

  if (options.focus && model.schemas[options.focus.schema]) {
    const adjacency = buildSchemaAdjacency(model)
    const focusNames = neighborhoodNames(
      adjacency,
      options.focus.schema,
      options.focus.depth ?? 2,
    )
    selected = new Set([...selected].filter((name) => focusNames.has(name)))
  }

  const allNames = [...selected].filter((name) => model.schemas[name])
  const totalNodes = allNames.length
  const truncated = totalNodes > maxNodes
  const visibleNames = truncated ? allNames.slice(0, maxNodes) : allNames
  const visibleSet = new Set(visibleNames)

  const nodes = visibleNames.map((name) =>
    createSchemaNode(model.schemas[name]!, maxProperties),
  )
  const edges = createSchemaEdges(visibleSet, model)

  return {
    nodes,
    edges,
    truncated,
    totalNodes,
    warning: truncated
      ? `Showing ${maxNodes.toLocaleString()} of ${totalNodes.toLocaleString()} schemas. Search, filter by tag, or focus on a schema to narrow the graph.`
      : undefined,
  }
}

/* -------------------------------------------------------------------------- */
/* Endpoint map                                                               */
/* -------------------------------------------------------------------------- */

type TagGroup = {
  tag: ApiTag
  endpoints: ApiEndpoint[]
}

function groupEndpointsByTag(
  model: ApiModel,
  tagFilter: string | undefined,
): { groups: TagGroup[]; endpoints: ApiEndpoint[] } {
  const groups = new Map<string, TagGroup>()
  const endpoints: ApiEndpoint[] = []

  const tagDescription = new Map(
    model.tags.map((tag) => [tag.name, tag.description]),
  )

  for (const endpoint of model.endpoints) {
    if (tagFilter && !endpoint.tags.includes(tagFilter)) continue

    const groupName = tagFilter ?? endpoint.tags[0] ?? 'Untagged'
    endpoints.push(endpoint)

    const existing = groups.get(groupName)
    if (existing) {
      existing.endpoints.push(endpoint)
    } else {
      groups.set(groupName, {
        tag: { name: groupName, description: tagDescription.get(groupName) },
        endpoints: [endpoint],
      })
    }
  }

  return { groups: [...groups.values()], endpoints }
}

function createEndpointNode(
  endpoint: ApiEndpoint,
  position: { x: number; y: number },
  parentId: string,
): EndpointGraphNode {
  return {
    id: endpointNodeId(endpoint.id),
    type: 'endpoint',
    parentId,
    position,
    width: ENDPOINT_NODE_WIDTH,
    height: ENDPOINT_NODE_HEIGHT,
    zIndex: 1,
    ariaLabel: `${endpoint.method.toUpperCase()} ${endpoint.path}`,
    data: {
      kind: 'endpoint',
      endpointId: endpoint.id,
      method: endpoint.method,
      path: endpoint.path,
      summary: endpoint.summary,
      tags: endpoint.tags,
      schemaNames: endpointSchemaNames(endpoint),
    },
  }
}

/**
 * Build the endpoint map.
 *
 * Tags become parent nodes that contain their endpoints. Schema nodes are
 * shared targets and edges run from endpoints to the schemas they use.
 */
export function buildEndpointMap(
  model: ApiModel,
  options: EndpointMapOptions = {},
): EndpointMapResult {
  const maxEndpoints = options.maxEndpoints ?? DEFAULT_MAX_ENDPOINT_NODES
  const maxSchemas = options.maxSchemas ?? DEFAULT_MAX_ENDPOINT_SCHEMAS

  const { groups, endpoints } = groupEndpointsByTag(model, options.tag)
  const totalEndpoints = endpoints.length
  const endpointsTruncated = totalEndpoints > maxEndpoints

  const endpointIds = new Set(
    (endpointsTruncated ? endpoints.slice(0, maxEndpoints) : endpoints).map(
      (endpoint) => endpoint.id,
    ),
  )

  const visibleGroups: TagGroup[] = groups
    .map((group) => ({
      ...group,
      endpoints: group.endpoints.filter((endpoint) =>
        endpointIds.has(endpoint.id),
      ),
    }))
    .filter((group) => group.endpoints.length > 0)

  // Collect schemas used by the visible endpoints, then cap them.
  const usedSchemaNames = new Set<string>()
  for (const group of visibleGroups) {
    for (const endpoint of group.endpoints) {
      for (const name of endpointSchemaNames(endpoint)) {
        if (model.schemas[name]) usedSchemaNames.add(name)
      }
    }
  }
  const totalSchemas = usedSchemaNames.size
  const schemaNames = [...usedSchemaNames]
  const schemasTruncated = schemaNames.length > maxSchemas
  const visibleSchemaNames = schemasTruncated
    ? schemaNames.slice(0, maxSchemas)
    : schemaNames
  const visibleSchemaSet = new Set(visibleSchemaNames)

  // Tag group nodes.
  const tagNodes: TagGraphNode[] = []
  const endpointNodes: EndpointGraphNode[] = []

  for (const group of visibleGroups) {
    const columns = Math.min(TAG_COLUMNS, Math.max(1, group.endpoints.length))
    const rows = Math.ceil(group.endpoints.length / columns)
    const width =
      TAG_PADDING * 2 + columns * ENDPOINT_NODE_WIDTH + (columns - 1) * TAG_GAP
    const height =
      TAG_HEADER_HEIGHT +
      TAG_PADDING * 2 +
      rows * ENDPOINT_NODE_HEIGHT +
      (rows - 1) * TAG_GAP

    const groupId = tagNodeId(group.tag.name)
    tagNodes.push({
      id: groupId,
      type: 'tag',
      position: { x: 0, y: 0 },
      width,
      height,
      zIndex: 0,
      ariaLabel: `Tag ${group.tag.name}`,
      data: {
        kind: 'tag',
        name: group.tag.name,
        description: group.tag.description,
        endpointCount: group.endpoints.length,
      },
    })

    group.endpoints.forEach((endpoint, index) => {
      const column = index % columns
      const row = Math.floor(index / columns)
      endpointNodes.push(
        createEndpointNode(
          endpoint,
          {
            x: TAG_PADDING + column * (ENDPOINT_NODE_WIDTH + TAG_GAP),
            y:
              TAG_HEADER_HEIGHT +
              TAG_PADDING +
              row * (ENDPOINT_NODE_HEIGHT + TAG_GAP),
          },
          groupId,
        ),
      )
    })
  }

  const schemaNodes = visibleSchemaNames.map((name) =>
    createSchemaNode(model.schemas[name]!, 4),
  )

  // Layout only the top-level nodes. Endpoint children keep positions relative
  // to their tag group.
  const layoutEdges: EndpointGraphEdge[] = []
  const seenPairs = new Set<string>()
  for (const group of visibleGroups) {
    const groupId = tagNodeId(group.tag.name)
    for (const endpoint of group.endpoints) {
      for (const schemaName of endpointSchemaNames(endpoint)) {
        if (!visibleSchemaSet.has(schemaName)) continue
        const pair = `${groupId}->${schemaName}`
        if (seenPairs.has(pair)) continue
        seenPairs.add(pair)
        layoutEdges.push({
          id: `layout:${pair}`,
          source: groupId,
          target: schemaNodeId(schemaName),
          data: { kind: 'uses', method: endpoint.method },
        })
      }
    }
  }

  const laidOut = layoutGraph<GraphNode>(
    [...tagNodes, ...schemaNodes],
    layoutEdges,
    {
      rankdir: 'LR',
      nodesep: 36,
      ranksep: 120,
    },
  )
  const positions = new Map(laidOut.map((node) => [node.id, node.position]))

  const nodes: GraphNode[] = [
    ...tagNodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
    ...endpointNodes,
    ...schemaNodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  ]

  // One edge per endpoint -> schema pair. Method colouring is handled by the UI.
  const edges: EndpointGraphEdge[] = []
  const seenEdges = new Set<string>()
  for (const endpoint of endpoints) {
    if (!endpointIds.has(endpoint.id)) continue

    for (const schemaName of endpointSchemaNames(endpoint)) {
      if (!visibleSchemaSet.has(schemaName)) continue
      const id = `uses:${endpoint.id}->${schemaName}`
      if (seenEdges.has(id)) continue
      seenEdges.add(id)
      edges.push({
        id,
        source: endpointNodeId(endpoint.id),
        target: schemaNodeId(schemaName),
        type: 'uses',
        markerEnd: { type: 'arrowclosed', width: 12, height: 12 },
        data: { kind: 'uses', method: endpoint.method },
      })
    }
  }

  const truncated = endpointsTruncated || schemasTruncated
  const parts: string[] = []
  if (endpointsTruncated) {
    parts.push(
      `${maxEndpoints.toLocaleString()} of ${totalEndpoints.toLocaleString()} endpoints`,
    )
  }
  if (schemasTruncated) {
    parts.push(
      `${maxSchemas.toLocaleString()} of ${totalSchemas.toLocaleString()} schemas`,
    )
  }

  return {
    nodes,
    edges,
    truncated,
    totalEndpoints,
    totalSchemas,
    warning: truncated
      ? `Showing ${parts.join(' and ')}. Filter by tag to narrow the endpoint map.`
      : undefined,
  }
}

/* -------------------------------------------------------------------------- */
/* Layout and interaction helpers                                             */
/* -------------------------------------------------------------------------- */

/** Lay out nodes with Dagre. Edges are returned unchanged. */
export function layoutGraph<T extends GraphNode>(
  nodes: T[],
  edges: GraphEdge[],
  options: LayoutOptions = {},
): T[] {
  if (nodes.length === 0) return []

  const graph = new graphlib.Graph()
  graph.setGraph({
    rankdir: options.rankdir ?? 'LR',
    nodesep: options.nodesep ?? 48,
    ranksep: options.ranksep ?? 96,
    marginx: options.marginx ?? 24,
    marginy: options.marginy ?? 24,
  })
  graph.setDefaultEdgeLabel(() => ({}))

  const sizes = new Map<string, { width: number; height: number }>()
  for (const node of nodes) {
    const width = node.width ?? SCHEMA_NODE_WIDTH
    const height = node.height ?? SCHEMA_NODE_HEIGHT
    sizes.set(node.id, { width, height })
    graph.setNode(node.id, { width, height })
  }

  for (const edge of edges) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue
    graph.setEdge(edge.source, edge.target)
  }

  dagreLayout(graph)

  return nodes.map((node) => {
    const size = sizes.get(node.id) ?? {
      width: SCHEMA_NODE_WIDTH,
      height: SCHEMA_NODE_HEIGHT,
    }
    const position = graph.node(node.id)
    return {
      ...node,
      position: {
        x: (position.x ?? 0) - size.width / 2,
        y: (position.y ?? 0) - size.height / 2,
      },
    }
  })
}

/**
 * Node ids connected to `rootId` within `depth` hops. Parent/child containment
 * counts as a connection, which makes clicking a tag highlight its endpoints.
 */
export function getConnectedNodeIds(
  nodes: GraphNode[],
  edges: GraphEdge[],
  rootId: string,
  depth = 1,
): Set<string> {
  const connected = new Map<string, Set<string>>()
  const add = (a: string, b: string) => {
    if (!connected.has(a)) connected.set(a, new Set())
    if (!connected.has(b)) connected.set(b, new Set())
    connected.get(a)?.add(b)
    connected.get(b)?.add(a)
  }

  for (const edge of edges) add(edge.source, edge.target)

  for (const node of nodes) {
    if (node.parentId) add(node.id, node.parentId)
  }

  const seen = new Set([rootId])
  let frontier = [rootId]

  for (let level = 0; level < Math.max(0, depth); level += 1) {
    const next: string[] = []

    for (const id of frontier) {
      for (const neighbor of connected.get(id) ?? []) {
        if (seen.has(neighbor)) continue
        seen.add(neighbor)
        next.push(neighbor)
      }
    }

    frontier = next
    if (frontier.length === 0) break
  }

  return seen
}

/** Search visible nodes by name, path, method, tag, or property name. */
/**
 * Search diagram nodes by the data displayed on them (names, paths,
 * summaries, tags, and every schema property — including hidden ones).
 * Mirrors the sidebar search: normalized (NFKC/lowercase) substring match,
 * and no filtering below 3 trimmed characters.
 */
export function searchGraphNodes(
  nodes: GraphNode[],
  query: string,
): Set<string> {
  const needle = query.trim().normalize('NFKC').toLowerCase()
  if (needle.length < 3) return new Set()

  const matches = new Set<string>()

  for (const node of nodes) {
    const data = node.data
    const parts: string[] = [node.id]

    if (data.kind === 'schema') {
      parts.push(data.name, data.schemaKind, data.description ?? '')
      // Include hidden ("+N more") fields so diagram search finds them too.
      for (const property of [
        ...data.properties,
        ...(data.hiddenProperties ?? []),
      ]) {
        parts.push(property.name, property.type)
      }
    } else if (data.kind === 'endpoint') {
      parts.push(
        data.path,
        data.method,
        data.summary ?? '',
        data.endpointId,
        ...data.tags,
        ...data.schemaNames,
      )
    } else {
      parts.push(data.name, data.description ?? '')
    }

    if (parts.join(' ').normalize('NFKC').toLowerCase().includes(needle)) {
      matches.add(node.id)
    }
  }

  return matches
}

/** Endpoint ids that use a schema (used by the focus panel). */
export function endpointsUsingSchema(
  model: ApiModel,
  schemaName: string,
): ApiEndpoint[] {
  return model.endpoints.filter((endpoint) =>
    endpointSchemaNames(endpoint).includes(schemaName),
  )
}

/** Property names used by an edge, convenient for tests and accessibility. */
export function edgeLabel(edge: SchemaGraphEdge): string {
  const labels = edge.data?.labels ?? []
  return labels.length > 0 ? labels.join(', ') : 'reference'
}

/** Names of the schemas in a model, sorted for stable pickers. */
export function schemaNames(model: ApiModel): string[] {
  return Object.keys(model.schemas).sort((a, b) => a.localeCompare(b))
}
