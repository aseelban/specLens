import { describe, expect, it } from 'vitest'
import petstore from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from './buildModel.ts'
import {
  generateCode,
  generateSchemaTypes,
  resolveServerUrl,
} from './codegen.ts'
import type { ApiModel } from './model.ts'
import { parseSpec } from './parse.ts'

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const model = await loadModel(petstore)

function endpoint(id: string) {
  const found = model.endpoints.find((item) => item.operationId === id)
  if (!found) throw new Error(`Endpoint ${id} missing`)
  return found
}

const listPets = endpoint('listPets')
const getPet = endpoint('getPet')
const createPet = endpoint('createPet')

describe('generateSchemaTypes', () => {
  it('emits named types for the endpoint and its dependencies', () => {
    const types = generateSchemaTypes(model, listPets)

    expect(types).toContain('export type Pet =')
    expect(types).toContain('export type PetStatus =')
    expect(types).toContain('status?: PetStatus')
  })

  it('renames schemas that would shadow global types', () => {
    const types = generateSchemaTypes(model, listPets)

    expect(types).toContain('export type ErrorSchema =')
    expect(types).not.toContain('export type Error =')
  })
})

describe('fetch snippets', () => {
  it('fills path, query, and header placeholders', () => {
    const snippet = generateCode(model, listPets, 'fetch')

    expect(snippet.code).toContain(
      `const baseUrl = "https://petstore.swagger.io/v2"`,
    )
    expect(snippet.code).toContain('const query = new URLSearchParams({')
    expect(snippet.code).toContain('"limit":')
    expect(snippet.code).toContain('"X-Request-Id":')
    expect(snippet.code).toContain("method: 'GET'")
    expect(snippet.code).toContain('as Array<Pet>')
    expect(snippet.text.startsWith('export type ')).toBe(true)
  })

  it('includes path params for /pets/{petId}', () => {
    const snippet = generateCode(model, getPet, 'fetch')

    expect(snippet.code).toContain('const petId =')
    expect(snippet.code).toContain('encodeURIComponent(petId)')
  })

  it('fills a typed request body from the schema', () => {
    const snippet = generateCode(model, createPet, 'fetch')

    expect(snippet.code).toContain("method: 'POST'")
    expect(snippet.code).toContain('const body: Pet =')
    expect(snippet.code).toContain('"Content-Type": "application/json"')
    expect(snippet.code).toContain('body: JSON.stringify(body)')
  })

  it('does not parse a JSON body for 204 responses', () => {
    const snippet = generateCode(model, endpoint('deletePet'), 'fetch')

    expect(snippet.code).toContain('// This response has no body.')
    expect(snippet.code).not.toContain('response.json()')
  })
})

describe('axios snippets', () => {
  it('uses the typed axios helper and configuration', () => {
    const snippet = generateCode(model, getPet, 'axios')

    expect(snippet.code).toContain("import axios from 'axios'")
    expect(snippet.code).toContain('axios.get<Pet>(url')
    expect(snippet.code).toContain('encodeURIComponent(petId)')
    expect(snippet.code).toContain('headers')
  })
})

describe('React Query snippets', () => {
  it('generates a typed useQuery hook for GET endpoints', () => {
    const snippet = generateCode(model, listPets, 'react-query')

    expect(snippet.code).toContain(
      "import { useQuery } from '@tanstack/react-query'",
    )
    expect(snippet.code).toContain('export function useListPets()')
    expect(snippet.code).toContain('useQuery<Array<Pet>>')
    expect(snippet.code).toContain('queryKey: ["listPets"]')
    expect(snippet.types).toContain('export type Pet =')
  })

  it('generates a typed useMutation hook with a variables type', () => {
    const snippet = generateCode(model, createPet, 'react-query')

    expect(snippet.code).toContain(
      "import { useMutation } from '@tanstack/react-query'",
    )
    expect(snippet.code).toContain('type CreatePetVariables = { body: Pet }')
    expect(snippet.code).toContain(
      'useMutation<Pet, Error, CreatePetVariables>',
    )
    expect(snippet.code).toContain('mutationFn: async ({ body })')
  })

  it('handles 204 mutations without returning JSON', () => {
    const snippet = generateCode(model, endpoint('deletePet'), 'react-query')

    expect(snippet.code).toContain(
      'useMutation<unknown, Error, DeletePetVariables>',
    )
    expect(snippet.code).toContain('return undefined')
    expect(snippet.code).not.toContain('response.json()')
  })

  it('is deterministic', () => {
    const first = generateCode(model, createPet, 'react-query')
    const second = generateCode(model, createPet, 'react-query')

    expect(second.text).toEqual(first.text)
  })
})

describe('resolveServerUrl', () => {
  it('uses the first server and fills variables with defaults', () => {
    expect(resolveServerUrl(model)).toBe('https://petstore.swagger.io/v2')

    expect(
      resolveServerUrl({
        ...model,
        servers: [
          {
            url: 'https://{region}.example.com/v1',
            variables: { region: { default: 'eu' } },
          },
        ],
      }),
    ).toBe('https://eu.example.com/v1')
  })
})
