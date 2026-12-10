import { describe, expect, it } from 'vitest'
import circularRefs from '../../tests/fixtures/circular-refs.yaml?raw'
import petstore2 from '../../tests/fixtures/petstore-2.0.yaml?raw'
import petstore3 from '../../tests/fixtures/petstore-3.0.yaml?raw'
import {
  buildModel,
  createModelHelpers,
  getEndpointsByTag,
  getEndpointSchemaNames,
  getEndpointSchemas,
  getSchema,
  getSchemaDependencies,
} from './buildModel.ts'
import type { ApiModel } from './model.ts'
import { parseSpec } from './parse.ts'

async function modelFrom(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join('; '))
  }
  return buildModel(result.spec)
}

function endpoint(model: ApiModel, id: string) {
  const found = model.endpoints.find((item) => item.id === id)
  if (!found) throw new Error(`Endpoint "${id}" was not found`)
  return found
}

describe('buildModel', () => {
  describe('OpenAPI 3.0 petstore', () => {
    it('builds info, servers, tags and security schemes', async () => {
      const model = await modelFrom(petstore3)

      expect(model.info.title).toBe('Swagger Petstore')
      expect(model.info.version).toBe('1.0.0')
      expect(model.info.description).toContain('OpenAPI 3.0')

      expect(model.servers).toHaveLength(1)
      expect(model.servers[0].url).toBe('https://petstore.swagger.io/v2')
      expect(model.servers[0].description).toBe('Production')

      expect(model.tags.map((tag) => tag.name)).toContain('pets')
      expect(model.tags.find((tag) => tag.name === 'pets')?.description).toBe(
        'Everything about pets',
      )

      expect(model.securitySchemes.api_key).toMatchObject({
        name: 'api_key',
        type: 'apiKey',
        in: 'header',
      })
      expect(model.securitySchemes.bearerAuth).toMatchObject({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      })
    })

    it('builds endpoints with parameters, request bodies and responses', async () => {
      const model = await modelFrom(petstore3)

      expect(model.endpoints.map((item) => item.id)).toEqual([
        'listPets',
        'createPet',
        'getPet',
        'deletePet',
      ])

      const listPets = endpoint(model, 'listPets')
      expect(listPets.method).toBe('get')
      expect(listPets.path).toBe('/pets')
      expect(listPets.tags).toEqual(['pets'])
      expect(listPets.summary).toBe('List pets')
      expect(listPets.deprecated).toBe(false)
      expect(listPets.security).toEqual([{ api_key: [] }])

      const query = listPets.parameters.find((param) => param.name === 'limit')
      expect(query).toMatchObject({
        in: 'query',
        required: false,
        type: 'integer',
      })
      const header = listPets.parameters.find(
        (param) => param.name === 'X-Request-Id',
      )
      expect(header?.in).toBe('header')

      // Array responses expose the item schema name.
      expect(listPets.responses['200'].schemaName).toBe('Pet')
      expect(listPets.responses['200'].contentTypes).toEqual([
        'application/json',
      ])
      expect(listPets.responses.default.schemaName).toBe('Error')

      const createPet = endpoint(model, 'createPet')
      expect(createPet.requestBody).toMatchObject({
        required: true,
        schemaName: 'Pet',
      })
      expect(createPet.requestBody?.contentTypes).toEqual(['application/json'])
      expect(createPet.responses['201'].schemaName).toBe('Pet')

      const getPet = endpoint(model, 'getPet')
      expect(getPet.deprecated).toBe(true)
      // Path-level parameter is inherited by the operation.
      expect(
        getPet.parameters.find((param) => param.name === 'petId'),
      ).toMatchObject({ in: 'path', required: true })

      const deletePet = endpoint(model, 'deletePet')
      expect(deletePet.responses['204']).toMatchObject({
        status: '204',
        description: 'Deleted',
      })
      expect(deletePet.responses['204'].schemaName).toBeUndefined()
    })

    it('builds named schemas and keeps references as names', async () => {
      const model = await modelFrom(petstore3)

      const pet = model.schemas.Pet
      expect(pet.kind).toBe('object')
      expect(pet.required).toEqual(['id', 'name'])
      expect(pet.references).toEqual(['PetStatus'])

      const statusProperty = pet.properties?.find(
        (property) => property.name === 'status',
      )
      expect(statusProperty?.schemaName).toBe('PetStatus')
      expect(statusProperty?.kind).toBe('enum')

      const petStatus = model.schemas.PetStatus
      expect(petStatus.kind).toBe('enum')
      expect(petStatus.enum).toEqual(['available', 'pending', 'sold'])

      expect(model.schemas.Error.kind).toBe('object')
      expect(model.schemas.Error.required).toEqual(['code', 'message'])
    })

    it('provides graph helpers', async () => {
      const model = await modelFrom(petstore3)

      expect(getEndpointsByTag(model, 'pets')).toHaveLength(4)
      expect(getEndpointsByTag(model, 'missing')).toEqual([])

      expect(getSchemaDependencies(model, 'Pet')).toEqual(['PetStatus'])
      expect(getSchemaDependencies(model, 'PetStatus')).toEqual([])
      expect(getSchemaDependencies(model, 'Nope')).toEqual([])

      expect(getEndpointSchemaNames(model, 'createPet')).toEqual(['Pet'])
      expect(getEndpointSchemaNames(model, 'listPets')).toEqual([
        'Pet',
        'Error',
      ])
      expect(getEndpointSchemaNames(model, 'missing')).toEqual([])

      const schemas = getEndpointSchemas(model, 'createPet')
      expect(schemas.map((schema) => schema.name)).toEqual(['Pet'])

      expect(getSchema(model, 'Pet')?.name).toBe('Pet')
      expect(getSchema(model, 'Nope')).toBeUndefined()

      const helpers = createModelHelpers(model)
      expect(helpers.getEndpointsByTag('pets')).toHaveLength(4)
      expect(helpers.getSchemaDependencies('Pet')).toEqual(['PetStatus'])
      expect(
        helpers.getEndpointSchemas('createPet').map((s) => s.name),
      ).toEqual(['Pet'])
    })
  })

  describe('Swagger 2.0 petstore', () => {
    it('builds the model from the converted document', async () => {
      const model = await modelFrom(petstore2)

      expect(model.info.title).toBe('Swagger Petstore')
      expect(model.endpoints.map((item) => item.id)).toEqual([
        'listPets',
        'createPet',
        'getPet',
      ])
      expect(model.servers[0].url).toContain('petstore.swagger.io/v2')
      expect(model.securitySchemes.api_key.type).toBe('apiKey')

      const listPets = endpoint(model, 'listPets')
      expect(listPets.security).toEqual([{ api_key: [] }])
      expect(listPets.responses['200'].schemaName).toBe('Pet')
      expect(
        listPets.parameters.find((param) => param.name === 'limit'),
      ).toMatchObject({ in: 'query', type: 'integer' })

      const createPet = endpoint(model, 'createPet')
      expect(createPet.requestBody?.schemaName).toBe('Pet')

      const getPet = endpoint(model, 'getPet')
      expect(
        getPet.parameters.find((param) => param.name === 'petId'),
      ).toMatchObject({ in: 'path', required: true })

      // Swagger 2.0 keeps the enum inline, so there is no schema-to-schema edge.
      expect(model.schemas.Pet.references).toEqual([])
      const statusProperty = model.schemas.Pet.properties?.find(
        (property) => property.name === 'status',
      )
      expect(statusProperty?.kind).toBe('enum')
      expect(statusProperty?.enum).toEqual(['available', 'pending', 'sold'])
      expect(
        getEndpointSchemas(model, 'getPet').map((schema) => schema.name),
      ).toEqual(['Pet'])
    })
  })

  describe('circular references', () => {
    it('builds a cyclic schema graph without recursing forever', async () => {
      const model = await modelFrom(circularRefs)

      expect(model.schemas.Node.kind).toBe('object')
      expect(getSchemaDependencies(model, 'Node')).toEqual(['Node'])
      expect(getSchemaDependencies(model, 'A')).toEqual(['B'])
      expect(getSchemaDependencies(model, 'B')).toEqual(['A'])

      expect(
        getEndpointSchemas(model, 'listNodes').map((schema) => schema.name),
      ).toEqual(['Node'])
    }, 5000)
  })
})
