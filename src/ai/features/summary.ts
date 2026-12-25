/**
 * Compact, token-friendly summaries built from the normalized ApiModel.
 *
 * These summaries are the ONLY spec content sent to an AI provider. The raw
 * spec text is never included. Limits keep large documents within context
 * windows; the UI shows an estimated token count before sending.
 */

import { schemaTypeLabel } from '../../core/schemaLabel.ts'
import type {
  ApiEndpoint,
  ApiModel,
  Schema,
  SchemaProperty,
  SchemaRef,
} from '../../core/model.ts'

export const MAX_SUMMARY_ENDPOINTS = 150
export const MAX_SUMMARY_SCHEMAS = 60
export const MAX_SUMMARY_FIELDS = 8
const MAX_TEXT = 160

export type CompactField = {
  name: string
  type: string
  required: boolean
  enum?: unknown[]
  format?: string
}

export type CompactSchema = {
  name: string
  kind: string
  type?: string
  required: string[]
  fields: CompactField[]
  references: string[]
  enum?: unknown[]
  items?: string
}

function truncate(
  value: string | undefined,
  max = MAX_TEXT,
): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed
}

function compactField(property: SchemaProperty): CompactField {
  return {
    name: property.name,
    type: schemaTypeLabel(property),
    required: property.required,
    ...(property.enum && property.enum.length > 0
      ? { enum: property.enum.slice(0, 10) }
      : {}),
    ...(property.format ? { format: property.format } : {}),
  }
}

function compactSchema(schema: Schema): CompactSchema {
  return {
    name: schema.name,
    kind: schema.kind,
    ...(schema.type ? { type: schema.type } : {}),
    required: schema.required,
    fields: (schema.properties ?? [])
      .slice(0, MAX_SUMMARY_FIELDS)
      .map(compactField),
    references: schema.references.slice(0, 12),
    ...(schema.enum && schema.enum.length > 0
      ? { enum: schema.enum.slice(0, 10) }
      : {}),
    ...(schema.items ? { items: schemaTypeLabel(schema.items) } : {}),
  }
}

function compactInlineRef(
  ref: SchemaRef | undefined,
): CompactSchema | undefined {
  if (!ref || ref.schemaName) return undefined

  return {
    name: '(inline)',
    kind: ref.kind,
    ...(ref.type ? { type: ref.type } : {}),
    required: (ref.properties ?? [])
      .filter((property) => property.required)
      .map((property) => property.name),
    fields: (ref.properties ?? [])
      .slice(0, MAX_SUMMARY_FIELDS)
      .map(compactField),
    references: [
      ...(ref.oneOf ?? []),
      ...(ref.allOf ?? []),
      ...(ref.anyOf ?? []),
    ],
    ...(ref.enum && ref.enum.length > 0 ? { enum: ref.enum.slice(0, 10) } : {}),
    ...(ref.items ? { items: schemaTypeLabel(ref.items) } : {}),
  }
}

function collectDependentSchemas(
  model: ApiModel,
  endpoint: ApiEndpoint,
): string[] {
  const names = new Set<string>()
  const add = (name: string | undefined) => {
    if (name && model.schemas[name]) names.add(name)
  }

  for (const parameter of endpoint.parameters) add(parameter.schemaName)
  add(endpoint.requestBody?.schemaName)
  for (const response of Object.values(endpoint.responses)) {
    add(response.schemaName)
  }

  const queue = [...names]
  while (queue.length > 0) {
    const name = queue.pop()!
    for (const dependency of model.schemas[name]?.references ?? []) {
      if (model.schemas[dependency] && !names.has(dependency)) {
        names.add(dependency)
        queue.push(dependency)
      }
    }
  }

  return [...names].sort((a, b) => a.localeCompare(b))
}

export type ApiSummary = {
  title: string
  version: string
  description?: string
  servers: string[]
  auth: Array<{ name: string; type: string; scheme?: string; in?: string }>
  endpointCount: number
  schemaCount: number
  truncated: boolean
  endpoints: Array<{
    method: string
    path: string
    summary?: string
    tags?: string[]
    requestSchema?: string
    responseSchemas?: Record<string, string>
  }>
  schemas: CompactSchema[]
}

const OVERVIEW_CATALOG_INLINE_LIMIT = 40

function catalogEndpointLine(endpoint: ApiEndpoint, tag: string): string {
  const operation = endpoint.operationId ? ` (${endpoint.operationId})` : ''
  const summary = endpoint.summary ? ` : ${endpoint.summary}` : ''
  return `- [${tag}] ${endpoint.method.toUpperCase()} ${endpoint.path}${summary}${operation}`
}

/** Build a compact catalog that retains every endpoint for overview prompts. */
export function buildOverviewCatalog(model: ApiModel): string {
  const header = [
    `API: ${model.info.title}`,
    ...(model.info.description
      ? [`Description: ${model.info.description.trim()}`]
      : []),
  ]

  if (model.endpoints.length <= OVERVIEW_CATALOG_INLINE_LIMIT) {
    return [
      ...header,
      'Available Endpoints:',
      ...model.endpoints.map((endpoint) =>
        catalogEndpointLine(endpoint, endpoint.tags.join(', ') || 'untagged'),
      ),
    ].join('\n')
  }

  const groups = new Map<string, ApiEndpoint[]>()
  for (const endpoint of model.endpoints) {
    const tag = endpoint.tags.join(', ') || 'untagged'
    const group = groups.get(tag) ?? []
    group.push(endpoint)
    groups.set(tag, group)
  }

  return [
    ...header,
    'Available Endpoints grouped by tag:',
    ...[...groups.entries()].flatMap(([tag, endpoints]) => [
      `[${tag}]`,
      ...endpoints.map((endpoint) => catalogEndpointLine(endpoint, tag)),
    ]),
  ].join('\n')
}

