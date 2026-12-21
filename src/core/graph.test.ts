import { describe, expect, it } from 'vitest'
import circularRefs from '../../tests/fixtures/circular-refs.yaml?raw'
import petstore2 from '../../tests/fixtures/petstore-2.0.yaml?raw'
import petstore3 from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from './buildModel.ts'
import {
  buildEndpointMap,
  buildSchemaAdjacency,
  buildSchemaGraph,
  endpointSchemaNames,
  getConnectedNodeIds,
  getSchemaReferences,
  layoutGraph,
  schemaNodeHeight,
  schemaTypeLabel,
  searchGraphNodes,
} from './graph.ts'
import type { ApiModel, Schema } from './model.ts'
import { parseSpec } from './parse.ts'

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok)
    throw new Error(result.errors.map((e) => e.message).join(' | '))
  return buildModel(result.spec)
}

const petstore = await loadModel(petstore3)
const circular = await loadModel(circularRefs)
const petstoreSwagger = await loadModel(petstore2)

function expectFinitePositions(
  nodes:
    | ReturnType<typeof buildSchemaGraph>['nodes']
    | ReturnType<typeof buildEndpointMap>['nodes'],
) {
  for (const node of nodes) {
    expect(Number.isFinite(node.position.x)).toBe(true)
    expect(Number.isFinite(node.position.y)).toBe(true)
  }
}

describe('getSchemaReferences', () => {
  it('labels direct references with the property name', () => {
    const references = getSchemaReferences(petstore.schemas.Pet!)

    expect(references).toContainEqual({
      source: 'Pet',
      target: 'PetStatus',
      labels: ['status'],
      array: false,
      optional: true,
    })
  })

  it('marks array and optional references', () => {
    const schema: Schema = {
      name: 'Order',
      kind: 'object',
      required: ['owner'],
      properties: [
        {
          name: 'owner',
          kind: 'object',
          schemaName: 'User',
          required: true,
        },
        {
          name: 'items',
          kind: 'array',
          required: false,
          items: {
            kind: 'object',
            schemaName: 'LineItem',
          },
        },
      ],
      references: ['User', 'LineItem'],
    }

    expect(getSchemaReferences(schema)).toEqual([
      {
        source: 'Order',
        target: 'LineItem',
        labels: ['items'],
        array: true,
        optional: true,
      },
      {
        source: 'Order',
        target: 'User',
        labels: ['owner'],
        array: false,
        optional: false,
      },
    ])
  })

  it('keeps self references for circular schemas', () => {
    const references = getSchemaReferences(circular.schemas.Node!)

    expect(references).toContainEqual({
      source: 'Node',
      target: 'Node',
      labels: ['next', 'parent'],
      array: false,
      optional: true,
    })
  })

  it('handles nested inline objects without losing the property path', () => {
    const schema: Schema = {
      name: 'Envelope',
      kind: 'object',
      required: ['data'],
      properties: [
        {
          name: 'data',
          kind: 'object',
          required: true,
          properties: [
            {
              name: 'owner',
              kind: 'object',
              schemaName: 'User',
              required: true,
            },
          ],
        },
      ],
      references: ['User'],
    }

    expect(getSchemaReferences(schema)).toContainEqual({
      source: 'Envelope',
      target: 'User',
      labels: ['data.owner'],
      array: false,
      optional: false,
    })
  })
})

describe('schemaTypeLabel', () => {
  it('describes arrays, references, and enums', () => {
    expect(
      schemaTypeLabel({
        kind: 'array',
        items: { kind: 'object', schemaName: 'Pet' },
      }),
    ).toBe('array<Pet>')
    expect(schemaTypeLabel({ kind: 'object', schemaName: 'Pet' })).toBe('Pet')
    expect(schemaTypeLabel({ kind: 'enum', enum: ['a', 'b', 'c', 'd'] })).toBe(
      'enum(a | b | c, …)',
    )
  })
})

