/**
 * Read a ZIP archive of spec files, keeping its folder structure, so that
 * relative references between files resolve exactly as they do on disk.
 */

import { unzipSync, type UnzipFileInfo } from 'fflate'
import type { ParseError } from '../parse.ts'
import { normalizePath, type SpecFileInput } from './bundleFiles.ts'

export const ARCHIVE_LIMITS = {
  maxEntries: 500,
  maxUncompressedBytes: 50_000_000,
  maxCompressionRatio: 100,
} as const

const SPEC_FILE = /\.(json|ya?ml)$/i

export type ArchiveResult =
  { ok: true; files: SpecFileInput[] } | { ok: false; errors: ParseError[] }

function fail(message: string): ArchiveResult {
  return { ok: false, errors: [{ message, path: '$', kind: 'invalid' }] }
}

/** Returns the normalized path, or null when the entry would escape the archive root. */
export function safeEntryPath(name: string): string | null {
  const slashed = name.replace(/\\/g, '/')
  if (
    slashed.startsWith('/') ||
    /^[a-zA-Z]:/.test(slashed) ||
    slashed.includes('\0')
  ) {
    return null
  }
  if (slashed.split('/').some((segment) => segment === '..')) return null
  const path = normalizePath(slashed)
  return path === '' ? null : path
}

export function readSpecArchive(bytes: Uint8Array): ArchiveResult {
  const problems: string[] = []
  let entries = 0
  let uncompressed = 0

  let unzipped: Record<string, Uint8Array>
  try {
    unzipped = unzipSync(bytes, {
      filter: (file: UnzipFileInfo) => {
        if (file.name.endsWith('/') || file.name.startsWith('__MACOSX/'))
          return false
        if (!SPEC_FILE.test(file.name)) return false

        const path = safeEntryPath(file.name)
        if (path === null) {
          problems.push(`"${file.name}" has an unsafe path`)
          return false
        }
        entries += 1
        uncompressed += file.originalSize
        if (entries > ARCHIVE_LIMITS.maxEntries) {
          problems.push(
            `the archive has more than ${ARCHIVE_LIMITS.maxEntries} spec files`,
          )
          return false
        }
        if (uncompressed > ARCHIVE_LIMITS.maxUncompressedBytes) {
          problems.push(
            'the spec files inside the archive are too large to load in the browser',
          )
          return false
        }
        if (
          file.size > 0 &&
          file.originalSize / file.size > ARCHIVE_LIMITS.maxCompressionRatio
        ) {
          problems.push(
            `"${file.name}" compresses too much to be a normal spec file`,
          )
          return false
        }
        return true
      },
    })
  } catch {
    return fail(
      'This ZIP archive could not be read. Check that it is not corrupted or encrypted.',
    )
  }

  if (problems.length > 0) {
    return fail(`The archive was rejected: ${problems.join('; ')}.`)
  }

  const decoder = new TextDecoder('utf-8')
  const files: SpecFileInput[] = Object.entries(unzipped).map(
    ([name, data]) => ({
      path: safeEntryPath(name) ?? name,
      text: decoder.decode(data),
    }),
  )
  if (files.length === 0) {
    return fail('The ZIP archive contains no .json, .yaml, or .yml files.')
  }
  return { ok: true, files }
}