/** Compact whole-API summary for "Explain this API" and "Suggest user flows". */
export function summarizeApi(model: ApiModel): ApiSummary {
  const endpoints = model.endpoints.slice(0, MAX_SUMMARY_ENDPOINTS)

  const referenced = new Set<string>()
  for (const endpoint of endpoints) {
    if (endpoint.requestBody?.schemaName) {
      referenced.add(endpoint.requestBody.schemaName)
    }
    for (const response of Object.values(endpoint.responses)) {
      if (response.schemaName) referenced.add(response.schemaName)
    }
  }

  const schemaNames = [...referenced]
  for (const name of Object.keys(model.schemas)) {
    if (schemaNames.length >= MAX_SUMMARY_SCHEMAS) break
    if (!referenced.has(name)) schemaNames.push(name)
  }
  const limitedSchemas = schemaNames.slice(0, MAX_SUMMARY_SCHEMAS)

  return {
    title: model.info.title,
    version: model.info.version,
    description: truncate(model.info.description, 300),
    servers: model.servers.map((server) => server.url).slice(0, 5),
    auth: Object.values(model.securitySchemes).map((scheme) => ({
      name: scheme.name,
      type: scheme.type,
      ...(scheme.scheme ? { scheme: scheme.scheme } : {}),
      ...(scheme.in ? { in: scheme.in } : {}),
    })),
    endpointCount: model.endpoints.length,
    schemaCount: Object.keys(model.schemas).length,
    truncated:
      model.endpoints.length > MAX_SUMMARY_ENDPOINTS ||
      Object.keys(model.schemas).length > MAX_SUMMARY_SCHEMAS,
    endpoints: endpoints.map((endpoint) => {
      const responseSchemas: Record<string, string> = {}
      for (const [status, response] of Object.entries(endpoint.responses)) {
        if (
          response.schemaName &&
          (/^2/.test(status) || status === 'default')
        ) {
          responseSchemas[status] = response.schemaName
        }
      }

      return {
        method: endpoint.method.toUpperCase(),
        path: endpoint.path,
        summary: truncate(endpoint.summary, 120),
        ...(endpoint.tags.length > 0 ? { tags: endpoint.tags } : {}),
        ...(endpoint.requestBody?.schemaName
          ? { requestSchema: endpoint.requestBody.schemaName }
          : {}),
        ...(Object.keys(responseSchemas).length > 0 ? { responseSchemas } : {}),
      }
    }),
    schemas: limitedSchemas
      .map((name) => model.schemas[name])
      .filter((schema): schema is Schema => Boolean(schema))
      .map(compactSchema),
  }
}

export type EndpointSummary = {
  api: { title: string; version: string }
  endpoint: {
    method: string
    path: string
    summary?: string
    description?: string
    operationId?: string
    deprecated: boolean
    parameters: Array<{
      name: string
      in: string
      required: boolean
      type?: string
      schemaName?: string
      schema?: CompactSchema
    }>
    requestBody?: {
      required: boolean
      schemaName?: string
      schema?: CompactSchema
    }
    responses: Record<
      string,
      { description?: string; schemaName?: string; schema?: CompactSchema }
    >
    security: Array<Record<string, string[]>>
  }
  schemas: Record<string, CompactSchema>
}

/**
 * Compact summary for a single endpoint and ONLY its dependent schemas.
 * Used by "Explain this endpoint".
 */
export function summarizeEndpoint(
  model: ApiModel,
  endpoint: ApiEndpoint,
): EndpointSummary {
  const schemaNames = collectDependentSchemas(model, endpoint).slice(
    0,
    MAX_SUMMARY_SCHEMAS,
  )

  const schemas: Record<string, CompactSchema> = {}
  for (const name of schemaNames) {
    const schema = model.schemas[name]
    if (schema) schemas[name] = compactSchema(schema)
  }

  const responses: EndpointSummary['endpoint']['responses'] = {}
  for (const [status, response] of Object.entries(endpoint.responses)) {
    responses[status] = {
      description: truncate(response.description, 120),
      ...(response.schemaName ? { schemaName: response.schemaName } : {}),
      ...(response.schema && !response.schemaName
        ? { schema: compactInlineRef(response.schema) }
        : {}),
    }
  }

  return {
    api: { title: model.info.title, version: model.info.version },
    endpoint: {
      method: endpoint.method.toUpperCase(),
      path: endpoint.path,
      summary: truncate(endpoint.summary, 160),
      description: truncate(endpoint.description, 400),
      ...(endpoint.operationId ? { operationId: endpoint.operationId } : {}),
      deprecated: endpoint.deprecated,
      parameters: endpoint.parameters.map((parameter) => ({
        name: parameter.name,
        in: parameter.in,
        required: parameter.required,
        ...(parameter.type ? { type: parameter.type } : {}),
        ...(parameter.schemaName ? { schemaName: parameter.schemaName } : {}),
        ...(parameter.schema && !parameter.schemaName
          ? { schema: compactInlineRef(parameter.schema) }
          : {}),
      })),
      ...(endpoint.requestBody
        ? {
            requestBody: {
              required: endpoint.requestBody.required,
              ...(endpoint.requestBody.schemaName
                ? { schemaName: endpoint.requestBody.schemaName }
                : {}),
              ...(endpoint.requestBody.schema &&
              !endpoint.requestBody.schemaName
                ? { schema: compactInlineRef(endpoint.requestBody.schema) }
                : {}),
            },
          }
        : {}),
      responses,
      security: endpoint.security,
    },
    schemas,
  }
}
