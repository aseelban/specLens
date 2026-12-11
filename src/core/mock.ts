/**
 * Deterministic mock-data generation from the normalized API model.
 *
 * Everything here is seeded: the same model, schema, and seed always produce
 * the same value. No `Math.random`, `Date.now`, or locale-dependent output is
 * used, which keeps unit tests and generated snippets stable.
 */

import type {
  ApiEndpoint,
  ApiModel,
  ApiResponse,
  Schema,
  SchemaRef,
} from './model.ts'

/** Stable default seed used by snippets and the Mock data button. */
export const DEFAULT_MOCK_SEED = 0x5eed

export type MockOptions = {
  seed?: number
  /** Maximum recursion depth. Defaults to 8. */
  maxDepth?: number
  /** Include optional object properties. Defaults to true. */
  includeOptional?: boolean
}

export type MockResponse = {
  status: string
  schemaName?: string
  value: unknown
}

type MockContext = {
  model: ApiModel
  random: () => number
  maxDepth: number
  includeOptional: boolean
}

const FIRST_NAMES = [
  'Ada',
  'Grace',
  'Alan',
  'Linus',
  'Margaret',
  'Dennis',
  'Barbara',
  'Ken',
  'Radia',
  'Tim',
]

const LAST_NAMES = [
  'Lovelace',
  'Hopper',
  'Turing',
  'Torvalds',
  'Hamilton',
  'Ritchie',
  'Liskov',
  'Thompson',
  'Perlman',
  'Berners-Lee',
]

const WORDS = [
  'alpha',
  'bravo',
  'cobalt',
  'delta',
  'ember',
  'falcon',
  'glacier',
  'harbor',
  'indigo',
  'juniper',
  'kestrel',
  'lumen',
  'maple',
  'nimbus',
  'onyx',
  'pixel',
  'quartz',
  'raven',
  'sable',
  'tundra',
]

const CITIES = ['Amman', 'Berlin', 'Lisbon', 'Nairobi', 'Osaka', 'Toronto']

const COUNTRIES = ['Jordan', 'Germany', 'Portugal', 'Kenya', 'Japan', 'Canada']

const BASE_TIME = Date.UTC(2024, 0, 1, 0, 0, 0)

/* -------------------------------------------------------------------------- */
/* Seeded random                                                              */
/* -------------------------------------------------------------------------- */

