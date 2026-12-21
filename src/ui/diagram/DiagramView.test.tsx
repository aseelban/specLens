import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import petstore from '../../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from '../../core/buildModel.ts'
import type { ApiModel } from '../../core/model.ts'
import { parseSpec } from '../../core/parse.ts'
import { createSpeclensQueryClient } from '../queryClient.ts'
import DiagramView from './DiagramView.tsx'

vi.mock('./GraphCanvas.tsx', () => ({
  GraphCanvas: ({
    nodes,
    edges,
    onNodeClick,
    onPaneClick,
  }: {
    nodes: Array<{ id: string }>
    edges: Array<{ style?: { opacity?: number } }>
    onNodeClick?: (event: unknown, node: never) => void
    onPaneClick?: () => void
  }) => (
    <div data-testid="graph" onClick={() => onPaneClick?.()}>
      <p data-testid="graph-counts">
        {nodes.length} nodes / {edges.length} edges
      </p>
      <p data-testid="visible-edges">
        {edges.filter((edge) => (edge.style?.opacity ?? 1) > 0).length}
      </p>
      {nodes.map((node) => (
        <button
          key={node.id}
          type="button"
          data-testid={`node-button-${node.id}`}
          onClick={(event) => {
            event.stopPropagation()
            onNodeClick?.(event, node as never)
          }}
        >
          {node.id}
        </button>
      ))}
    </div>
  ),
}))

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const model = await loadModel(petstore)

function renderDiagramView(
  onOpenEndpoint: (id: string) => void = () => undefined,
) {
  return render(
    <QueryClientProvider client={createSpeclensQueryClient()}>
      <DiagramView model={model} dark={false} onOpenEndpoint={onOpenEndpoint} />
    </QueryClientProvider>,
  )
}

describe('DiagramView', () => {
  it('switches between the schema graph and endpoint map', async () => {
    const user = userEvent.setup()
    renderDiagramView()

    expect(screen.getByTestId('graph-counts')).toHaveTextContent(
      '3 nodes / 1 edges',
    )

    await user.click(screen.getByRole('tab', { name: 'Endpoint map' }))

    expect(screen.getByTestId('graph-counts')).toHaveTextContent(
      '7 nodes / 4 edges',
    )
    expect(screen.getByText('tag:pets')).toBeInTheDocument()
    expect(screen.getByText('endpoint:listPets')).toBeInTheDocument()
    expect(screen.getByText('schema:Pet')).toBeInTheDocument()
  })

  it('reports search matches and focuses on a schema', async () => {
    const user = userEvent.setup()
    renderDiagramView()

    const search = screen.getByRole('searchbox', {
      name: /search diagram nodes/i,
    })

    await user.type(search, 'PetStatus')
    // Pet matches too: its hidden `status` property is typed PetStatus.
    expect(screen.getByText('2 matches')).toBeInTheDocument()

    await user.clear(search)
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Focus' }),
      'Pet',
    )

    expect(screen.getByText(/focused on/i)).toHaveTextContent('Pet')
    expect(screen.getByTestId('graph-counts')).toHaveTextContent(
      '2 nodes / 1 edges',
    )

    await user.click(screen.getByRole('button', { name: 'Exit focus' }))
    expect(screen.queryByText(/focused on/i)).not.toBeInTheDocument()
    expect(screen.getByTestId('graph-counts')).toHaveTextContent(
      '3 nodes / 1 edges',
    )
  })

  it('focuses an endpoint on click, clears on second click or pane click', async () => {
    const user = userEvent.setup()
    renderDiagramView()

    await user.click(screen.getByRole('tab', { name: 'Endpoint map' }))
    expect(screen.getByTestId('visible-edges')).toHaveTextContent('4')
    expect(screen.queryByText(/Focusing:/)).not.toBeInTheDocument()

    const node = screen.getByTestId('node-button-endpoint:listPets')
    await user.click(node)
    expect(screen.getByText(/Focusing:/)).toBeInTheDocument()
    expect(
      Number(screen.getByTestId('visible-edges').textContent),
    ).toBeLessThan(4)

    await user.click(node)
    expect(screen.queryByText(/Focusing:/)).not.toBeInTheDocument()
    expect(screen.getByTestId('visible-edges')).toHaveTextContent('4')

    await user.click(node)
    expect(screen.getByText(/Focusing:/)).toBeInTheDocument()
    await user.click(screen.getByTestId('graph'))
    expect(screen.queryByText(/Focusing:/)).not.toBeInTheDocument()
  })

  it('does not filter below 3 characters and reports 0 matches', async () => {
    const user = userEvent.setup()
    renderDiagramView()

    const search = screen.getByRole('searchbox', {
      name: /search diagram nodes/i,
    })

    await user.type(search, 'Pe')
    expect(
      screen.getByText('Type at least 3 characters to filter…'),
    ).toBeInTheDocument()
    expect(screen.getByText('3 nodes')).toBeInTheDocument()
    expect(screen.queryByText(/0 matches/)).toBeNull()

    await user.clear(search)
    await user.type(search, 'zzzz')
    expect(screen.getByText('0 matches')).toBeInTheDocument()
    expect(
      screen.getByText(/No visible node matches “zzzz”/),
    ).toBeInTheDocument()
  })

  it('filters the endpoint map by tag', async () => {
    const user = userEvent.setup()
    renderDiagramView()

    await user.click(screen.getByRole('tab', { name: 'Endpoint map' }))
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Tag' }),
      'pets',
    )

    expect(screen.getByTestId('graph-counts')).toHaveTextContent(
      '7 nodes / 4 edges',
    )
  })

  it('focuses an endpoint node on click instead of navigating away', async () => {
    const user = userEvent.setup()
    const onOpenEndpoint = vi.fn()
    renderDiagramView(onOpenEndpoint)

    await user.click(screen.getByRole('tab', { name: 'Endpoint map' }))
    await user.click(screen.getByTestId('node-button-endpoint:listPets'))

    // Still on the diagram: the click only selected/focused the node.
    expect(onOpenEndpoint).not.toHaveBeenCalled()
    expect(screen.getByTestId('graph-counts')).toHaveTextContent(
      '7 nodes / 4 edges',
    )

    // Leaving for the endpoint page is an explicit panel action.
    await user.click(
      screen.getByRole('button', { name: 'Open endpoint details' }),
    )
    expect(onOpenEndpoint).toHaveBeenCalledWith('listPets')
  })
})
