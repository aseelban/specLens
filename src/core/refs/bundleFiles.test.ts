import { describe, expect, it, vi } from 'vitest'
import { buildModel } from '../buildModel.ts'
import { resolveSpecInput } from '../import/loadSpec.ts'
import { parseSpec } from '../parse.ts'
import { createRemoteLoader } from './remoteFetch.ts'
import {
  BUNDLE_LIMITS,
  bundleSpecFiles,
  normalizePath,
  type BundleResult,
} from './bundleFiles.ts'

const MAIN = `openapi: 3.0.3
info:
  title: Multi-file API
  version: 1.0.0
paths:
  /pets:
    get:
      summary: List pets
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: './schemas/pet.yaml'
`

const PET = `type: object
required: [id]
properties:
  id:
    type: string
  owner:
    $ref: '../shared/owner.yaml#/Owner'
`

const OWNER = `Owner:
  type: object
  properties:
    name:
      type: string
    pets:
      type: array
      items:
        $ref: '../schemas/pet.yaml'
`

async function bundledRaw(result: Promise<BundleResult>): Promise<string> {
  const value = await result
  if (!value.ok) throw new Error(value.errors.map((e) => e.message).join(' | '))
  return value.raw
}

function fakeRemote(documents: Record<string, string>) {
  const requested: string[] = []
  const loader = async (url: string) => {
    requested.push(url)
    const text = documents[url]
    if (text === undefined)
      throw new Error(`Fetching "${url}" failed with HTTP 404.`)
    return text
  }
  return { loader, requested }
}

describe('normalizePath', () => {
  it('resolves dots, backslashes, and duplicate slashes', () => {
    expect(normalizePath('api\\v1//./x/../openapi.yaml')).toBe(
      'api/v1/openapi.yaml',
    )
  })

  it('keeps absolute URLs intact', () => {
    expect(normalizePath('https://example.com//a/b.yaml')).toBe(
      'https://example.com//a/b.yaml',
    )
  })
})

