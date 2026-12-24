import type {
  ApiEndpoint,
  ApiInfo,
  ApiModel,
  ApiParameter,
  ApiRequestBody,
  ApiResponse,
  ApiSecurityRequirement,
  ApiSecurityScheme,
  ApiServer,
  ApiServerVariable,
  ApiTag,
  HttpMethod,
  ParameterLocation,
  Schema,
  SchemaEnumValue,
  SchemaKind,
  SchemaProperty,
  SchemaRef,
} from './model.ts'
import type { OpenApiDocument } from './parse.ts'

export type BuildModelProgressPhase = 'endpoints' | 'schemas' | 'done'

/** Progress emitted while the normalized spec becomes an {@link ApiModel}. */
export type BuildModelProgress = {
  phase: BuildModelProgressPhase
  /** Between 0 and 1. */
  progress: number
  message: string
}

type UnknownObject = Record<string, unknown>

/** Canonical method order so the generated endpoints are deterministic. */
const HTTP_METHODS: readonly HttpMethod[] = [
  'get',
  'query',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'trace',
]

const PARAMETER_LOCATIONS: readonly ParameterLocation[] = [
  'path',
  'query',
  'header',
  'cookie',
]

/** Matches an internal reference to a named schema. */
const SCHEMA_REF = /^#\/(?:components\/schemas|definitions)\/([^/]+)$/

/* -------------------------------------------------------------------------- */
/* Value helpers                                                               */
/* -------------------------------------------------------------------------- */

function isObject(value: unknown): value is UnknownObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asObject(value: unknown): UnknownObject {
  return isObject(value) ? value : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asStringArray(value: unknown): string[] {
  return asArray(value).filter(
    (item): item is string => typeof item === 'string',
  )
}

/** Trimmed, non-empty string. */
function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/** String representation of a scalar (used for versions and server defaults). */
function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  return undefined
}

function unescapePointerSegment(segment: string): string {
  let decoded = segment
  try {
    decoded = decodeURIComponent(segment)
  } catch {
    // Keep the raw segment when it is not valid percent-encoding.
  }
  return decoded.replace(/~1/g, '/').replace(/~0/g, '~')
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function nonNegativeInteger(value: unknown): number | undefined {
  const number = finiteNumber(value)
  return number !== undefined && Number.isInteger(number) && number >= 0
    ? number
    : undefined
}

/* -------------------------------------------------------------------------- */
/* Reference helpers                                                           */
/* -------------------------------------------------------------------------- */

/** Return the named-schema target of a `$ref`, if it points at one. */
function refName(ref: unknown): string | undefined {
  if (typeof ref !== 'string') return undefined
  const match = SCHEMA_REF.exec(ref)
  return match ? unescapePointerSegment(match[1]) : undefined
}

function refNames(value: unknown): string[] | undefined {
  const names = asArray(value)
    .map((item) => (isObject(item) ? refName(item.$ref) : undefined))
    .filter((name): name is string => Boolean(name))
  return names.length > 0 ? names : undefined
}

/** Walk a node and collect every named schema it references. */
function collectRefNames(root: UnknownObject): string[] {
  const names = new Set<string>()
  const seen = new WeakSet<object>()

  function walk(node: unknown): void {
    if (Array.isArray(node)) {
      for (const item of node) walk(item)
      return
    }
    if (!isObject(node)) return
    if (seen.has(node)) return
    seen.add(node)

    const name = refName(node.$ref)
    if (name) names.add(name)
    for (const value of Object.values(node)) walk(value)
  }

  walk(root)
  return [...names]
}

/** Resolve an internal JSON Pointer against the document. */
function resolvePointer(root: unknown, ref: string): unknown {
  if (!ref.startsWith('#')) return undefined
  const pointer = ref.slice(1)
  if (pointer === '') return root

  let current: unknown = root
  for (const rawSegment of pointer.split('/').slice(1)) {
    const segment = unescapePointerSegment(rawSegment)
    if (Array.isArray(current)) {
      const index = Number(segment)
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return undefined
      }
      current = current[index]
    } else if (isObject(current)) {
      current = current[segment]
    } else {
      return undefined
    }
  }
  return current
}

