/**
 * Ready-to-copy request snippets derived from the normalized API model.
 *
 * All output is seeded, so the same endpoint always produces the same
 * placeholders, request body, and generated types.
 */

import {
  generateMockValue,
  pickSuccessResponse,
  responseSchema,
  DEFAULT_MOCK_SEED,
} from './mock.ts'
import type {
  ApiEndpoint,
  ApiModel,
  ApiParameter,
  ApiRequestBody,
  ApiResponse,
  SchemaRef,
} from './model.ts'

export type CodeLanguage = 'fetch' | 'axios' | 'react-query'

export type CodegenOptions = {
  seed?: number
}

export type GeneratedCode = {
  language: CodeLanguage
  /** Generated TypeScript declarations for the endpoint's schemas. */
  types: string
  /** The language-specific snippet. */
  code: string
  /** Types followed by the snippet, ready to copy. */
  text: string
}

const RESERVED = new Set([
  'body',
  'config',
  'data',
  'headers',
  'params',
  'query',
  'request',
  'response',
  'url',
  'value',
])

/** Global type names that must not be shadowed by generated schema aliases. */
const RESERVED_TYPE_NAMES = new Set([
  'Array',
  'Boolean',
  'Date',
  'Error',
  'Function',
  'Map',
  'Number',
  'Object',
  'Promise',
  'Record',
  'Set',
  'String',
  'Symbol',
])

const MAX_TYPE_DEPTH = 8

/* -------------------------------------------------------------------------- */
/* Naming                                                                     */
/* -------------------------------------------------------------------------- */

function words(value: string): string[] {
  return value
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

function typeName(value: string): string {
  const name = words(value)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')
  const safe = name || 'Anonymous'
  return /^[0-9]/.test(safe) ? `T${safe}` : safe
}

function schemaTypeName(value: string): string {
  const name = typeName(value)
  return RESERVED_TYPE_NAMES.has(name) ? `${name}Schema` : name
}

function safeIdentifier(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9_$]/g, '')
  if (!cleaned) return ''
  const prefixed = /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned
  return prefixed
}

function camelName(value: string): string {
  const name = typeName(value)
  const camel = name.charAt(0).toLowerCase() + name.slice(1)
  return safeIdentifier(camel) || 'value'
}

function uniqueName(base: string, used: Set<string>): string {
  const clean = safeIdentifier(base) || 'value'
  let name = clean
  let index = 2

  while (used.has(name) || RESERVED.has(name)) {
    name = `${clean}${index}`
    index += 1
  }
  used.add(name)
  return name
}

function objectKey(value: string): string {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value)
    ? value
    : JSON.stringify(value)
}

/* -------------------------------------------------------------------------- */
/* Type generation                                                            */
/* -------------------------------------------------------------------------- */

function tsLiteral(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return JSON.stringify(value) ?? 'unknown'
}

function enumType(values: readonly unknown[]): string {
  const literals = [...new Set(values.map(tsLiteral))]
  return literals.length > 0 ? literals.join(' | ') : 'never'
}

function objectType(model: ApiModel, schema: SchemaRef, depth: number): string {
  const properties = schema.properties ?? []
  if (properties.length === 0) return 'Record<string, unknown>'

  const fields = properties.map((property) => {
    const optional = property.required ? '' : '?'
    return `${objectKey(property.name)}${optional}: ${schemaToType(
      model,
      property,
      depth + 1,
    )}`
  })

  return `{ ${fields.join('; ')} }`
}

function schemaToType(
  model: ApiModel,
  schema: SchemaRef | undefined,
  depth = 0,
  rootName?: string,
): string {
  if (!schema || depth > MAX_TYPE_DEPTH) return 'unknown'

  const nullable = schema.nullable ? ' | null' : ''
  const base = schemaBaseType(model, schema, depth, rootName)
  return `${base}${nullable}`
}