describe('buildSchemaGraph', () => {
  it('creates one node per schema and labelled reference edges', () => {
    const graph = buildSchemaGraph(petstore)

    expect(graph.truncated).toBe(false)
    expect(graph.totalNodes).toBe(3)
    expect(graph.nodes.map((node) => node.data.name).sort()).toEqual([
      'Error',
      'Pet',
      'PetStatus',
    ])

    const edge = graph.edges.find(
      (item) =>
        item.source === 'schema:Pet' && item.target === 'schema:PetStatus',
    )
    expect(edge?.data?.labels).toEqual(['status'])
    expect(edge?.data?.optional).toBe(true)
    expect(edge?.data?.array).toBe(false)
    expect(edge?.label).toBe('status')
    expect(edge?.style?.strokeDasharray).toBe('2 3')
  })

  it('uses a distinct dashed style for array references', () => {
    const model: ApiModel = {
      info: { title: 'Arrays', version: '1' },
      servers: [],
      tags: [],
      endpoints: [],
      schemas: {
        Order: {
          name: 'Order',
          kind: 'object',
          required: ['items'],
          properties: [
            {
              name: 'items',
              kind: 'array',
              required: true,
              items: { kind: 'object', schemaName: 'LineItem' },
            },
          ],
          references: ['LineItem'],
        },
        LineItem: {
          name: 'LineItem',
          kind: 'object',
          required: [],
          properties: [],
          references: [],
        },
      },
      securitySchemes: {},
    }

    const graph = buildSchemaGraph(model)
    const edge = graph.edges.find(
      (item) =>
        item.source === 'schema:Order' && item.target === 'schema:LineItem',
    )

    expect(edge?.data?.array).toBe(true)
    expect(edge?.data?.optional).toBe(false)
    expect(edge?.style?.strokeDasharray).toBe('6 3')
  })

  it('previews only the requested number of properties', () => {
    const graph = buildSchemaGraph(petstore, { maxProperties: 1 })
    const pet = graph.nodes.find((node) => node.data.name === 'Pet')

    expect(pet?.data.properties).toHaveLength(1)
    expect(pet?.data.moreCount).toBe(3)
  })

  it('carries the hidden properties so the card can expand', () => {
    const graph = buildSchemaGraph(petstore, { maxProperties: 1 })
    const pet = graph.nodes.find((node) => node.data.name === 'Pet')

    expect(pet?.data.hiddenProperties.map((property) => property.name)).toEqual(
      ['name', 'tag', 'status'],
    )
    expect(pet?.data.hiddenProperties[2]).toMatchObject({
      name: 'status',
      required: false,
    })
  })

  it('grows the card height for expanded schemas', () => {
    expect(schemaNodeHeight(20)).toBeGreaterThan(schemaNodeHeight(5))
    expect(schemaNodeHeight(20)).toBeGreaterThan(148)
  })

  it('limits the graph to a schema neighborhood', () => {
    const graph = buildSchemaGraph(petstore, {
      focus: { schema: 'Pet', depth: 1 },
    })

    expect(graph.nodes.map((node) => node.data.name).sort()).toEqual([
      'Pet',
      'PetStatus',
    ])
    expect(graph.truncated).toBe(false)
  })

  it('caps large graphs and reports how many nodes were hidden', () => {
    const graph = buildSchemaGraph(petstore, { maxNodes: 2 })

    expect(graph.nodes).toHaveLength(2)
    expect(graph.truncated).toBe(true)
    expect(graph.totalNodes).toBe(3)
    expect(graph.warning).toMatch(/2 of 3 schemas/i)
  })

  it('filters schemas by the tag of endpoints that use them', () => {
    const graph = buildSchemaGraph(petstore, { tag: 'pets' })

    expect(graph.nodes.map((node) => node.data.name).sort()).toEqual([
      'Error',
      'Pet',
      'PetStatus',
    ])
    expect(buildSchemaGraph(petstore, { tag: 'missing' }).nodes).toEqual([])
  })

  it('lays out nodes with finite positions', () => {
    const graph = buildSchemaGraph(petstore)
    const laidOut = layoutGraph(graph.nodes, graph.edges)

    expect(laidOut).toHaveLength(graph.nodes.length)
    expectFinitePositions(laidOut)
    expect(
      new Set(laidOut.map((node) => `${node.position.x},${node.position.y}`))
        .size,
    ).toBeGreaterThan(1)
  })

  it('works with Swagger 2.0 converted documents', () => {
    const graph = buildSchemaGraph(petstoreSwagger)

    expect(graph.nodes.map((node) => node.data.name)).toContain('Pet')
    // The 2.0 fixture has an inline enum and no schema-to-schema references.
    expect(graph.edges).toEqual([])
  })
})