/** Follow `$ref` chains for parameters, request bodies and responses. */
function resolveMaybeRef(
  value: UnknownObject,
  doc: UnknownObject,
): UnknownObject {
  let current = value
  const seen = new Set<string>()

  while (typeof current.$ref === 'string') {
    const ref = current.$ref
    if (seen.has(ref)) break
    seen.add(ref)
    const target = resolvePointer(doc, ref)
    if (!isObject(target)) break
    current = target
  }

  return current
}

/* -------------------------------------------------------------------------- */
/* Schema conversion                                                           */
/* -------------------------------------------------------------------------- */

function schemaType(def: UnknownObject): string | undefined {
  const type = def.type
  if (typeof type === 'string') return type
  if (Array.isArray(type)) {
    const first = type.find(
      (item): item is string => typeof item === 'string' && item !== 'null',
    )
    return first
  }
  return undefined
}

function isNullable(def: UnknownObject): boolean {
  if (def.nullable === true || def['x-nullable'] === true) return true
  return Array.isArray(def.type) && def.type.includes('null')
}

function enumValues(def: UnknownObject): SchemaEnumValue[] | undefined {
  const values = asArray(def.enum).filter(
    (value): value is SchemaEnumValue =>
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean',
  )
  return values.length > 0 ? values : undefined
}

function kindOf(def: UnknownObject): SchemaKind {
  if (enumValues(def)) return 'enum'
  if (asArray(def.oneOf).length > 0) return 'oneOf'
  if (asArray(def.allOf).length > 0) return 'allOf'
  if (asArray(def.anyOf).length > 0) return 'anyOf'

  const type = schemaType(def)
  if (type === 'array' || def.items !== undefined) return 'array'
  if (
    type === 'object' ||
    isObject(def.properties) ||
    def.additionalProperties !== undefined
  ) {
    return 'object'
  }
  return 'primitive'
}

function buildSchemaRef(def: UnknownObject): SchemaRef {
  const properties = buildProperties(def)
  const items = buildItems(def)

  return {
    kind: kindOf(def),
    type: schemaType(def),
    format: text(def.format),
    description: text(def.description),
    nullable: isNullable(def),
    enum: enumValues(def),
    schemaName: refName(def.$ref),
    properties: properties.length > 0 ? properties : undefined,
    items,
    oneOf: refNames(def.oneOf),
    allOf: refNames(def.allOf),
    anyOf: refNames(def.anyOf),
    example: def.example,
    examples: Array.isArray(def.examples) ? def.examples : undefined,
    default: def.default,
    minimum: finiteNumber(def.minimum),
    maximum: finiteNumber(def.maximum),
    minLength: nonNegativeInteger(def.minLength),
    maxLength: nonNegativeInteger(def.maxLength),
    minItems: nonNegativeInteger(def.minItems),
    maxItems: nonNegativeInteger(def.maxItems),
  }
}

function buildProperties(def: UnknownObject): SchemaProperty[] {
  const rawProperties = asObject(def.properties)
  const required = new Set(asStringArray(def.required))

  return Object.entries(rawProperties).map(([name, rawValue]) => ({
    name,
    required: required.has(name),
    ...buildSchemaRef(asObject(rawValue)),
  }))
}

function buildItems(def: UnknownObject): SchemaRef | undefined {
  const items = def.items
  if (Array.isArray(items)) {
    // OpenAPI 3.1 tuple validation. Represent the first item schema.
    const first = items.find(isObject)
    return first ? buildSchemaRef(first) : undefined
  }
  if (isObject(items)) return buildSchemaRef(items)
  return undefined
}

/**
 * Replace the placeholder kind of `$ref` nodes with the referenced schema's
 * kind. Links stay as names; only the display kind/type is copied.
 */
function fillRefKinds(ref: SchemaRef, schemas: Record<string, Schema>): void {
  if (ref.schemaName) {
    const target = schemas[ref.schemaName]
    if (target) {
      ref.kind = target.kind
      if (ref.type === undefined) ref.type = target.type
      if (ref.format === undefined) ref.format = target.format
      if (ref.nullable === undefined) ref.nullable = target.nullable
    }
  }

  for (const property of ref.properties ?? []) fillRefKinds(property, schemas)
  if (ref.items) fillRefKinds(ref.items, schemas)
}