function schemaBaseType(
  model: ApiModel,
  schema: SchemaRef,
  depth: number,
  rootName?: string,
): string {
  if (schema.enum && schema.enum.length > 0) {
    return enumType(schema.enum)
  }

  if (schema.oneOf && schema.oneOf.length > 0) {
    const names = schema.oneOf.filter((name) => model.schemas[name])
    if (names.length > 0) return names.map(schemaTypeName).join(' | ')
  }

  if (schema.anyOf && schema.anyOf.length > 0) {
    const names = schema.anyOf.filter((name) => model.schemas[name])
    if (names.length > 0) return names.map(schemaTypeName).join(' | ')
  }

  if (schema.allOf && schema.allOf.length > 0) {
    const parts = schema.allOf
      .filter((name) => model.schemas[name])
      .map(schemaTypeName)
    if (schema.properties && schema.properties.length > 0) {
      parts.push(objectType(model, schema, depth))
    }
    if (parts.length > 0) return parts.join(' & ')
  }

  if (schema.schemaName && schema.schemaName !== rootName) {
    return schemaTypeName(schema.schemaName)
  }

  if (schema.kind === 'array' || schema.type === 'array' || schema.items) {
    const item = schema.items
      ? schemaToType(model, schema.items, depth + 1)
      : 'unknown'
    return `Array<${item}>`
  }

  if (
    schema.kind === 'object' ||
    schema.type === 'object' ||
    schema.properties
  ) {
    return objectType(model, schema, depth)
  }

  switch (schema.type) {
    case 'string':
      return 'string'
    case 'integer':
    case 'number':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'null':
      return 'null'
    default:
      return 'unknown'
  }
}

function collectSchemaNames(model: ApiModel, endpoint: ApiEndpoint): string[] {
  const names = new Set<string>()

  function visit(schema: SchemaRef | undefined): void {
    if (!schema) return
    if (schema.schemaName && model.schemas[schema.schemaName]) {
      names.add(schema.schemaName)
    }

    for (const property of schema.properties ?? []) visit(property)
    if (schema.items) visit(schema.items)

    for (const list of [schema.oneOf, schema.allOf, schema.anyOf]) {
      for (const name of list ?? []) {
        if (model.schemas[name]) names.add(name)
      }
    }
  }

  for (const parameter of endpoint.parameters) visit(parameter.schema)
  visit(endpoint.requestBody?.schema)
  for (const response of Object.values(endpoint.responses))
    visit(response.schema)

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

/** Generate TypeScript declarations for every schema the endpoint uses. */
export function generateSchemaTypes(
  model: ApiModel,
  endpoint: ApiEndpoint,
): string {
  return collectSchemaNames(model, endpoint)
    .map((name) => {
      const schema = model.schemas[name]
      if (!schema) return ''
      return `export type ${schemaTypeName(name)} = ${schemaToType(
        model,
        schema,
        0,
        name,
      )}`
    })
    .filter(Boolean)
    .join('\n\n')
}

/* -------------------------------------------------------------------------- */
/* Request helpers                                                            */
/* -------------------------------------------------------------------------- */

export function resolveServerUrl(model: ApiModel): string {
  const server = model.servers[0]
  let url = server?.url ?? 'https://api.example.com'

  for (const [name, variable] of Object.entries(server?.variables ?? {})) {
    url = url.replaceAll(`{${name}}`, variable.default || `{${name}}`)
  }

  if (!/^https?:\/\//.test(url)) {
    url = `https://api.example.com${url.startsWith('/') ? '' : '/'}${url}`
  }

  return url.replace(/\/$/, '')
}

function parameterSchema(model: ApiModel, parameter: ApiParameter): SchemaRef {
  if (parameter.schema) return parameter.schema
  if (parameter.schemaName && model.schemas[parameter.schemaName]) {
    return model.schemas[parameter.schemaName]
  }
  if (parameter.type) {
    return {
      kind:
        parameter.type === 'array'
          ? 'array'
          : parameter.type === 'object'
            ? 'object'
            : 'primitive',
      type: parameter.type,
    }
  }
  return { kind: 'primitive', type: 'string' }
}

function parameterType(model: ApiModel, parameter: ApiParameter): string {
  return schemaToType(model, parameterSchema(model, parameter))
}

function bodySchema(
  model: ApiModel,
  body: ApiRequestBody | undefined,
): SchemaRef | undefined {
  if (!body) return undefined
  if (body.schema) return body.schema
  if (body.schemaName) return model.schemas[body.schemaName]
  return undefined
}

function bodyType(
  model: ApiModel,
  body: ApiRequestBody | undefined,
): string | undefined {
  const schema = bodySchema(model, body)
  return schema ? schemaToType(model, schema) : undefined
}

function successResponseType(model: ApiModel, endpoint: ApiEndpoint): string {
  const response = pickSuccessResponse(endpoint)
  const schema = responseSchema(model, response)
  return schema ? schemaToType(model, schema) : 'unknown'
}

function oneLine(value: unknown): string {
  const json = JSON.stringify(value)
  return json === undefined ? 'undefined' : json
}

function urlValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return JSON.stringify(value) ?? String(value)
}

