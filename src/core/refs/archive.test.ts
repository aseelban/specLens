import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildModel } from '../buildModel.ts'
import { resolveSpecInput } from '../import/loadSpec.ts'
import { parseSpec } from '../parse.ts'
import { readSpecArchive, safeEntryPath } from './archive.ts'

const MAIN = `openapi: 3.0.3
info: { title: Zipped, version: '1' }
paths:
  /pets:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '../schemas/pet.yaml' }
`

const PET = `type: object
properties:
  id: { type: string }
`

describe('safeEntryPath', () => {
  it('rejects entries that escape the archive root', () => {
    expect(safeEntryPath('../evil.yaml')).toBeNull()
    expect(safeEntryPath('/etc/passwd.yaml')).toBeNull()
    expect(safeEntryPath('C:/x.yaml')).toBeNull()
    expect(safeEntryPath('api/../../x.yaml')).toBeNull()
  })

  it('normalizes safe entries', () => {
    expect(safeEntryPath('./api\\openapi.yaml')).toBe('api/openapi.yaml')
  })
})

describe('readSpecArchive', () => {
  it('keeps the folder structure of spec files and skips other entries', () => {
    const zip = zipSync({
      'api/openapi.yaml': strToU8(MAIN),
      'api/schemas/pet.yaml': strToU8(PET),
      'api/readme.md': strToU8('# docs'),
      '__MACOSX/._openapi.yaml': strToU8('metadata'),
    })
    const result = readSpecArchive(zip)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.files.map((file) => file.path).sort()).toEqual([
      'api/openapi.yaml',
      'api/schemas/pet.yaml',
    ])
  })

  it('rejects an archive with a path traversal entry', () => {
    const zip = zipSync({ '../outside.yaml': strToU8('a: 1') })
    const result = readSpecArchive(zip)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.message).toContain('unsafe path')
  })

  it('rejects bytes that are not a ZIP archive', () => {
    const result = readSpecArchive(new Uint8Array([1, 2, 3, 4]))
    expect(result.ok).toBe(false)
  })

  it('rejects an archive without any spec files', () => {
    const result = readSpecArchive(zipSync({ 'notes.txt': strToU8('hello') }))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.message).toContain(
      'no .json, .yaml, or .yml files',
    )
  })

  it('imports a zipped multi-file spec end to end', async () => {
    const zip = zipSync({
      'api/openapi.yaml': strToU8(MAIN),
      'schemas/pet.yaml': strToU8(PET),
    })
    const resolved = await resolveSpecInput({ archive: zip })
    expect(resolved.ok).toBe(true)
    if (!resolved.ok) return
    const parsed = await parseSpec(resolved.raw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(
      buildModel(parsed.spec).endpoints.map((endpoint) => endpoint.path),
    ).toEqual(['/pets'])
  })
})