function buildSchemas(doc: UnknownObject): Record<string, Schema> {
  const components = asObject(doc.components)
  const rawSchemas = asObject(components.schemas)

  const schemas: Record<string, Schema> = {}
  for (const [name, rawValue] of Object.entries(rawSchemas)) {
    if (!isObject(rawValue)) continue
    schemas[name] = {
      ...buildSchemaRef(rawValue),
      name,
      required: asStringArray(rawValue.required),
      references: collectRefNames(rawValue),
    }
  }

  for (const schema of Object.values(schemas)) {
    fillRefKinds(schema, schemas)
  }

  return schemas
}

/* -------------------------------------------------------------------------- */
/* Endpoint conversion                                                         */
/* -------------------------------------------------------------------------- */

function uniqueId(base: string, used: Map<string, number>): string {
  const count = used.get(base) ?? 0
  used.set(base, count + 1)
  return count === 0 ? base : `${base}#${count + 1}`
}

function firstContentSchema(content: UnknownObject): UnknownObject | undefined {
  const entries = Object.entries(content)
  if (entries.length === 0) return undefined

  const preferred =
    entries.find(([mediaType]) => mediaType === 'application/json') ??
    entries.find(([mediaType]) => mediaType.includes('json'))
  const ordered = preferred
    ? [preferred, ...entries.filter((entry) => entry !== preferred)]
    : entries

  for (const [, media] of ordered) {
    if (isObject(media) && isObject(media.schema)) return media.schema
  }
  return undefined
}

/** Find the first named schema referenced by a schema node (including arrays). */
function extractNamedSchema(
  schema: UnknownObject | undefined,
): string | undefined {
  if (!schema) return undefined

  const direct = refName(schema.$ref)
  if (direct) return direct

  if (isObject(schema.items)) {
    const fromItems = extractNamedSchema(schema.items)
    if (fromItems) return fromItems
  }

  for (const key of ['oneOf', 'allOf', 'anyOf'] as const) {
    for (const candidate of asArray(schema[key])) {
      if (!isObject(candidate)) continue
      const name = extractNamedSchema(candidate)
      if (name) return name
    }
  }

  return undefined
}

function buildParameters(
  doc: UnknownObject,
  pathItem: UnknownObject,
  operation: UnknownObject,
): ApiParameter[] {
  // Path-level parameters are inherited; operation-level parameters override
  // them when the (location, name) pair matches.
  const merged = new Map<string, UnknownObject>()

  for (const source of [pathItem.parameters, operation.parameters]) {
    for (const rawValue of asArray(source)) {
      if (!isObject(rawValue)) continue
      const parameter = resolveMaybeRef(rawValue, doc)
      const name = text(parameter.name)
      const location = text(parameter.in)
      if (!name || !location) continue
      if (!PARAMETER_LOCATIONS.includes(location as ParameterLocation)) continue
      merged.set(`${location}:${name}`, parameter)
    }
  }

  return [...merged.values()].map((parameter) => {
    const location = text(parameter.in) as ParameterLocation
    const schema = isObject(parameter.schema)
      ? parameter.schema
      : firstContentSchema(asObject(parameter.content))

    return {
      name: text(parameter.name) ?? '',
      in: location,
      required: location === 'path' || parameter.required === true,
      description: text(parameter.description),
      deprecated: parameter.deprecated === true,
      schemaName: extractNamedSchema(schema),
      type: schema ? schemaType(schema) : undefined,
      schema: schema ? buildSchemaRef(schema) : undefined,
    }
  })
}

function buildRequestBody(
  doc: UnknownObject,
  operation: UnknownObject,
): ApiRequestBody | undefined {
  if (!isObject(operation.requestBody)) return undefined

  const body = resolveMaybeRef(operation.requestBody, doc)
  const content = asObject(body.content)
  const schema = firstContentSchema(content)

  return {
    required: body.required === true,
    description: text(body.description),
    contentTypes: Object.keys(content),
    schemaName: extractNamedSchema(schema),
    schema: schema ? buildSchemaRef(schema) : undefined,
  }
}