function placeholder(
  model: ApiModel,
  schema: SchemaRef,
  seed: number,
): unknown {
  return generateMockValue(model, schema, { seed, maxDepth: 2 })
}

type PathParamInfo = {
  original: string
  variable: string
  type: string
  value: unknown
}

type RequestContext = {
  model: ApiModel
  endpoint: ApiEndpoint
  seed: number
  baseUrl: string
  path: PathParamInfo[]
  query: ApiParameter[]
  headers: ApiParameter[]
  body: ApiRequestBody | undefined
  bodyType: string | undefined
  response: ApiResponse | undefined
  responseType: string
  hasResponseBody: boolean
}

function buildContext(
  model: ApiModel,
  endpoint: ApiEndpoint,
  options: CodegenOptions,
  used: Set<string>,
): RequestContext {
  const pathNames = [
    ...new Set(
      [...endpoint.path.matchAll(/\{([^}]+)\}/g)]
        .map((match) => match[1])
        .filter((name): name is string => Boolean(name)),
    ),
  ]

  const path = pathNames.map((name) => {
    const parameter = endpoint.parameters.find(
      (candidate) => candidate.in === 'path' && candidate.name === name,
    )
    const schema = parameter
      ? parameterSchema(model, parameter)
      : ({ kind: 'primitive', type: 'string' } satisfies SchemaRef)

    return {
      original: name,
      variable: uniqueName(camelName(name), used),
      type: parameter ? parameterType(model, parameter) : 'string',
      value: placeholder(model, schema, options.seed ?? DEFAULT_MOCK_SEED),
    }
  })

  const response = pickSuccessResponse(endpoint)
  const hasResponseBody =
    response !== undefined &&
    response.status !== '204' &&
    response.status !== '205' &&
    (response.contentTypes.length > 0 ||
      response.schema !== undefined ||
      response.schemaName !== undefined)

  return {
    model,
    endpoint,
    seed: options.seed ?? DEFAULT_MOCK_SEED,
    baseUrl: resolveServerUrl(model),
    path,
    query: endpoint.parameters.filter((parameter) => parameter.in === 'query'),
    headers: endpoint.parameters.filter(
      (parameter) => parameter.in === 'header',
    ),
    body: endpoint.requestBody,
    bodyType: bodyType(model, endpoint.requestBody),
    response,
    responseType: successResponseType(model, endpoint),
    hasResponseBody,
  }
}

function pathExpression(context: RequestContext): string {
  return context.endpoint.path.replace(
    /\{([^}]+)\}/g,
    (_match, name: string) => {
      const info = context.path.find((candidate) => candidate.original === name)
      return info ? '${encodeURIComponent(' + info.variable + ')}' : name
    },
  )
}

function pathDeclarations(context: RequestContext): string[] {
  return context.path.map(
    (info) => `const ${info.variable} = ${oneLine(info.value)}`,
  )
}

function queryEntries(
  context: RequestContext,
): Array<{ name: string; value: unknown }> {
  return context.query.map((parameter) => ({
    name: parameter.name,
    value: placeholder(
      context.model,
      parameterSchema(context.model, parameter),
      context.seed,
    ),
  }))
}

function fetchQueryLines(context: RequestContext): {
  lines: string[]
  suffix: string
} {
  const entries = queryEntries(context)
  if (entries.length === 0) return { lines: [], suffix: '' }

  const lines = [
    'const query = new URLSearchParams({',
    ...entries.map(
      (entry) =>
        `  ${JSON.stringify(entry.name)}: ${JSON.stringify(
          urlValue(entry.value),
        )},`,
    ),
    '})',
  ]

  return { lines, suffix: '?${query.toString()}' }
}

function axiosQueryLines(context: RequestContext): {
  lines: string[]
  hasQuery: boolean
} {
  const entries = queryEntries(context)
  if (entries.length === 0) return { lines: [], hasQuery: false }

  return {
    lines: [
      'const params = {',
      ...entries.map(
        (entry) => `  ${objectKey(entry.name)}: ${oneLine(entry.value)},`,
      ),
      '}',
    ],
    hasQuery: true,
  }
}

