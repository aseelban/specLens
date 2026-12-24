/**
 * Normalized, UI-friendly model of an OpenAPI document.
 *
 * The model deliberately keeps schema-to-schema links as *names* instead of
 * inlining the referenced objects. That way callers can build a dependency
 * graph (and render it) without worrying about circular references.
 */

export type HttpMethod =
  | 'get'
  | 'query'
  | 'post'
  | 'put'
  | 'patch'
  | 'delete'
  | 'options'
  | 'head'
  | 'trace'

export type ParameterLocation = 'path' | 'query' | 'header' | 'cookie'

export type SchemaKind =
  'object' | 'array' | 'enum' | 'primitive' | 'oneOf' | 'allOf' | 'anyOf'

export type SchemaEnumValue = string | number | boolean | null

export interface ApiInfo {
  title: string
  version: string
  description?: string
  termsOfService?: string
}

export interface ApiServerVariable {
  default: string
  enum?: string[]
  description?: string
}

export interface ApiServer {
  url: string
  description?: string
  variables: Record<string, ApiServerVariable>
}

export interface ApiTag {
  name: string
  description?: string
}

/**
 * A schema node. This is used for inline schemas, array items, and named
 * schemas (`Schema` extends it).
 */
export interface SchemaRef {
  kind: SchemaKind
  type?: string
  format?: string
  description?: string
  nullable?: boolean
  enum?: SchemaEnumValue[]
  /** Name of another named schema when this node is a `$ref`. */
  schemaName?: string
  /** Inline object properties. */
  properties?: SchemaProperty[]
  /** Array item node. */
  items?: SchemaRef
  /** Named schemas referenced from `oneOf`. */
  oneOf?: string[]
  /** Named schemas referenced from `allOf`. */
  allOf?: string[]
  /** Named schemas referenced from `anyOf`. */
  anyOf?: string[]
  /** OpenAPI `example` value, preferred by mock generation. */
  example?: unknown
  /** JSON Schema `examples` array. */
  examples?: unknown[]
  /** OpenAPI/JSON Schema default value. */
  default?: unknown
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
}

export interface SchemaProperty extends SchemaRef {
  name: string
  required: boolean
}

export interface Schema extends SchemaRef {
  name: string
  /** Names of properties that are required by this schema. */
  required: string[]
  /**
   * Direct dependencies: the names of every named schema referenced anywhere
   * inside this schema's definition. Self-references are kept so cycles remain
   * visible in the graph.
   */
  references: string[]
}

export interface ApiParameter {
  name: string
  in: ParameterLocation
  required: boolean
  description?: string
  deprecated?: boolean
  /** Named schema when the parameter's schema is a `$ref`. */
  schemaName?: string
  /** Primitive/inline type when it is not a named schema. */
  type?: string
  /** Full inline schema, used for placeholders and mock values. */
  schema?: SchemaRef
}

export interface ApiRequestBody {
  required: boolean
  description?: string
  contentTypes: string[]
  /** Named schema used by the first media type with a schema. */
  schemaName?: string
  /** Inline schema used by the first media type with a schema. */
  schema?: SchemaRef
}

export interface ApiResponse {
  status: string
  description: string
  contentTypes: string[]
  /** Named schema used by the first media type with a schema. */
  schemaName?: string
  /** Inline schema used by the first media type with a schema. */
  schema?: SchemaRef
}

export type ApiSecurityRequirement = Record<string, string[]>

export interface ApiEndpoint {
  id: string
  operationId?: string
  method: HttpMethod
  path: string
  summary?: string
  description?: string
  tags: string[]
  parameters: ApiParameter[]
  requestBody?: ApiRequestBody
  responses: Record<string, ApiResponse>
  security: ApiSecurityRequirement[]
  deprecated: boolean
}

export interface ApiSecurityScheme {
  name: string
  type: string
  description?: string
  in?: string
  scheme?: string
  bearerFormat?: string
  openIdConnectUrl?: string
  flows?: Record<string, unknown>
}

export interface ApiModel {
  info: ApiInfo
  servers: ApiServer[]
  tags: ApiTag[]
  endpoints: ApiEndpoint[]
  /** Named schemas keyed by their component name. */
  schemas: Record<string, Schema>
  /** Security schemes keyed by their component name. */
  securitySchemes: Record<string, ApiSecurityScheme>
}
