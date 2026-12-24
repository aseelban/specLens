/**
 * Resolve external `$ref`s (relative files and remote http/https URLs) into one
 * self-contained document, the way standard bundlers do.
 *
 * Referenced content is inlined in place, so references are valid even where
 * OpenAPI itself does not allow `$ref` (for example a tag description or a whole
 * operation). Only circular references stay as pointers into the root key
 * `x-speclens-files`, which keeps recursion finite. Each target is expanded
 * once and reused.
 *
 * Documents without external references come back byte-for-byte unchanged.
 */

import { load as loadYaml, YAMLException } from 'js-yaml'
import type { ParseError, ParseErrorKind } from '../parse.ts'
import { REMOTE_LIMITS, type RemoteLoader } from './remoteFetch.ts'

export type SpecFileInput = {
  /** Path relative to the upload root (e.g. `api/openapi.yaml`), or an absolute http(s) URL. */
  path: string
  text: string
}

export const BUNDLE_LIMITS = {
  maxFiles: 200,
  maxTotalChars: 25_000_000,
  maxDepth: 1_000,
} as const

export const BUNDLE_ROOT_KEY = 'x-speclens-files'

export type BundleResult =
  { ok: true; raw: string } | { ok: false; errors: ParseError[] }

export type BundleOptions = {
  /** Loads remote (http/https) references. Without it, remote references are reported as unsupported. */
  fetchRemote?: RemoteLoader
}

type Doc = Record<string, unknown>

/** Reports at most this many problems; the rest are summarized as a count. */
const MAX_REPORTED_ERRORS = 25
const FETCH_CONCURRENCY = REMOTE_LIMITS.concurrency

const REMOTE = /^https?:\/\//i
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:/i

function isRemoteKey(key: string): boolean {
  return REMOTE.test(key)
}

/** Normalize `a\b/./c/../d.yaml` to `a/d.yaml`. Remote URLs are kept as they are. */
export function normalizePath(path: string): string {
  if (isRemoteKey(path)) return path
  const parts: string[] = []
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

function dirOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function isObject(value: unknown): value is Doc {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMainSpec(value: unknown): value is Doc {
  return isObject(value) && ('openapi' in value || 'swagger' in value)
}

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

function fail(message: string, kind: ParseErrorKind = 'invalid'): BundleResult {
  return { ok: false, errors: [{ message, path: '$', kind }] }
}

/** The JSON Pointer fragment of a reference, or '' for the whole document. */
function fragmentOf(ref: string): string {
  const hash = ref.indexOf('#')
  return hash < 0 ? '' : ref.slice(hash + 1)
}

/** Value at a JSON Pointer fragment inside a parsed document. */
function pointerValue(
  doc: unknown,
  fragment: string,
): { found: true; value: unknown } | { found: false } {
  if (fragment === '' || fragment === '/') return { found: true, value: doc }
  if (!fragment.startsWith('/')) return { found: false }
  let current: unknown = doc
  for (const raw of fragment.slice(1).split('/')) {
    const segment = decodePart(raw).replace(/~1/g, '/').replace(/~0/g, '~')
    if (typeof current !== 'object' || current === null) return { found: false }
    if (!Object.prototype.hasOwnProperty.call(current, segment))
      return { found: false }
    current = (current as Record<string, unknown>)[segment]
  }
  return { found: true, value: current }
}

/**
 * Target file key for a `$ref` seen in document `baseKey`, or null when the
 * reference cannot be formed (for example a malformed URL).
 */
function targetKeyFor(baseKey: string, ref: string): string | null {
  const hash = ref.indexOf('#')
  const pathPart = decodePart(hash < 0 ? ref : ref.slice(0, hash))

  if (isRemoteKey(pathPart)) return normalizePath(pathPart)
  if (ANY_SCHEME.test(pathPart)) return null

  if (isRemoteKey(baseKey)) {
    try {
      return new URL(pathPart, baseKey).href
    } catch {
      return null
    }
  }
  const dir = dirOf(baseKey)
  return normalizePath(dir ? `${dir}/${pathPart}` : pathPart)
}

/** External reference strings (not starting with `#`) in a document. */
function collectExternalRefs(root: unknown): string[] {
  const refs: string[] = []
  const visited = new WeakSet<object>()
  const stack: Array<{ node: unknown; depth: number }> = [
    { node: root, depth: 0 },
  ]
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!
    if (typeof node !== 'object' || node === null || visited.has(node)) continue
    if (depth > BUNDLE_LIMITS.maxDepth) continue
    visited.add(node)
    if (!Array.isArray(node)) {
      const ref = (node as Doc).$ref
      if (typeof ref === 'string' && !ref.startsWith('#')) refs.push(ref)
    }
    for (const value of Object.values(node)) {
      stack.push({ node: value, depth: depth + 1 })
    }
  }
  return refs
}

/** Quick check so documents without external refs skip the full bundling pass. */
export function hasExternalRefs(text: string): boolean {
  return /\$ref["']?\s*:\s*["']?(?!#)[^\s"']/.test(text)
}

async function mapWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (next < items.length) {
        const item = items[next]!
        next += 1
        await task(item)
      }
    },
  )
  await Promise.all(workers)
}