describe('bundleSpecFiles', () => {
  it('resolves relative references across folders and produces a parseable spec', async () => {
    const raw = await bundledRaw(
      bundleSpecFiles([
        { path: 'api/openapi.yaml', text: MAIN },
        { path: 'api/schemas/pet.yaml', text: PET },
        { path: 'api/shared/owner.yaml', text: OWNER },
      ]),
    )

    const parsed = await parseSpec(raw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    const model = buildModel(parsed.spec)

    expect(model.endpoints.map((endpoint) => endpoint.path)).toEqual(['/pets'])
    const paths = parsed.spec.paths as unknown as Record<
      string,
      {
        get: {
          responses: Record<
            string,
            { content: Record<string, { schema: { items: { $ref: string } } }> }
          >
        }
      }
    >
    const schema =
      paths['/pets']!.get.responses['200']!.content['application/json']!.schema
    expect(schema.items.$ref).toBeUndefined()
    expect(JSON.stringify(parsed.spec)).toContain('"owner"')
  })

  it('returns documents without external references unchanged', async () => {
    const text =
      'openapi: 3.0.3\ninfo: { title: Plain, version: "1" }\npaths: {}\n'
    const result = await bundleSpecFiles([{ path: 'plain.yaml', text }])
    expect(result).toEqual({ ok: true, raw: text })
  })

  it('handles circular references between files without looping', async () => {
    const result = await bundleSpecFiles([
      { path: 'openapi.yaml', text: MAIN },
      { path: 'schemas/pet.yaml', text: PET },
      { path: 'shared/owner.yaml', text: OWNER },
    ])
    expect(result.ok).toBe(true)
    const root = JSON.parse(
      await bundledRaw(Promise.resolve(result)),
    ) as Record<string, unknown>
    const bundled = root['x-speclens-files'] as Record<string, unknown>

    // pet -> owner -> pet is a cycle; each file is stored exactly once.
    expect(Object.keys(bundled)).toHaveLength(1)
    expect(JSON.stringify(root)).toContain('#/x-speclens-files/0')
  })

  it('loads a file referenced from several places only once', async () => {
    const shared = `Shared:\n  type: string\n`
    const main = `openapi: 3.0.3
info: { title: T, version: '1' }
paths:
  /a:
    get:
      responses:
        '200':
          description: a
          content:
            application/json:
              schema: { $ref: './shared.yaml#/Shared' }
  /b:
    get:
      responses:
        '200':
          description: b
          content:
            application/json:
              schema: { $ref: './shared.yaml#/Shared' }
`
    const root = JSON.parse(
      await bundledRaw(
        bundleSpecFiles([
          { path: 'openapi.yaml', text: main },
          { path: 'shared.yaml', text: shared },
        ]),
      ),
    ) as Record<string, unknown>

    const paths = root.paths as Record<
      string,
      {
        get: {
          responses: Record<
            string,
            { content: Record<string, { schema: unknown }> }
          >
        }
      }
    >
    expect(
      paths['/a']!.get.responses['200']!.content['application/json']!.schema,
    ).toEqual({ type: 'string' })
    expect(
      paths['/b']!.get.responses['200']!.content['application/json']!.schema,
    ).toEqual({ type: 'string' })
    expect(root['x-speclens-files']).toBeUndefined()
  })

  it('keeps internal references inside a referenced file local to that file', async () => {
    const defs = `Thing:
  type: object
  properties:
    child:
      $ref: '#/Child'
Child:
  type: string
`
    const main = MAIN.replace(
      "$ref: './schemas/pet.yaml'",
      "$ref: './defs.yaml#/Thing'",
    )
    const root = JSON.parse(
      await bundledRaw(
        bundleSpecFiles([
          { path: 'openapi.yaml', text: main },
          { path: 'defs.yaml', text: defs },
        ]),
      ),
    ) as Record<string, unknown>

    expect(JSON.stringify(root)).toContain('"child":{"type":"string"}')
    expect(JSON.stringify(root)).not.toContain('"$ref":"#/Child"')
  })

  it('reports unresolved references as unresolved with the expected path', async () => {
    const missing = await bundleSpecFiles([
      { path: 'openapi.yaml', text: MAIN },
      { path: 'other.yaml', text: 'x: 1' },
    ])
    expect(missing.ok).toBe(false)
    if (missing.ok) return
    expect(missing.errors[0]!.kind).toBe('unresolved')
    expect(missing.errors[0]!.message).toContain(
      'Unresolved $ref "./schemas/pet.yaml"',
    )
    expect(missing.errors[0]!.message).toContain('schemas/pet.yaml')
  })

  it('requires exactly one main spec', async () => {
    const none = await bundleSpecFiles([
      { path: 'a.yaml', text: 'a: 1' },
      { path: 'b.yaml', text: 'b: 2' },
    ])
    expect(none.ok).toBe(false)
    expect(!none.ok && none.errors[0]!.message).toContain(
      'None of the uploaded files',
    )

    const two = await bundleSpecFiles([
      { path: 'a.yaml', text: MAIN },
      { path: 'b.yaml', text: MAIN },
    ])
    expect(two.ok).toBe(false)
    expect(!two.ok && two.errors[0]!.message).toContain(
      'Several uploaded files',
    )
  })

  it('reports a referenced file that is not valid YAML or JSON', async () => {
    const result = await bundleSpecFiles([
      { path: 'openapi.yaml', text: MAIN },
      { path: 'schemas/pet.yaml', text: 'type: [unclosed' },
    ])
    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors[0]!.message).toContain(
      'Could not parse "schemas/pet.yaml"',
    )
  })

  it('enforces the file-count limit', async () => {
    const files = Array.from(
      { length: BUNDLE_LIMITS.maxFiles + 1 },
      (_, index) => ({
        path: `f${index}.yaml`,
        text: 'a: 1',
      }),
    )
    const result = await bundleSpecFiles(files)
    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors[0]!.message).toContain('Too many files')
  })

  it('bundles a large multi-file spec (120 referenced schema files)', async () => {
    const paths: Record<string, unknown> = {}
    const files: Array<{ path: string; text: string }> = []
    for (let index = 0; index < 120; index += 1) {
      paths[`/items/${index}`] = {
        get: {
          summary: `Item ${index}`,
          responses: {
            '200': {
              description: 'ok',
              content: {
                'application/json': {
                  schema: { $ref: `./schemas/item${index}.yaml` },
                },
              },
            },
          },
        },
      }
      files.push({
        path: `schemas/item${index}.yaml`,
        text:
          index < 119
            ? `type: object\nproperties:\n  id:\n    type: string\n  next:\n    $ref: './item${index + 1}.yaml'\n`
            : 'type: object\nproperties:\n  id:\n    type: string\n',
      })
    }
    const main = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Large', version: '1' },
      paths,
    })
    const raw = await bundledRaw(
      bundleSpecFiles([{ path: 'openapi.yaml', text: main }, ...files]),
    )
    const parsed = await parseSpec(raw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(buildModel(parsed.spec).endpoints).toHaveLength(120)
  })
})