/** Mulberry32 — small, fast, and stable across browsers and Node. */
export function createSeededRandom(
  seed: number = DEFAULT_MOCK_SEED,
): () => number {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function integer(ctx: MockContext, min: number, max: number): number {
  const low = Math.ceil(Math.min(min, max))
  const high = Math.floor(Math.max(min, max))
  return low + Math.floor(ctx.random() * (high - low + 1))
}

function pick<T>(ctx: MockContext, values: readonly T[]): T {
  return values[Math.floor(ctx.random() * values.length)]!
}

function hex(ctx: MockContext, length: number): string {
  const digits = '0123456789abcdef'
  let result = ''
  for (let index = 0; index < length; index += 1) {
    result += digits[Math.floor(ctx.random() * digits.length)]
  }
  return result
}

/* -------------------------------------------------------------------------- */
/* Value generators                                                           */
/* -------------------------------------------------------------------------- */

function isoDate(ctx: MockContext, dateOnly = false): string {
  const timestamp =
    BASE_TIME + Math.floor(ctx.random() * 365 * 24 * 60 * 60 * 1000)
  const iso = new Date(timestamp).toISOString()
  return dateOnly ? iso.slice(0, 10) : iso
}

function uuid(ctx: MockContext): string {
  const variant = '89ab'[Math.floor(ctx.random() * 4)]!
  return `${hex(ctx, 8)}-${hex(ctx, 4)}-4${hex(ctx, 3)}-${variant}${hex(
    ctx,
    3,
  )}-${hex(ctx, 12)}`
}

function email(ctx: MockContext): string {
  const first = pick(ctx, FIRST_NAMES).toLowerCase()
  const last = pick(ctx, LAST_NAMES)
    .toLowerCase()
    .replace(/[^a-z]/g, '')
  return `${first}.${last}${integer(ctx, 1, 99)}@example.com`
}

function clampLength(value: string, schema: SchemaRef): string {
  let result = value

  if (schema.minLength !== undefined) {
    while (result.length < schema.minLength) result += 'x'
  }
  if (schema.maxLength !== undefined) {
    result = result.slice(0, schema.maxLength)
  }

  return result
}

function stringValue(
  ctx: MockContext,
  schema: SchemaRef,
  propertyName?: string,
): string {
  const format = schema.format?.toLowerCase()
  const name = (propertyName ?? '').toLowerCase()

  let value: string

  if (format === 'email' || (!format && name.includes('email'))) {
    value = email(ctx)
  } else if (format === 'date-time') {
    value = isoDate(ctx)
  } else if (format === 'date') {
    value = isoDate(ctx, true)
  } else if (format === 'time') {
    value = isoDate(ctx).slice(11, 19) + 'Z'
  } else if (format === 'uuid') {
    value = uuid(ctx)
  } else if (
    format === 'uri' ||
    format === 'url' ||
    /url|uri|href|link/.test(name)
  ) {
    value = `https://example.com/${pick(ctx, WORDS)}/${integer(ctx, 1, 999)}`
  } else if (format === 'hostname') {
    value = `${pick(ctx, WORDS)}.example.com`
  } else if (format === 'ipv4') {
    value = `${integer(ctx, 1, 254)}.${integer(ctx, 0, 254)}.${integer(
      ctx,
      0,
      254,
    )}.${integer(ctx, 1, 254)}`
  } else if (format === 'ipv6') {
    value = `2001:db8::${hex(ctx, 4)}`
  } else if (format === 'password') {
    value = `P@ssw0rd!${integer(ctx, 100, 999)}`
  } else if (format === 'byte') {
    value = 'U3BlY0xlbnM='
  } else if (format === 'binary') {
    value = 'binary-data'
  } else if (format === 'duration') {
    value = `PT${integer(ctx, 1, 120)}S`
  } else if (/date|time/.test(name)) {
    value = isoDate(ctx)
  } else if (/phone|mobile|tel/.test(name)) {
    value = `+1-555-${String(integer(ctx, 100, 999))}-${String(
      integer(ctx, 1000, 9999),
    )}`
  } else if (/city/.test(name)) {
    value = pick(ctx, CITIES)
  } else if (/country/.test(name)) {
    value = pick(ctx, COUNTRIES)
  } else if (/address|street/.test(name)) {
    value = `${integer(ctx, 1, 999)} ${pick(ctx, WORDS)} Street`
  } else if (/description|summary|bio|message|comment/.test(name)) {
    value = `${pick(ctx, FIRST_NAMES)} ${pick(
      ctx,
      WORDS,
    )} with ${pick(ctx, WORDS)} details.`
  } else if (/first.?name/.test(name)) {
    value = pick(ctx, FIRST_NAMES)
  } else if (/last.?name|surname/.test(name)) {
    value = pick(ctx, LAST_NAMES)
  } else if (/name|title|label/.test(name)) {
    value = `${pick(ctx, FIRST_NAMES)} ${pick(ctx, WORDS)}`
  } else if (/id$/.test(name)) {
    value = `id_${integer(ctx, 1000, 99999)}`
  } else {
    value = pick(ctx, WORDS)
  }

  return clampLength(value, schema)
}

function numberValue(
  ctx: MockContext,
  schema: SchemaRef,
  propertyName?: string,
): number {
  const isInteger = schema.type === 'integer'
  const name = (propertyName ?? '').toLowerCase()
  const min = schema.minimum
  const max = schema.maximum

  let value: number

  if (min !== undefined && max !== undefined) {
    value = min + ctx.random() * (max - min)
  } else if (min !== undefined) {
    value = min + ctx.random() * Math.max(1, Math.abs(min) + 100)
  } else if (max !== undefined) {
    value = max - ctx.random() * Math.max(1, Math.abs(max) + 100)
  } else if (
    isInteger &&
    /count|total|limit|offset|page|size|quantity|number|age/.test(name)
  ) {
    value = integer(ctx, 1, 100)
  } else {
    value = 10 + ctx.random() * 990
  }

  if (isInteger) value = Math.round(value)
  if (min !== undefined) value = Math.max(min, value)
  if (max !== undefined) value = Math.min(max, value)

  if (/price|amount|cost|rate|balance/.test(name)) {
    value = Math.round(value * 100) / 100
  }

  return value
}

function exampleValue(
  schema: SchemaRef,
): { found: true; value: unknown } | { found: false } {
  if (schema.example !== undefined)
    return { found: true, value: schema.example }
  if (schema.examples && schema.examples.length > 0) {
    return { found: true, value: schema.examples[0] }
  }
  if (schema.default !== undefined) {
    return { found: true, value: schema.default }
  }
  return { found: false }
}

function cloneValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value

  try {
    return JSON.parse(JSON.stringify(value)) as unknown
  } catch {
    return value
  }
}

function objectValue(
  ctx: MockContext,
  schema: SchemaRef,
  depth: number,
  stack: Set<string>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}

  for (const property of schema.properties ?? []) {
    if (!property.required && !ctx.includeOptional) continue
    result[property.name] = valueFor(
      ctx,
      property,
      depth + 1,
      property.name,
      stack,
    )
  }

  return result
}

function arrayValue(
  ctx: MockContext,
  schema: SchemaRef,
  depth: number,
  stack: Set<string>,
): unknown[] {
  if (!schema.items) return []

  const min = schema.minItems ?? 0
  const max = schema.maxItems
  let length = Math.max(min, 2)

  if (max !== undefined) length = Math.min(length, max)
  length = Math.max(0, length)

  return Array.from({ length }, () =>
    valueFor(ctx, schema.items!, depth + 1, undefined, stack),
  )
}

