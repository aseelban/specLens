import {
  dereference,
  upgradeFromTwoToThree,
  validate as validateOpenApi,
} from '@scalar/openapi-parser'
import { load as loadYaml, YAMLException } from 'js-yaml'

export type SpecFormat = 'json' | 'yaml'

/** Version as written in the source document. */
export type SourceVersion = '2.0' | '3.0' | '3.1' | '3.2'

/** Version the app normalizes everything to. */
export type OpenApiVersion = '3.0' | '3.1' | '3.2'

export type ParseErrorKind = 'invalid' | 'unsupported' | 'unresolved'

export interface ParseError {
  /** Human-readable explanation of what is wrong. */
  message: string
  /** JSON Pointer (or `$` for the document root) to the offending value. */
  path: string
  /** invalid: malformed spec; unsupported: valid but not handled; unresolved: a $ref target could not be loaded. */
  kind?: ParseErrorKind
}

/**
 * A loosely typed OpenAPI 3.x document. Real-world specs contain a huge range
 * of keywords and extensions, so only the fields the app relies on are typed.
 */
export interface OpenApiDocument {
  openapi: string
  info?: Record<string, unknown>
  servers?: Array<Record<string, unknown>>
  tags?: Array<Record<string, unknown>>
  paths?: Record<string, unknown>
  webhooks?: Record<string, unknown>
  components?: Record<string, unknown>
  security?: Array<Record<string, unknown>>
  [key: string]: unknown
}

export type ParsedSpec =
  | {
      ok: true
      spec: OpenApiDocument
      /** Version of the normalized spec (always 3.x). */
      version: OpenApiVersion
      /** Version that was detected before conversion. */
      sourceVersion: SourceVersion
      format: SpecFormat
    }
  | {
      ok: false
      errors: ParseError[]
    }

export type ParseProgressPhase =
  'reading' | 'parsing' | 'version' | 'convert' | 'validate' | 'refs' | 'done'

/** Progress emitted while a spec is parsed. `progress` is between 0 and 1. */
export type ParseProgress = {
  phase: ParseProgressPhase
  progress: number
  message: string
}

type ProgressReporter = ((progress: ParseProgress) => void) | undefined

function reportProgress(
  onProgress: ProgressReporter,
  phase: ParseProgressPhase,
  progress: number,
  message: string,
): void {
  onProgress?.({ phase, progress, message })
}

type UnknownObject = Record<string, unknown>

type ConvertFn = (
  swagger: unknown,
  options?: Record<string, unknown>,
) => Promise<{ openapi?: unknown }>

interface ExternalRef {
  ref: string
  path: string
}

/* -------------------------------------------------------------------------- */
/* Small type helpers                                                          */
/* -------------------------------------------------------------------------- */