export async function bundleSpecFiles(
  files: SpecFileInput[],
  options: BundleOptions = {},
): Promise<BundleResult> {
  if (files.length > BUNDLE_LIMITS.maxFiles) {
    return fail(
      `Too many files (${files.length}). Upload at most ${BUNDLE_LIMITS.maxFiles} files at once.`,
    )
  }
  const totalChars = files.reduce((sum, file) => sum + file.text.length, 0)
  if (totalChars > BUNDLE_LIMITS.maxTotalChars) {
    return fail(
      'The uploaded files are too large to combine in the browser. Split the specification or remove unused files.',
    )
  }

  const texts = new Map<string, string>()
  for (const file of files) {
    const key = normalizePath(file.path)
    if (!texts.has(key)) texts.set(key, file.text)
  }

  const docs = new Map<string, unknown>()
  const parseFailures = new Map<string, string>()
  const mains: string[] = []
  for (const [key, text] of texts) {
    try {
      const doc = loadYaml(text)
      docs.set(key, doc)
      if (isMainSpec(doc)) mains.push(key)
    } catch (cause) {
      parseFailures.set(
        key,
        cause instanceof YAMLException ? cause.message : String(cause),
      )
    }
  }

  if (mains.length === 0) {
    return fail(
      'None of the uploaded files is an OpenAPI or Swagger document. Upload the main spec, which has a top-level "openapi" or "swagger" field, together with the files it references.',
    )
  }
  if (mains.length > 1) {
    return fail(
      `Several uploaded files look like main specs: ${mains.join(', ')}. Upload only one main spec with the files it references.`,
    )
  }

  const mainKey = mains[0]!
  const mainText = texts.get(mainKey) ?? ''
  if (!hasExternalRefs(mainText) && docs.size === 1) {
    return { ok: true, raw: mainText }
  }

  const errors: ParseError[] = []
  const failed = new Set<string>()
  const addError = (error: ParseError) => {
    errors.push(error)
  }

  // Flat uploads lose folder names, so a unique file with the same suffix also matches.
  function resolveLocal(target: string): string | null {
    if (texts.has(target)) return target
    const suffixMatches = [...texts.keys()].filter((path) =>
      path.endsWith(`/${target}`),
    )
    return suffixMatches.length === 1 ? suffixMatches[0]! : null
  }

  function resolveKey(baseKey: string, ref: string): string | null {
    const raw = targetKeyFor(baseKey, ref)
    if (raw === null) return null
    return isRemoteKey(raw) ? raw : resolveLocal(raw)
  }

  // Phase 1: load every reachable referenced document exactly once. Each
  // level of references is fetched in parallel batches.
  const loaded = new Set<string>([mainKey])
  let frontier: string[] = [mainKey]
  while (frontier.length > 0) {
    const remoteTargets: string[] = []
    const next: string[] = []
    for (const key of frontier) {
      const doc = docs.get(key)
      if (doc === undefined) continue
      for (const ref of collectExternalRefs(doc)) {
        const target = resolveKey(key, ref)
        if (target === null || loaded.has(target)) continue
        loaded.add(target)
        if (isRemoteKey(target)) remoteTargets.push(target)
        else if (docs.has(target)) next.push(target)
      }
    }

    if (!options.fetchRemote) {
      for (const target of remoteTargets) {
        failed.add(target)
        addError({
          message: `Remote reference "${target}" cannot be fetched here. Download the file and upload it with the main spec, or load the spec from its URL.`,
          path: '$',
          kind: 'unsupported',
        })
      }
    } else {
      const fetchRemote = options.fetchRemote
      await mapWithConcurrency(
        remoteTargets,
        FETCH_CONCURRENCY,
        async (target) => {
          try {
            const text = await fetchRemote(target)
            docs.set(target, loadYaml(text))
            next.push(target)
          } catch (cause) {
            failed.add(target)
            addError({
              message:
                cause instanceof YAMLException
                  ? `Could not parse "${target}": ${cause.message}.`
                  : cause instanceof Error
                    ? cause.message
                    : `Fetching "${target}" failed.`,
              path: '$',
              kind: 'unresolved',
            })
          }
        },
      )
    }
    frontier = next
  }

  // Phase 2: inline referenced content. A reference that would loop back into
  // content still being expanded stays a pointer into the bundled root.
  const ids = new Map<string, string>()
  const queue: string[] = []
  const bundled: Record<string, unknown> = {}
  const expanded = new Map<string, unknown>()

  function idFor(key: string): string {
    let id = ids.get(key)
    if (id === undefined) {
      id = String(ids.size)
      ids.set(key, id)
      queue.push(key)
    }
    return id
  }

  function pointerTo(key: string, fragment: string): string {
    return key === mainKey
      ? `#${fragment}`
      : `#/x-speclens-files/${idFor(key)}${fragment}`
  }

  function expand(
    node: unknown,
    fileKey: string,
    stack: Set<string>,
    pointer: string,
    depth: number,
  ): unknown {
    if (typeof node !== 'object' || node === null) return node
    if (depth > BUNDLE_LIMITS.maxDepth) {
      addError({
        message: `${fileKey} is nested more than ${BUNDLE_LIMITS.maxDepth} levels deep, which is too deep to resolve safely.`,
        path: pointer,
        kind: 'unsupported',
      })
      return node
    }

    if (Array.isArray(node)) {
      return node.map((item, index) =>
        expand(item, fileKey, stack, `${pointer}/${index}`, depth + 1),
      )
    }

    const record = node as Doc
    if (typeof record.$ref === 'string') {
      const ref = record.$ref
      const isInternal = ref.startsWith('#')
      // Internal references in the main document already resolve against its root.
      if (isInternal && fileKey === mainKey) return record

      const targetKey = isInternal ? fileKey : resolveKey(fileKey, ref)
      if (targetKey === null) {
        const raw = targetKeyFor(fileKey, ref)
        addError({
          message:
            raw === null
              ? `Invalid $ref "${ref}" in ${fileKey}. Use a relative file path or an absolute http(s) URL.`
              : `Unresolved $ref "${ref}" in ${fileKey}: no uploaded file matches "${raw}". Upload that file together with the main spec (or as a ZIP that keeps the same folder layout), or load the spec from a URL the browser can reach.`,
          path: pointer,
          kind: targetKeyFor(fileKey, ref) === null ? 'invalid' : 'unresolved',
        })
        return record
      }

      const fragment = fragmentOf(ref)
      const memoKey = `${targetKey}#${fragment}`
      if (stack.has(memoKey)) return { $ref: pointerTo(targetKey, fragment) }

      const memo = expanded.get(memoKey)
      if (memo !== undefined) return memo

      if (!docs.has(targetKey)) {
        if (!failed.has(targetKey)) {
          const reason = parseFailures.get(targetKey)
          addError({
            message: reason
              ? `Could not parse "${targetKey}": ${reason}.`
              : `Could not read "${targetKey}".`,
            path: pointer,
            kind: 'invalid',
          })
        }
        return record
      }

      const found = pointerValue(docs.get(targetKey), fragment)
      if (!found.found) {
        addError({
          message: `Unresolved $ref "${ref}" in ${fileKey}: "${fragment || '/'}" does not exist in "${targetKey}".`,
          path: pointer,
          kind: 'unresolved',
        })
        return record
      }

      stack.add(memoKey)
      const value = expand(found.value, targetKey, stack, pointer, depth + 1)
      stack.delete(memoKey)
      expanded.set(memoKey, value)
      return value
    }

    const out: Doc = {}
    for (const key of Object.keys(record)) {
      out[key] = expand(
        record[key],
        fileKey,
        stack,
        `${pointer}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`,
        depth + 1,
      )
    }
    return out
  }

  const expandedMain = expand(
    docs.get(mainKey),
    mainKey,
    new Set(),
    '#',
    0,
  ) as Doc

  while (queue.length > 0) {
    const key = queue.shift()!
    const doc = docs.get(key)
    if (doc === undefined) continue
    bundled[ids.get(key)!] = expand(
      doc,
      key,
      new Set([`${key}#`]),
      `#/x-speclens-files/${ids.get(key)}`,
      0,
    )
  }

  if (errors.length > 0) {
    const reported = errors.slice(0, MAX_REPORTED_ERRORS)
    if (errors.length > MAX_REPORTED_ERRORS) {
      reported.push({
        message: `${errors.length - MAX_REPORTED_ERRORS} more problems were found with references. Fix the ones above first.`,
        path: '$',
      })
    }
    return { ok: false, errors: reported }
  }

  const root: Doc =
    ids.size > 0
      ? { ...expandedMain, [BUNDLE_ROOT_KEY]: bundled }
      : expandedMain
  return { ok: true, raw: JSON.stringify(root) }
}