describe('remote references', () => {
  const REMOTE_MAIN = `openapi: 3.0.3
info: { title: Remote, version: '1' }
paths:
  /pets:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: './schemas/pet.yaml' }
`

  it('resolves relative references against the URL the spec was fetched from', async () => {
    const remote = fakeRemote({
      'https://api.example.com/v2/schemas/pet.yaml':
        'type: object\nproperties:\n  id: { type: string }\n',
    })
    const result = await bundleSpecFiles(
      [{ path: 'https://api.example.com/v2/openapi.yaml', text: REMOTE_MAIN }],
      { fetchRemote: remote.loader },
    )
    expect(remote.requested).toEqual([
      'https://api.example.com/v2/schemas/pet.yaml',
    ])
    expect(await bundledRaw(Promise.resolve(result))).toContain(
      '"id":{"type":"string"}',
    )
  })

  it('fetches each remote target once even when referenced repeatedly', async () => {
    const main = REMOTE_MAIN.replace(
      '/pets:',
      "/a:\n    get:\n      responses: { '200': { description: a, content: { application/json: { schema: { $ref: 'https://example.com/s.yaml' } } } } }\n  /pets:",
    ).replace(
      "$ref: './schemas/pet.yaml'",
      "$ref: 'https://example.com/s.yaml'",
    )
    const remote = fakeRemote({
      'https://example.com/s.yaml': 'type: string\n',
    })
    await bundleSpecFiles([{ path: 'openapi.yaml', text: main }], {
      fetchRemote: remote.loader,
    })
    expect(remote.requested).toEqual(['https://example.com/s.yaml'])
  })

  it('reports a failed fetch as unresolved', async () => {
    const remote = fakeRemote({})
    const result = await bundleSpecFiles(
      [{ path: 'https://api.example.com/openapi.yaml', text: REMOTE_MAIN }],
      { fetchRemote: remote.loader },
    )
    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors[0]!.kind).toBe('unresolved')
  })

  it('reports remote references as unsupported when fetching is not available', async () => {
    const main = REMOTE_MAIN.replace(
      "'./schemas/pet.yaml'",
      "'https://example.com/pet.yaml'",
    )
    const result = await bundleSpecFiles([{ path: 'openapi.yaml', text: main }])
    expect(result.ok).toBe(false)
    expect(!result.ok && result.errors[0]!.kind).toBe('unsupported')
  })

  it('refuses private-network targets without fetching them', async () => {
    const main = REMOTE_MAIN.replace(
      "'./schemas/pet.yaml'",
      "'http://192.168.1.10/pet.yaml'",
    )
    const fetch = vi.fn()
    const result = await bundleSpecFiles(
      [{ path: 'openapi.yaml', text: main }],
      {
        fetchRemote: createRemoteLoader({
          fetch: fetch as unknown as typeof globalThis.fetch,
        }),
      },
    )
    expect(fetch).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
  })
})

describe('resolveSpecInput', () => {
  it('passes a single self-contained document through untouched', async () => {
    const text =
      'openapi: 3.0.3\ninfo: { title: Plain, version: "1" }\npaths: {}\n'
    expect(await resolveSpecInput(text)).toEqual({ ok: true, raw: text })
  })

  it('explains what to upload when a single file references other files', async () => {
    const result = await resolveSpecInput(MAIN)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]!.message).toContain(
      'Upload that file together with the main spec',
    )
  })
})