function isObject(value: unknown): value is UnknownObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isPresentScalar(value: unknown): boolean {
  return (
    isNonEmptyString(value) ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function describe(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (typeof value === 'string') return 'a string'
  if (typeof value === 'number') return 'a number'
  if (typeof value === 'boolean') return 'a boolean'
  return `a ${typeof value}`
}

function fail(errors: ParseError[]): ParsedSpec {
  return { ok: false, errors: dedupeErrors(errors) }
}

function dedupeErrors(errors: ParseError[]): ParseError[] {
  const seen = new Set<string>()
  const result: ParseError[] = []
  for (const error of errors) {
    const key = `${error.path}\u0000${error.message}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(error)
  }
  return result
}

function escapePointerSegment(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1')
}

/** Normalize a validator path (string or array of segments) to a JSON Pointer. */
function toPointer(path: string | string[] | undefined): string {
  if (!path) return '$'
  const raw = Array.isArray(path) ? `/${path.join('/')}` : path
  if (raw.startsWith('#')) return raw
  if (raw.startsWith('/')) return `#${raw}`
  return `#/${raw}`
}

/* -------------------------------------------------------------------------- */
/* Text parsing                                                                */
/* -------------------------------------------------------------------------- */

function detectFormat(text: string): SpecFormat {
  const first = text.trimStart().charAt(0)
  return first === '{' || first === '[' ? 'json' : 'yaml'
}

function lineColumnAt(
  text: string,
  position: number,
): { line: number; column: number } {
  const safePosition = Math.max(0, Math.min(position, text.length))
  const before = text.slice(0, safePosition)
  const lines = before.split('\n')
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  }
}

function formatJsonError(cause: unknown, text: string): ParseError {
  const raw = messageOf(cause)
  const positionMatch = /position\s+(\d+)/i.exec(raw)
  if (positionMatch) {
    const { line, column } = lineColumnAt(text, Number(positionMatch[1]))
    return {
      message: `Invalid JSON at line ${line}, column ${column}: ${raw}`,
      path: '$',
    }
  }
  return { message: `Invalid JSON: ${raw}`, path: '$' }
}

function formatYamlError(cause: unknown): ParseError {
  if (cause instanceof YAMLException) {
    const line = cause.mark ? cause.mark.line + 1 : undefined
    const column = cause.mark ? cause.mark.column + 1 : undefined
    const where =
      line !== undefined && column !== undefined
        ? ` at line ${line}, column ${column}`
        : ''
    return {
      message: `Invalid YAML${where}: ${cause.reason}`,
      path: '$',
    }
  }
  return { message: `Invalid YAML: ${messageOf(cause)}`, path: '$' }
}

function parseDocument(
  text: string,
  format: SpecFormat,
): { ok: true; value: unknown } | { ok: false; error: ParseError } {
  try {
    const value =
      format === 'json' ? (JSON.parse(text) as unknown) : loadYaml(text)
    return { ok: true, value }
  } catch (cause) {
    return {
      ok: false,
      error:
        format === 'json'
          ? formatJsonError(cause, text)
          : formatYamlError(cause),
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Version detection                                                           */
/* -------------------------------------------------------------------------- */

type VersionDetection =
  | { ok: true; source: SourceVersion; target: OpenApiVersion }
  | { ok: false; error: ParseError }

function unsupportedVersion(value: string, field: string): VersionDetection {
  return {
    ok: false,
    error: {
      message: `Unsupported OpenAPI version "${value}" in "${field}". SpecLens supports Swagger 2.0 and OpenAPI 3.0, 3.1 and 3.2.`,
      path: `#/${field}`,
    },
  }
}

function detectVersion(doc: UnknownObject): VersionDetection {
  const { openapi, swagger } = doc

  if (isPresentScalar(openapi)) {
    const value = String(openapi).trim()
    // `openapi: 3.0` is parsed as the number 3 by YAML; treat it as 3.0.
    if (value === '3') return { ok: true, source: '3.0', target: '3.0' }
    const match = /^3\.(\d+)(?:\.\d+)?$/.exec(value)
    if (!match) return unsupportedVersion(value, 'openapi')
    const minor = Number(match[1])
    if (minor === 0) return { ok: true, source: '3.0', target: '3.0' }
    if (minor === 1) return { ok: true, source: '3.1', target: '3.1' }
    if (minor === 2) return { ok: true, source: '3.2', target: '3.2' }
    return unsupportedVersion(value, 'openapi')
  }

  if (isPresentScalar(swagger)) {
    const value = String(swagger).trim()
    if (value === '2.0' || value === '2') {
      return { ok: true, source: '2.0', target: '3.0' }
    }
    return {
      ok: false,
      error: {
        message: `Unsupported Swagger version "${value}" in "swagger". Only Swagger 2.0 can be converted.`,
        path: '#/swagger',
      },
    }
  }

  return {
    ok: false,
    error: {
      message:
        'Could not detect the spec version. Add a top-level "openapi" field (OpenAPI 3.0, 3.1 or 3.2) or "swagger" field ("2.0").',
      path: '$',
    },
  }
}

/* -------------------------------------------------------------------------- */
/* Required-field checks                                                       */
/* -------------------------------------------------------------------------- */

function validateRequiredFields(
  doc: UnknownObject,
  source: SourceVersion,
): ParseError[] {
  const errors: ParseError[] = []

  const info = doc.info
  if (!isObject(info)) {
    errors.push({
      message: 'Missing required "info" object with "title" and "version".',
      path: '#/info',
    })
  } else {
    if (!isPresentScalar(info.title)) {
      errors.push({
        message: 'Missing required "info.title" (a non-empty string).',
        path: '#/info/title',
      })
    }
    if (!isPresentScalar(info.version)) {
      errors.push({
        message: 'Missing required "info.version" (a non-empty string).',
        path: '#/info/version',
      })
    }
  }

  const paths = doc.paths
  const hasPaths = isObject(paths)
  // OpenAPI 3.1 allows webhooks-only documents.
  const hasWebhooks =
    source !== '3.0' && source !== '2.0' && isObject(doc.webhooks)
  if (!hasPaths && !hasWebhooks) {
    errors.push({
      message:
        paths === undefined
          ? 'Missing required "paths" object.'
          : '"paths" must be an object mapping path templates to operations.',
      path: '#/paths',
    })
  }

  return errors
}

/* -------------------------------------------------------------------------- */
/* External reference detection                                                */
/* -------------------------------------------------------------------------- */

function findExternalRefs(root: unknown): ExternalRef[] {
  const found: ExternalRef[] = []
  const seen = new WeakSet<object>()

  function walk(node: unknown, path: string): void {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${path}/${index}`))
      return
    }
    if (!isObject(node)) return
    if (seen.has(node)) return
    seen.add(node)

    const ref = node.$ref
    if (isNonEmptyString(ref) && !ref.startsWith('#')) {
      found.push({ ref, path: `${path}/$ref` })
    }

    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref') continue
      walk(value, `${path}/${escapePointerSegment(key)}`)
    }
  }

  walk(root, '#')
  return found
}

function externalRefError({ ref, path }: ExternalRef): ParseError {
  return {
    message: `External $ref "${ref}" is not supported. SpecLens only resolves references within the same document, so files and URLs cannot be followed. Inline the referenced content or bundle the spec before loading it.`,
    path: path || '$',
  }
}

/* -------------------------------------------------------------------------- */
/* Swagger 2.0 -> OpenAPI 3.x conversion                                       */
/* -------------------------------------------------------------------------- */

/**
 * Load `swagger2openapi` lazily. It is the preferred converter but depends on
 * Node built-ins (`fs`, `path`, `http`) that do not exist in the browser, so a
 * failure to load it is expected there and handled by the fallback below.
 */
async function loadSwagger2OpenApi(): Promise<ConvertFn | undefined> {
  try {
    const loaded = (await import('swagger2openapi')) as unknown
    if (!isObject(loaded)) return undefined
    const direct = loaded.convertObj
    if (typeof direct === 'function') return direct as ConvertFn
    const fallback = loaded.default
    if (typeof fallback === 'function') return fallback as ConvertFn
    if (isObject(fallback) && typeof fallback.convertObj === 'function') {
      return fallback.convertObj as ConvertFn
    }
    return undefined
  } catch {
    return undefined
  }
}

async function convertSwagger2(
  doc: UnknownObject,
): Promise<
  { ok: true; doc: UnknownObject } | { ok: false; error: ParseError }
> {
  const convertObj = await loadSwagger2OpenApi()

  if (convertObj) {
    try {
      const result = await convertObj(doc, {
        patch: true,
        warnOnly: true,
        // We reject external refs before this point, so never fetch anything.
        resolve: false,
      })
      const openapi = isObject(result) ? result.openapi : undefined
      if (!isObject(openapi)) {
        return {
          ok: false,
          error: {
            message:
              'The Swagger 2.0 converter did not return a valid document.',
            path: '$',
          },
        }
      }
      return { ok: true, doc: openapi }
    } catch (cause) {
      return {
        ok: false,
        error: {
          message: `Could not convert this Swagger 2.0 document to OpenAPI 3.0: ${messageOf(cause)}`,
          path: '$',
        },
      }
    }
  }

  // Browser-safe fallback: the parser ships its own 2.0 -> 3.0 upgrader.
  try {
    const converted = upgradeFromTwoToThree(doc)
    if (!isObject(converted)) {
      return {
        ok: false,
        error: {
          message: 'The Swagger 2.0 converter did not return a valid document.',
          path: '$',
        },
      }
    }
    return { ok: true, doc: converted }
  } catch (cause) {
    return {
      ok: false,
      error: {
        message: `Could not convert this Swagger 2.0 document to OpenAPI 3.0: ${messageOf(cause)}`,
        path: '$',
      },
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Validation + reference resolution                                           */
/* -------------------------------------------------------------------------- */

async function validateDocument(
  doc: UnknownObject,
  onProgress?: ProgressReporter,
): Promise<{ ok: true } | { ok: false; errors: ParseError[] }> {
  const errors: ParseError[] = []

  reportProgress(
    onProgress,
    'validate',
    0.62,
    'Checking the OpenAPI structure…',
  )

  try {
    const result = await validateOpenApi(doc)
    if (!result.valid && Array.isArray(result.errors)) {
      for (const error of result.errors) {
        errors.push({ message: error.message, path: toPointer(error.path) })
      }
    }
  } catch (cause) {
    return {
      ok: false,
      errors: [
        {
          message: `Could not validate the document: ${messageOf(cause)}`,
          path: '$',
        },
      ],
    }
  }

  // Explicitly resolve every internal reference. The parser leaves `$ref`
  // nodes in place (it does not inline them), which keeps circular references
  // safe: they are reported as errors if broken and otherwise left untouched.
  reportProgress(onProgress, 'refs', 0.76, 'Resolving internal references…')
  try {
    const resolved = await dereference(doc)
    if (Array.isArray(resolved.errors)) {
      for (const error of resolved.errors) {
        errors.push({ message: error.message, path: toPointer(error.path) })
      }
    }
  } catch {
    // A thrown error here should never mask a useful validation result. If the
    // resolver cannot traverse a pathological document, the validator above
    // has already reported the concrete broken reference (if any).
  }

  const deduped = dedupeErrors(errors)
  return deduped.length > 0 ? { ok: false, errors: deduped } : { ok: true }
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Parse, validate and normalize an OpenAPI/Swagger document.
 *
 * - JSON and YAML are both supported (JSON is detected by its leading `{`/`[`).
 * - Swagger 2.0 is converted to OpenAPI 3.0 with `swagger2openapi`.
 * - Internal `$ref`s are resolved for validation. They are intentionally *not*
 *   inlined into the returned document, so callers can keep building a graph
 *   by schema name (and circular references stay safe).
 * - Any `$ref` pointing outside the document (a file path or URL) is reported
 *   as a clear, unsupported-feature error rather than fetched.
 */
export async function parseSpec(
  rawText: string,
  onProgress?: (progress: ParseProgress) => void,
): Promise<ParsedSpec> {
  reportProgress(onProgress, 'reading', 0.02, 'Reading the document…')

  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return fail([
      {
        message:
          'The document is empty. Provide an OpenAPI or Swagger spec as JSON or YAML.',
        path: '$',
      },
    ])
  }

  const format = detectFormat(rawText)
  reportProgress(
    onProgress,
    'parsing',
    0.08,
    `Parsing ${format.toUpperCase()}…`,
  )
  const parsed = parseDocument(rawText, format)
  if (!parsed.ok) return fail([parsed.error])
  reportProgress(onProgress, 'parsing', 0.2, `${format.toUpperCase()} parsed.`)

  if (!isObject(parsed.value)) {
    return fail([
      {
        message: `The document root must be an object (a JSON object or YAML mapping), but found ${describe(parsed.value)}.`,
        path: '$',
      },
    ])
  }

  const source = parsed.value

  // Reject external references before conversion so no network/file access is
  // ever attempted and so the limitation is reported in the user's terms.
  const externalBefore = findExternalRefs(source)
  if (externalBefore.length > 0) {
    return fail(externalBefore.map(externalRefError))
  }

  const detected = detectVersion(source)
  if (!detected.ok) return fail([detected.error])
  reportProgress(
    onProgress,
    'version',
    0.32,
    `Detected ${detected.source === '2.0' ? 'Swagger' : 'OpenAPI'} ${detected.source}.`,
  )

  let doc: UnknownObject
  let normalizedVersion: OpenApiVersion

  if (detected.source === '2.0') {
    const sourceErrors = validateRequiredFields(source, detected.source)
    if (sourceErrors.length > 0) return fail(sourceErrors)

    reportProgress(
      onProgress,
      'convert',
      0.4,
      'Converting Swagger 2.0 to OpenAPI 3.0…',
    )
    const converted = await convertSwagger2(source)
    if (!converted.ok) return fail([converted.error])
    doc = converted.doc
    normalizedVersion = '3.0'
    reportProgress(onProgress, 'convert', 0.55, 'Conversion complete.')
  } else {
    doc = source
    normalizedVersion = detected.target
  }

  // Re-check required fields on the normalized document. (A Swagger 2.0 doc is
  // checked again after conversion because conversion can drop broken fields.)
  const requiredErrors = validateRequiredFields(doc, normalizedVersion)
  if (requiredErrors.length > 0) return fail(requiredErrors)

  const externalAfter = findExternalRefs(doc)
  if (externalAfter.length > 0) {
    return fail(externalAfter.map(externalRefError))
  }

  const validation = await validateDocument(doc, onProgress)
  if (!validation.ok) return fail(validation.errors)

  reportProgress(onProgress, 'done', 1, 'Spec parsed and validated.')

  return {
    ok: true,
    spec: doc as OpenApiDocument,
    version: normalizedVersion,
    sourceVersion: detected.source,
    format,
  }
}