function headerLines(context: RequestContext): string[] {
  const entries: Array<[string, string]> = [['Accept', 'application/json']]

  if (context.body) entries.push(['Content-Type', 'application/json'])

  for (const parameter of context.headers) {
    const schema = parameterSchema(context.model, parameter)
    const value = placeholder(context.model, schema, context.seed)
    entries.push([parameter.name, urlValue(value)])
  }

  return [
    'const headers: Record<string, string> = {',
    ...entries.map(
      ([name, value]) => `  ${objectKey(name)}: ${JSON.stringify(value)},`,
    ),
    '}',
  ]
}

function fetchBodyLines(context: RequestContext): string[] {
  const schema = bodySchema(context.model, context.body)
  if (!schema) return []

  const value = generateMockValue(context.model, schema, {
    seed: context.seed,
    maxDepth: 4,
  })
  const annotation = context.bodyType ? `: ${context.bodyType}` : ''
  return [`const body${annotation} = ${JSON.stringify(value, null, 2)}`]
}

function axiosBodyLines(context: RequestContext): string[] {
  return fetchBodyLines(context)
}

function fetchUrl(context: RequestContext, querySuffix: string): string {
  return '`${baseUrl}' + pathExpression(context) + querySuffix + '`'
}

/* -------------------------------------------------------------------------- */
/* Snippets                                                                   */
/* -------------------------------------------------------------------------- */

function fetchCode(context: RequestContext): string {
  const query = fetchQueryLines(context)
  const lines: string[] = [`const baseUrl = ${JSON.stringify(context.baseUrl)}`]

  lines.push(...pathDeclarations(context))
  lines.push(...query.lines)
  lines.push(...headerLines(context))
  lines.push(...fetchBodyLines(context))
  lines.push(`const url = ${fetchUrl(context, query.suffix)}`)
  lines.push('const response = await fetch(url, {')
  lines.push(`  method: '${context.endpoint.method.toUpperCase()}',`)
  lines.push('  headers,')
  if (context.body) lines.push('  body: JSON.stringify(body),')
  lines.push('})')
  lines.push('if (!response.ok) {')
  lines.push('  throw new Error(`Request failed with ${response.status}`)')
  lines.push('}')
  if (!context.hasResponseBody) {
    lines.push('// This response has no body.')
  } else if (context.responseType === 'unknown') {
    lines.push('const data = await response.json()')
    lines.push('console.log(data)')
  } else {
    lines.push(
      `const data = (await response.json()) as ${context.responseType}`,
    )
    lines.push('console.log(data)')
  }

  return lines.join('\n')
}

function axiosCode(context: RequestContext): string {
  const query = axiosQueryLines(context)
  const method = context.endpoint.method
  const hasBody = Boolean(context.body)
  const configParts: string[] = []
  if (query.hasQuery) configParts.push('params')
  configParts.push('headers')
  const config = `{ ${configParts.join(', ')} }`

  const lines: string[] = [
    "import axios from 'axios'",
    '',
    `const baseUrl = ${JSON.stringify(context.baseUrl)}`,
  ]

  lines.push(...pathDeclarations(context))
  lines.push(...query.lines)
  lines.push(...headerLines(context))
  lines.push(...axiosBodyLines(context))
  lines.push(`const url = ${fetchUrl(context, '')}`)

  if (['post', 'put', 'patch'].includes(method)) {
    lines.push(
      `const { data } = await axios.${method}<${context.responseType}>(\n  url,\n  ${hasBody ? 'body' : 'undefined'},\n  ${config},\n)`,
    )
  } else if (['get', 'delete', 'head', 'options'].includes(method)) {
    if (hasBody && method === 'delete') {
      lines.push(
        `const { data } = await axios.delete<${context.responseType}>(url, { data: body, ...${config} })`,
      )
    } else {
      lines.push(
        `const { data } = await axios.${method}<${context.responseType}>(url, ${config})`,
      )
    }
  } else {
    const requestParts = [`method: '${method}'`, 'url']
    if (hasBody) requestParts.push('data: body')
    requestParts.push(...configParts)
    lines.push(
      `const { data } = await axios.request<${context.responseType}>({ ${requestParts.join(', ')} })`,
    )
  }

  return lines.join('\n')
}