describe('buildEndpointMap', () => {
  it('groups endpoints under tag nodes and links them to schemas', () => {
    const map = buildEndpointMap(petstore)

    expect(map.truncated).toBe(false)
    expect(map.totalEndpoints).toBe(4)
    expect(map.totalSchemas).toBe(2)

    const tag = map.nodes.find((node) => node.id === 'tag:pets')
    expect(tag?.data.kind).toBe('tag')
    expect(tag?.data.endpointCount).toBe(4)

    const listPets = map.nodes.find((node) => node.id === 'endpoint:listPets')
    expect(listPets?.parentId).toBe('tag:pets')
    expect(listPets?.data.kind).toBe('endpoint')
    if (listPets?.data.kind === 'endpoint') {
      expect(listPets.data.method).toBe('get')
      expect(listPets.data.schemaNames.sort()).toEqual(['Error', 'Pet'])
    }

    expect(
      map.edges.some(
        (edge) =>
          edge.source === 'endpoint:createPet' && edge.target === 'schema:Pet',
      ),
    ).toBe(true)
    expectFinitePositions(map.nodes)
  })

  it('caps endpoints and schemas with a warning', () => {
    const map = buildEndpointMap(petstore, {
      maxEndpoints: 2,
      maxSchemas: 1,
    })

    expect(map.truncated).toBe(true)
    expect(map.totalEndpoints).toBe(4)
    expect(map.totalSchemas).toBe(2)
    expect(
      map.nodes.filter((node) => node.data.kind === 'endpoint'),
    ).toHaveLength(2)
    expect(
      map.nodes.filter((node) => node.data.kind === 'schema'),
    ).toHaveLength(1)
    expect(map.warning).toMatch(/2 of 4 endpoints/i)
    expect(map.warning).toMatch(/1 of 2 schemas/i)
  })

  it('filters by tag', () => {
    const map = buildEndpointMap(petstore, { tag: 'pets' })

    expect(map.totalEndpoints).toBe(4)
    expect(map.nodes.filter((node) => node.data.kind === 'tag')).toHaveLength(1)
  })

  it('groups untagged endpoints explicitly', () => {
    const model: ApiModel = {
      info: { title: 'Empty tags', version: '1' },
      servers: [],
      tags: [],
      endpoints: [
        {
          id: 'list',
          method: 'get',
          path: '/list',
          tags: [],
          parameters: [],
          responses: {},
          security: [],
          deprecated: false,
        },
      ],
      schemas: {},
      securitySchemes: {},
    }

    const map = buildEndpointMap(model)

    expect(map.nodes.find((node) => node.id === 'tag:Untagged')).toBeTruthy()
  })
})

describe('interaction helpers', () => {
  it('walks parent-child relationships and edges', () => {
    const map = buildEndpointMap(petstore)
    const connected = getConnectedNodeIds(map.nodes, map.edges, 'tag:pets', 2)

    expect(connected.has('tag:pets')).toBe(true)
    expect(connected.has('endpoint:listPets')).toBe(true)
    expect(connected.has('schema:Pet')).toBe(true)
  })

  it('finds nodes by label, path, and property name', () => {
    const graph = buildSchemaGraph(petstore)

    // Pet matches too: its `status` property is typed PetStatus.
    expect([...searchGraphNodes(graph.nodes, 'PetStatus')]).toEqual([
      'schema:Pet',
      'schema:PetStatus',
    ])
    expect([...searchGraphNodes(graph.nodes, 'code')]).toEqual(['schema:Error'])

    const map = buildEndpointMap(petstore)
    expect([...searchGraphNodes(map.nodes, 'listPets')]).toEqual([
      'endpoint:listPets',
    ])
    expect(searchGraphNodes(map.nodes, '   ').size).toBe(0)
    // Below 3 characters there is no filtering (sidebar parity).
    expect(searchGraphNodes(graph.nodes, 'Pe').size).toBe(0)
    expect(searchGraphNodes(graph.nodes, 'Pet').size).toBeGreaterThan(0)
  })

  it('finds schema nodes by hidden ("+more") property names', () => {
    const graph = buildSchemaGraph(petstore, { maxProperties: 1 })
    const pet = graph.nodes.find((node) => node.data.name === 'Pet')
    expect(pet?.data.properties.map((property) => property.name)).toEqual([
      'id',
    ])

    // `status` is beyond the 1-property preview but still searchable
    // (PetStatus matches by its own name as well).
    expect([...searchGraphNodes(graph.nodes, 'status')]).toEqual([
      'schema:Pet',
      'schema:PetStatus',
    ])
  })

  it('exposes schema adjacency in both directions', () => {
    const adjacency = buildSchemaAdjacency(petstore)

    expect([...(adjacency.get('Pet') ?? [])]).toContain('PetStatus')
    expect([...(adjacency.get('PetStatus') ?? [])]).toContain('Pet')
  })
})

describe('endpointSchemaNames', () => {
  it('collects parameters, request bodies, and responses', () => {
    const createPet = petstore.endpoints.find(
      (endpoint) => endpoint.id === 'createPet',
    )
    if (!createPet) throw new Error('missing createPet fixture')

    expect(endpointSchemaNames(createPet)).toEqual(['Pet'])
  })
})
