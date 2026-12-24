/**
 * Import pipeline, step 1: turn whatever the user provided into one
 * self-contained document.
 *
 *   Upload (text | files | ZIP | URL) → Resolve references → (raw document)
 *
 * The next steps run in the same worker and are shared by every feature:
 *   Parse + detect version + validate (parseSpec) → Normalize (buildModel)
 * so the Explorer, Overview, Endpoint Details, Flowchart and AI all read the
 * same ApiModel.
 */

import type { ParseError } from '../parse.ts'
import { readSpecArchive } from '../refs/archive.ts'
import {
  bundleSpecFiles,
  hasExternalRefs,
  type SpecFileInput,
} from '../refs/bundleFiles.ts'
import type { RemoteLoader } from '../refs/remoteFetch.ts'

export type SpecInput = string | SpecFileInput[] | { archive: Uint8Array }

export type ResolvedSpec =
  { ok: true; raw: string } | { ok: false; errors: ParseError[] }

export type ResolveOptions = {
  fetchRemote?: RemoteLoader
}

export async function resolveSpecInput(
  input: SpecInput,
  options: ResolveOptions = {},
): Promise<ResolvedSpec> {
  if (typeof input === 'string') {
    if (!hasExternalRefs(input)) return { ok: true, raw: input }
    return bundleSpecFiles([{ path: 'main spec', text: input }], options)
  }

  if (Array.isArray(input)) {
    return bundleSpecFiles(input, options)
  }

  const archive = readSpecArchive(input.archive)
  if (!archive.ok) return archive
  return bundleSpecFiles(archive.files, options)
}