function buildResponses(
  doc: UnknownObject,
  operation: UnknownObject,
): Record<string, ApiResponse> {
  const rawResponses = asObject(operation.responses)
  const responses: Record<string, ApiResponse> = {}

  for (const [status, rawValue] of Object.entries(rawResponses)) {
    if (!isObject(rawValue)) continue
    const response = resolveMaybeRef(rawValue, doc)
    const content = asObject(response.content)
    const schema = firstContentSchema(content)

    responses[status] = {
      status,
      description: text(response.description) ?? '',
      contentTypes: Object.keys(content),
      schemaName: extractNamedSchema(schema),
      schema: schema ? buildSchemaRef(schema) : undefined,
    }
  }

  return responses
}

function buildSecurity(
  doc: UnknownObject,
  operation: UnknownObject,
): ApiSecurityRequirement[] {
  const source =
    operation.security !== undefined ? operation.security : doc.security
  if (!Array.isArray(source)) return []

  const requirements: ApiSecurityRequirement[] = []
  for (const rawRequirement of source) {
    if (!isObject(rawRequirement)) continue
    const requirement: ApiSecurityRequirement = {}
    for (const [name, scopes] of Object.entries(rawRequirement)) {
      requirement[name] = asStringArray(scopes)
    }
    requirements.push(requirement)
  }
  return requirements
}

function buildEndpoints(doc: UnknownObject): ApiEndpoint[] {
  const endpoints: ApiEndpoint[] = []
  const usedIds = new Map<string, number>()
  const paths = asObject(doc.paths)

  for (const [path, rawPathItem] of Object.entries(paths)) {
    if (!isObject(rawPathItem)) continue
    const pathItem = resolveMaybeRef(rawPathItem, doc)

    for (const method of HTTP_METHODS) {
      const rawOperation = pathItem[method]
      if (!isObject(rawOperation)) continue

      const operation = rawOperation
      const operationId = text(operation.operationId)
      const id = uniqueId(
        operationId ?? `${method.toUpperCase()} ${path}`,
        usedIds,
      )

      endpoints.push({
        id,
        operationId,
        method,
        path,
        summary: text(operation.summary),
        description: text(operation.description),
        tags: asStringArray(operation.tags),
        parameters: buildParameters(doc, pathItem, operation),
        requestBody: buildRequestBody(doc, operation),
        responses: buildResponses(doc, operation),
        security: buildSecurity(doc, operation),
        deprecated: operation.deprecated === true,
      })
    }
  }

  return endpoints
}

/* -------------------------------------------------------------------------- */
/* Document-level sections                                                     */
/* -------------------------------------------------------------------------- */

function buildInfo(doc: UnknownObject): ApiInfo {
  const info = asObject(doc.info)
  return {
    title: text(info.title) ?? '',
    version: scalarText(info.version) ?? '',
    description: text(info.description),
    termsOfService: text(info.termsOfService),
  }
}

function buildServerVariables(
  rawVariables: UnknownObject,
): Record<string, ApiServerVariable> {
  const variables: Record<string, ApiServerVariable> = {}
  for (const [name, rawValue] of Object.entries(rawVariables)) {
    if (!isObject(rawValue)) continue
    variables[name] = {
      default: scalarText(rawValue.default) ?? '',
      enum: asStringArray(rawValue.enum),
      description: text(rawValue.description),
    }
  }
  return variables
}

function buildServers(doc: UnknownObject): ApiServer[] {
  return asArray(doc.servers)
    .filter(isObject)
    .map((server) => ({
      url: text(server.url) ?? '',
      description: text(server.description),
      variables: buildServerVariables(asObject(server.variables)),
    }))
    .filter((server) => server.url.length > 0)
}

function buildTags(doc: UnknownObject, endpoints: ApiEndpoint[]): ApiTag[] {
  const tags = new Map<string, ApiTag>()

  for (const rawValue of asArray(doc.tags)) {
    if (!isObject(rawValue)) continue
    const name = text(rawValue.name)
    if (!name || tags.has(name)) continue
    tags.set(name, { name, description: text(rawValue.description) })
  }

  // Include tags used by operations that were never declared at the root.
  for (const endpoint of endpoints) {
    for (const tag of endpoint.tags) {
      if (!tags.has(tag)) tags.set(tag, { name: tag })
    }
  }

  return [...tags.values()]
}

