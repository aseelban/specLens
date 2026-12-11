import { describe, expect, it } from 'vitest'
import petstore3 from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from './buildModel.ts'
import { buildDiagramGraph } from './diagram.ts'
import type { ApiModel } from './model.ts'
import { parseSpec } from './parse.ts'

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const petstore = await loadModel(petstore3)

function expectFinitePositions(
  nodes: ReturnType<typeof buildDiagramGraph>['nodes'],
) {
  for (const node of nodes) {
    expect(Number.isFinite(node.position.x)).toBe(true)
    expect(Number.isFinite(node.position.y)).toBe(true)
  }
}

describe('buildDiagramGraph', () => {
  it('builds and lays out the schema graph', () => {
    const graph = buildDiagramGraph(petstore, { mode: 'schemas' })

    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(1)
    expect(graph.truncated).toBe(false)
    expectFinitePositions(graph.nodes)
  })

  it('applies tag and focus filters', () => {
    const tagged = buildDiagramGraph(petstore, {
      mode: 'schemas',
      tag: 'pets',
    })
    expect(tagged.nodes.length).toBeGreaterThan(0)
    expectFinitePositions(tagged.nodes)

    const focused = buildDiagramGraph(petstore, {
      mode: 'schemas',
      focus: { schema: 'Pet', depth: 1 },
    })
    expect(focused.nodes.map((node) => node.id)).toContain('schema:Pet')
    expectFinitePositions(focused.nodes)
  })

  it('builds the endpoint map with laid-out tag and endpoint nodes', () => {
    const graph = buildDiagramGraph(petstore, { mode: 'endpoints' })

    expect(graph.nodes.some((node) => node.type === 'tag')).toBe(true)
    expect(graph.nodes.some((node) => node.type === 'endpoint')).toBe(true)
    expect(graph.nodes.length).toBeGreaterThan(0)
    expectFinitePositions(graph.nodes)
  })

  it('is deterministic for the same model and options', () => {
    const first = buildDiagramGraph(petstore, { mode: 'schemas' })
    const second = buildDiagramGraph(petstore, { mode: 'schemas' })

    expect(second.nodes.map((node) => [node.id, node.position])).toEqual(
      first.nodes.map((node) => [node.id, node.position]),
    )
  })
})