function valueForDefinition(
  ctx: MockContext,
  schema: SchemaRef,
  depth: number,
  propertyName: string | undefined,
  stack: Set<string>,
): unknown {
  const example = exampleValue(schema)
  if (example.found) return cloneValue(example.value)

  if (schema.enum && schema.enum.length > 0) {
    return cloneValue(pick(ctx, schema.enum))
  }

  if (schema.oneOf && schema.oneOf.length > 0) {
    const name = pick(ctx, schema.oneOf)
    return name
      ? valueFor(ctx, ctx.model.schemas[name], depth + 1, propertyName, stack)
      : null
  }

  if (schema.anyOf && schema.anyOf.length > 0) {
    const name = pick(ctx, schema.anyOf)
    return name
      ? valueFor(ctx, ctx.model.schemas[name], depth + 1, propertyName, stack)
      : null
  }

  if (schema.allOf && schema.allOf.length > 0) {
    const merged: Record<string, unknown> = {}

    for (const name of schema.allOf) {
      const target = ctx.model.schemas[name]
      if (!target) continue
      const value = valueFor(ctx, target, depth + 1, propertyName, stack)
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        Object.assign(merged, value)
      }
    }

    Object.assign(merged, objectValue(ctx, schema, depth, stack))
    return merged
  }

  if (schema.kind === 'array' || schema.type === 'array' || schema.items) {
    return arrayValue(ctx, schema, depth, stack)
  }

  if (
    schema.kind === 'object' ||
    schema.type === 'object' ||
    schema.properties
  ) {
    return objectValue(ctx, schema, depth, stack)
  }

  if (
    schema.type === 'boolean' ||
    schema.type === 'integer' ||
    schema.type === 'number'
  ) {
    if (schema.type === 'boolean') return ctx.random() > 0.5
    return numberValue(ctx, schema, propertyName)
  }

  if (schema.type === 'string' || schema.kind === 'primitive') {
    return stringValue(ctx, schema, propertyName)
  }

  return null
}

function valueFor(
  ctx: MockContext,
  schema: SchemaRef | undefined,
  depth: number,
  propertyName: string | undefined,
  stack: Set<string>,
): unknown {
  if (!schema || depth > ctx.maxDepth) return null

  if (schema.schemaName) {
    const name = schema.schemaName
    const target = ctx.model.schemas[name]
    if (!target) return {}
    if (stack.has(name)) return null

    stack.add(name)
    const value = valueForDefinition(
      ctx,
      target,
      depth + 1,
      propertyName,
      stack,
    )
    stack.delete(name)
    return value
  }

  const named = (schema as Schema).name
  if (named) {
    if (stack.has(named)) return null

    stack.add(named)
    const value = valueForDefinition(ctx, schema, depth, propertyName, stack)
    stack.delete(named)
    return value
  }

  return valueForDefinition(ctx, schema, depth, propertyName, stack)
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

/** Generate a deterministic value for any schema node. */
export function generateMockValue(
  model: ApiModel,
  schema: SchemaRef | undefined,
  options: MockOptions = {},
): unknown {
  const ctx: MockContext = {
    model,
    random: createSeededRandom(options.seed ?? DEFAULT_MOCK_SEED),
    maxDepth: options.maxDepth ?? 8,
    includeOptional: options.includeOptional ?? true,
  }

  return valueFor(ctx, schema, 0, undefined, new Set())
}

/**
 * Pick the response used for examples: prefer 200, then the lowest 2xx, then
 * `default`.
 */
export function pickSuccessResponse(
  endpoint: ApiEndpoint,
): ApiResponse | undefined {
  const successStatuses = Object.keys(endpoint.responses)
    .filter((status) => /^2\d\d$/.test(status))
    .sort((a, b) => {
      if (a === '200') return -1
      if (b === '200') return 1
      if (a === '201') return -1
      if (b === '201') return 1
      return Number(a) - Number(b)
    })

  if (successStatuses.length > 0) {
    return endpoint.responses[successStatuses[0]!]
  }

  return endpoint.responses.default
}

/** Resolve the schema carried by a response, named or inline. */
export function responseSchema(
  model: ApiModel,
  response: ApiResponse | undefined,
): SchemaRef | undefined {
  if (!response) return undefined
  if (response.schema) return response.schema
  if (response.schemaName) return model.schemas[response.schemaName]
  return undefined
}

/** Generate mock data for an endpoint's preferred success response. */
export function generateMockResponse(
  model: ApiModel,
  endpoint: ApiEndpoint,
  options: MockOptions = {},
): MockResponse | undefined {
  const response = pickSuccessResponse(endpoint)
  const schema = responseSchema(model, response)
  if (!response || !schema) return undefined

  return {
    status: response.status,
    schemaName: response.schemaName,
    value: generateMockValue(model, schema, options),
  }
}

/** Generate mock JSON for an endpoint, or `{}` when no response schema exists. */
export function generateMockJson(
  model: ApiModel,
  endpoint: ApiEndpoint,
  options: MockOptions = {},
): string {
  const mock = generateMockResponse(model, endpoint, options)
  return mock ? JSON.stringify(mock.value, null, 2) : '{}'
}