function buildSecuritySchemes(
  doc: UnknownObject,
): Record<string, ApiSecurityScheme> {
  const components = asObject(doc.components)
  const rawSchemes = asObject(components.securitySchemes)

  const schemes: Record<string, ApiSecurityScheme> = {}
  for (const [name, rawValue] of Object.entries(rawSchemes)) {
    if (!isObject(rawValue)) continue
    const scheme = resolveMaybeRef(rawValue, doc)
    schemes[name] = {
      name,
      type: text(scheme.type) ?? 'unknown',
      description: text(scheme.description),
      in: text(scheme.in),
      scheme: text(scheme.scheme),
      bearerFormat: text(scheme.bearerFormat),
      openIdConnectUrl: text(scheme.openIdConnectUrl),
      flows: isObject(scheme.flows) ? scheme.flows : undefined,
    }
  }
  return schemes
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Convert a parsed (and already normalized to OpenAPI 3.x) document into the
 * internal {@link ApiModel}. Schema references are preserved as names.
 */
export function buildModel(
  spec: OpenApiDocument,
  onProgress?: (progress: BuildModelProgress) => void,
): ApiModel {
  const doc = spec as UnknownObject

  onProgress?.({
    phase: 'endpoints',
    progress: 0.05,
    message: 'Reading paths and operations…',
  })
  const endpoints = buildEndpoints(doc)
  onProgress?.({
    phase: 'endpoints',
    progress: 0.5,
    message: `${endpoints.length.toLocaleString()} endpoint${
      endpoints.length === 1 ? '' : 's'
    } found.`,
  })

  onProgress?.({
    phase: 'schemas',
    progress: 0.55,
    message: 'Building schema references…',
  })
  const schemas = buildSchemas(doc)
  onProgress?.({
    phase: 'schemas',
    progress: 0.85,
    message: 'Schemas ready.',
  })

  const model: ApiModel = {
    info: buildInfo(doc),
    servers: buildServers(doc),
    tags: buildTags(doc, endpoints),
    endpoints,
    schemas,
    securitySchemes: buildSecuritySchemes(doc),
  }

  onProgress?.({ phase: 'done', progress: 1, message: 'API model ready.' })

  return model
}

/** All endpoints carrying the given tag. */
export function getEndpointsByTag(model: ApiModel, tag: string): ApiEndpoint[] {
  return model.endpoints.filter((endpoint) => endpoint.tags.includes(tag))
}

/** Direct schema dependencies (named references) of a named schema. */
export function getSchemaDependencies(
  model: ApiModel,
  schemaName: string,
): string[] {
  return [...(model.schemas[schemaName]?.references ?? [])]
}

/** Names of every named schema an endpoint refers to. */
export function getEndpointSchemaNames(
  model: ApiModel,
  endpointId: string,
): string[] {
  const endpoint = model.endpoints.find((item) => item.id === endpointId)
  if (!endpoint) return []

  const names = new Set<string>()
  for (const parameter of endpoint.parameters) {
    if (parameter.schemaName) names.add(parameter.schemaName)
  }
  if (endpoint.requestBody?.schemaName)
    names.add(endpoint.requestBody.schemaName)
  for (const response of Object.values(endpoint.responses)) {
    if (response.schemaName) names.add(response.schemaName)
  }

  return [...names]
}

/** Named schemas an endpoint refers to, resolved from the model. */
export function getEndpointSchemas(
  model: ApiModel,
  endpointId: string,
): Schema[] {
  return getEndpointSchemaNames(model, endpointId)
    .map((name) => model.schemas[name])
    .filter((schema): schema is Schema => Boolean(schema))
}

/** Look up a named schema. */
export function getSchema(
  model: ApiModel,
  schemaName: string,
): Schema | undefined {
  return model.schemas[schemaName]
}

/**
 * Curried helpers so callers can write `helpers.getSchemaDependencies('Pet')`
 * without passing the model every time.
 */
export function createModelHelpers(model: ApiModel) {
  return {
    getEndpointsByTag: (tag: string) => getEndpointsByTag(model, tag),
    getSchemaDependencies: (schemaName: string) =>
      getSchemaDependencies(model, schemaName),
    getEndpointSchemas: (endpointId: string) =>
      getEndpointSchemas(model, endpointId),
    getEndpointSchemaNames: (endpointId: string) =>
      getEndpointSchemaNames(model, endpointId),
    getSchema: (schemaName: string) => getSchema(model, schemaName),
  }
}