function reactQueryCode(context: RequestContext): string {
  const method = context.endpoint.method
  const isQuery = method === 'get' || method === 'head'
  const baseName =
    context.endpoint.operationId ??
    `${context.endpoint.method}${context.endpoint.path}`
  const hookName = `use${typeName(baseName)}`
  const query = fetchQueryLines(context)
  const headers = headerLines(context)
  const body = fetchBodyLines(context)
  const url = fetchUrl(context, query.suffix)

  if (isQuery) {
    const args = context.path
      .map((info) => `${info.variable}: ${info.type}`)
      .join(', ')
    const keyParts = [
      JSON.stringify(baseName),
      ...context.path.map((info) => info.variable),
    ]

    return [
      "import { useQuery } from '@tanstack/react-query'",
      '',
      `export function ${hookName}(${args}) {`,
      `  return useQuery<${context.responseType}>({`,
      `    queryKey: [${keyParts.join(', ')}],`,
      '    queryFn: async () => {',
      `      const baseUrl = ${JSON.stringify(context.baseUrl)}`,
      ...query.lines.map((line) => `      ${line}`),
      ...headers.map((line) => `      ${line}`),
      ...body.map((line) => `      ${line}`),
      `      const url = ${url}`,
      '      const response = await fetch(url, {',
      `        method: '${method.toUpperCase()}',`,
      '        headers,',
      ...(context.body ? ['        body: JSON.stringify(body),'] : []),
      '      })',
      '      if (!response.ok) {',
      '        throw new Error(`Request failed with ${response.status}`)',
      '      }',
      context.hasResponseBody
        ? context.responseType === 'unknown'
          ? '      return response.json()'
          : `      return (await response.json()) as ${context.responseType}`
        : '      return undefined',
      '    },',
      '  })',
      '}',
    ].join('\n')
  }

  const variableFields: string[] = context.path.map(
    (info) => `${info.variable}: ${info.type}`,
  )
  if (context.body) {
    variableFields.push(`body: ${context.bodyType ?? 'unknown'}`)
  }

  const variablesName = `${typeName(baseName)}Variables`
  const variablesType =
    variableFields.length > 0 ? `{ ${variableFields.join('; ')} }` : 'void'
  const destructure = [
    ...context.path.map((info) => info.variable),
    ...(context.body ? ['body'] : []),
  ].join(', ')
  const lines = [
    "import { useMutation } from '@tanstack/react-query'",
    '',
    `type ${variablesName} = ${variablesType}`,
    '',
    `export function ${hookName}() {`,
    `  return useMutation<${context.responseType}, Error, ${variablesName}>({`,
    `    mutationKey: [${JSON.stringify(baseName)}],`,
    `    mutationFn: async (${destructure ? `{ ${destructure} }` : ''}) => {`,
    `      const baseUrl = ${JSON.stringify(context.baseUrl)}`,
    ...query.lines.map((line) => `      ${line}`),
    ...headers.map((line) => `      ${line}`),
    `      const url = ${url}`,
    '      const response = await fetch(url, {',
    `        method: '${method.toUpperCase()}',`,
    '        headers,',
    ...(context.body ? ['        body: JSON.stringify(body),'] : []),
    '      })',
    '      if (!response.ok) {',
    '        throw new Error(`Request failed with ${response.status}`)',
    '      }',
    context.hasResponseBody
      ? context.responseType === 'unknown'
        ? '      return response.json()'
        : `      return (await response.json()) as ${context.responseType}`
      : '      return undefined',
    '    },',
    '  })',
    '}',
  ]

  return lines.join('\n')
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

/** Generate a snippet and its TypeScript declarations for one endpoint. */
export function generateCode(
  model: ApiModel,
  endpoint: ApiEndpoint,
  language: CodeLanguage,
  options: CodegenOptions = {},
): GeneratedCode {
  const used = new Set<string>()
  const context = buildContext(model, endpoint, options, used)
  const types = generateSchemaTypes(model, endpoint)

  const code =
    language === 'fetch'
      ? fetchCode(context)
      : language === 'axios'
        ? axiosCode(context)
        : reactQueryCode(context)

  return {
    language,
    types,
    code,
    text: [types, code].filter(Boolean).join('\n\n'),
  }
}
