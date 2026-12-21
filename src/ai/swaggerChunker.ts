/**
 * Deterministic Swagger/OpenAPI context extraction for small local models.
 *
 * Given a full spec object plus a path + method, this builds the smallest
 * JSON document that still explains that endpoint: metadata, the endpoint
 * itself, and only the components it (transitively) references — resolved
 * up to {@link MAX_REF_DEPTH} levels so circular `$ref`s terminate.
 */

export const MAX_CONTEXT_CHARS = 6_000
export const MAX_REF_DEPTH = 3

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

function unescapeSegment(segment: string): string {
  let decoded = segment
  try {
    decoded = decodeURIComponent(segment)
  } catch {
    // Keep the raw segment when it is not valid percent-encoding.
  }
  return decoded.replace(/~1/g, '/').replace(/~0/g, '~')
}

function resolvePointer(root: unknown, ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined
  let current: unknown = root
  for (const rawSegment of ref.slice(2).split('/')) {
    const segment = unescapeSegment(rawSegment)
    if (Array.isArray(current)) {
      const index = Number(segment)
      current = Number.isInteger(index) ? current[index] : undefined
    } else if (isRecord(current)) {
      current = current[segment]
    } else {
      return undefined
    }
    if (current === undefined) return undefined
  }
  return current
}

function collectRefs(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, into)
    return
  }
  if (!isRecord(value)) return

  for (const [key, entry] of Object.entries(value)) {
    if (key === '$ref' && typeof entry === 'string' && entry.startsWith('#/')) {
      into.add(entry)
    } else {
      collectRefs(entry, into)
    }
  }
}

function setAtPointer(root: JsonRecord, ref: string, value: unknown): void {
  const segments = ref.slice(2).split('/').map(unescapeSegment)
  let current: JsonRecord = root

  for (const segment of segments.slice(0, -1)) {
    if (!isRecord(current[segment])) current[segment] = {}
    current = current[segment] as JsonRecord
  }

  const last = segments[segments.length - 1]!
  // Copy the whole referenced subtree, minus any deeper refs (added by BFS).
  current[last] = clone(value)
}

function serverUrl(root: JsonRecord): string | undefined {
  const servers = Array.isArray(root.servers) ? root.servers : []
  const first = isRecord(servers[0]) ? servers[0] : undefined
  if (!first || typeof first.url !== 'string') return undefined

  let url = first.url
  const variables = isRecord(first.variables) ? first.variables : {}
  for (const [name, rawVariable] of Object.entries(variables)) {
    const variable = isRecord(rawVariable) ? rawVariable : {}
    const fallback =
      typeof variable.default === 'string' ||
      typeof variable.default === 'number'
        ? String(variable.default)
        : `{${name}}`
    url = url.replaceAll(`{${name}}`, fallback)
  }
  return url
}

/** Remove externalDocs and shrink examples arrays to their first item. */
function stripBulky(value: unknown, keepExamples: boolean): void {
  if (Array.isArray(value)) {
    for (const item of value) stripBulky(item, keepExamples)
    return
  }
  if (!isRecord(value)) return

  for (const key of Object.keys(value)) {
    if (key === 'externalDocs') {
      delete value[key]
    } else if (key === 'examples' && Array.isArray(value[key])) {
      value[key] = keepExamples ? value[key]!.slice(0, 1) : []
    } else {
      stripBulky(value[key], keepExamples)
    }
  }
}

function truncateStrings(value: unknown, maxLength: number): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      if (typeof item === 'string' && item.length > maxLength) {
        value[index] = `${item.slice(0, maxLength - 1)}…`
      } else {
        truncateStrings(item, maxLength)
      }
    })
    return
  }
  if (!isRecord(value)) return

  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string' && entry.length > maxLength) {
      value[key] = `${entry.slice(0, maxLength - 1)}…`
    } else {
      truncateStrings(entry, maxLength)
    }
  }
}

function deleteKeys(value: unknown, keyToDelete: string): void {
  if (Array.isArray(value)) {
    for (const item of value) deleteKeys(item, keyToDelete)
    return
  }
  if (!isRecord(value)) return
  for (const key of Object.keys(value)) {
    if (key === keyToDelete) {
      delete value[key]
    } else {
      deleteKeys(value[key], keyToDelete)
    }
  }
}

/**
 * Extract the minimal spec object for one endpoint.
 *
 * Returns `null` when the path/method does not exist in the document.
 */
export function extractEndpointContextObject(
  fullSwaggerSpec: unknown,
  path: string,
  method: string,
): JsonRecord | null {
  const root = isRecord(fullSwaggerSpec) ? fullSwaggerSpec : null
  if (!root) return null

  const paths = isRecord(root.paths) ? root.paths : {}
  const pathItem = isRecord(paths[path]) ? paths[path] : null
  const operationKey = method.toLowerCase()
  const operation =
    pathItem && isRecord(pathItem[operationKey]) ? pathItem[operationKey] : null
  if (!operation) return null

  const info = isRecord(root.info) ? root.info : {}
  const context: JsonRecord = {
    info: {
      title: typeof info.title === 'string' ? info.title : '',
      ...(typeof info.version === 'string' || typeof info.version === 'number'
        ? { version: info.version }
        : {}),
    },
    paths: {
      [path]: {
        [operationKey]: clone(operation),
      },
    },
  }

  const url = serverUrl(root)
  if (url) context.servers = [{ url }]

  // Global security applies unless the operation overrides it.
  if (operation.security === undefined && root.security !== undefined) {
    context.security = clone(root.security)
  }

  // Resolve $refs breadth-first, up to MAX_REF_DEPTH nested levels.
  const visited = new Set<string>()
  let frontier: unknown = (context.paths as JsonRecord)[path]

  for (let depth = 0; depth < MAX_REF_DEPTH; depth += 1) {
    const refs = new Set<string>()
    collectRefs(frontier, refs)

    const nextLevel: unknown[] = []
    for (const ref of refs) {
      if (visited.has(ref)) continue
      visited.add(ref)

      const target = resolvePointer(root, ref)
      if (target === undefined) continue

      setAtPointer(context, ref, target)
      nextLevel.push(target)
    }

    if (nextLevel.length === 0) break
    frontier = nextLevel
  }

  // Compact until the payload fits the budget (roughly < 1,500 tokens).
  let json = JSON.stringify(context)
  if (json.length <= MAX_CONTEXT_CHARS) return context

  stripBulky(context, true)
  deleteKeys(context, 'externalDocs')
  json = JSON.stringify(context)
  if (json.length <= MAX_CONTEXT_CHARS) return context

  truncateStrings(context, 240)
  json = JSON.stringify(context)
  if (json.length <= MAX_CONTEXT_CHARS) return context

  stripBulky(context, false)
  deleteKeys(context, 'description')
  return context
}

/**
 * Extract the minimal JSON string for one endpoint (see
 * {@link extractEndpointContextObject}). Returns `'{}'` when not found.
 */
export function extractEndpointContext(
  fullSwaggerSpec: unknown,
  path: string,
  method: string,
): string {
  const context = extractEndpointContextObject(fullSwaggerSpec, path, method)
  return context ? JSON.stringify(context) : '{}'
}
