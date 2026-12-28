import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import petstore from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { DEFAULT_AI_SETTINGS } from '../ai/settings.ts'
import { buildModel } from '../core/buildModel.ts'
import type { ApiModel } from '../core/model.ts'
import { parseSpec } from '../core/parse.ts'
import { Explorer } from './Explorer.tsx'
import { createSpeclensQueryClient } from './queryClient.ts'

vi.mock('./diagram/GraphCanvas.tsx', () => ({
  GraphCanvas: ({ nodes }: { nodes: Array<{ id: string }> }) => (
    <div data-testid="graph">
      {nodes.map((node) => (
        <span key={node.id}>{node.id}</span>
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

function renderExplorer(
  overrides: Partial<Parameters<typeof Explorer>[0]> = {},
) {
  const onLoadDifferentSpec = vi.fn()
  const onToggleDark = vi.fn()

  render(
    <QueryClientProvider client={createSpeclensQueryClient()}>
      <Explorer
        model={model}
        dark={false}
        onLoadDifferentSpec={onLoadDifferentSpec}
        onToggleDark={onToggleDark}
        {...overrides}
      />
    </QueryClientProvider>,
  )

  return { onLoadDifferentSpec, onToggleDark }
}

describe('Explorer', () => {
  it('shows the API title, version, and grouped endpoints', () => {
    renderExplorer()

    expect(
      screen.getByRole('heading', { name: 'Swagger Petstore' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/version 1\.0\.0/i)).toBeInTheDocument()
    expect(
      screen.getByRole('listbox', { name: 'Endpoints' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(4)
    expect(screen.getByText('4 of 4 endpoints')).toBeInTheDocument()
    expect(screen.getAllByText('pets').length).toBeGreaterThan(0)
  })

  it('filters endpoints by path, method, and summary', async () => {
    const user = userEvent.setup()
    renderExplorer()

    const search = screen.getByRole('searchbox', { name: /search endpoints/i })
    await user.type(search, 'create')

    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('1 of 4 endpoints')).toBeInTheDocument()
    expect(
      screen.getByRole('option', { name: /create a pet/i }),
    ).toBeInTheDocument()
  })

  it('filters endpoints by description too', async () => {
    const user = userEvent.setup()
    renderExplorer()

    const search = screen.getByRole('searchbox', { name: /search endpoints/i })

    // Only listPets carries this description text.
    await user.type(search, 'Returns all pets from the system')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('1 of 4 endpoints')).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, 'no-such-term-xyz')
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('0 of 4 endpoints')).toBeInTheDocument()
    expect(
      screen.getByText("No endpoints found matching 'no-such-term-xyz'"),
    ).toBeInTheDocument()
  })

  it('does not filter below 3 characters and shows the hint', async () => {
    const user = userEvent.setup()
    renderExplorer()

    const search = screen.getByRole('searchbox', { name: /search endpoints/i })
    await user.type(search, 'pe')

    expect(screen.getAllByRole('option')).toHaveLength(4)
    expect(screen.getByText('4 of 4 endpoints')).toBeInTheDocument()
    expect(
      screen.getByText('Type at least 3 characters to filter…'),
    ).toBeInTheDocument()
  })

  it('shows 0 results instead of falling back when nothing matches', async () => {
    const user = userEvent.setup()
    renderExplorer()

    const search = screen.getByRole('searchbox', { name: /search endpoints/i })
    await user.type(search, 'bjf')

    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('0 of 4 endpoints')).toBeInTheDocument()
    expect(
      screen.getByText("No endpoints found matching 'bjf'"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('Type at least 3 characters to filter…'),
    ).toBeNull()
  })

  it('matches method, path, summary, and operationId precisely', async () => {
    const user = userEvent.setup()
    renderExplorer()

    const search = screen.getByRole('searchbox', { name: /search endpoints/i })

    // `delete` matches only deletePet (method + operationId + summary),
    // not every endpoint that merely references a Pet-related schema.
    await user.type(search, 'delete')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByText('1 of 4 endpoints')).toBeInTheDocument()
    expect(
      screen.getByRole('option', { name: /delete a pet/i }),
    ).toBeInTheDocument()
  })

  it('renders endpoint details with parameters, request body, and responses', async () => {
    const user = userEvent.setup()
    renderExplorer()

    await user.click(screen.getByRole('option', { name: /create a pet/i }))

    expect(
      screen.getByRole('heading', { name: 'Create a pet' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Request body')).toBeInTheDocument()
    expect(
      screen.getAllByRole('tree', { name: 'Schema Pet' }).length,
    ).toBeGreaterThan(0)
    expect(screen.getByText('201')).toBeInTheDocument()
    expect(screen.getByText('No parameters.')).toBeInTheDocument()
  })

  it('auto-selects the current endpoint in AI Assistant and keeps it in sync', async () => {
    const user = userEvent.setup()
    renderExplorer({ aiSettings: DEFAULT_AI_SETTINGS })

    await user.click(screen.getByRole('option', { name: /get a pet by id/i }))
    await user.click(screen.getByRole('tab', { name: 'AI Assistant' }))

    const endpointSelect = screen.getByRole('combobox', { name: 'Endpoint' })
    expect(endpointSelect).toHaveValue('getPet')

    // Choosing another endpoint while the assistant is open stays in the
    // assistant and updates its endpoint instead of leaving for Details.
    await user.click(screen.getByRole('option', { name: /create a pet/i }))
    expect(screen.getByRole('tab', { name: 'AI Assistant' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(screen.getByRole('combobox', { name: 'Endpoint' })).toHaveValue(
      'createPet',
    )

    // Changing the dropdown also updates the sidebar/global selection.
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Endpoint' }),
      'deletePet',
    )
    const list = screen.getByRole('listbox', { name: 'Endpoints' })
    expect(
      within(list).getByRole('option', { selected: true }),
    ).toHaveAccessibleName(/delete a pet/i)
  })

  it('opens the diagram with the current endpoint already focused', async () => {
    const user = userEvent.setup()
    renderExplorer()

    await user.click(screen.getByRole('option', { name: /get a pet by id/i }))
    await user.click(screen.getByRole('tab', { name: 'Diagram' }))

    expect(await screen.findByText(/Focusing:/)).toBeInTheDocument()
    expect(screen.getByText('GET /pets/{petId}')).toBeInTheDocument()
    expect(screen.getByText('endpoint:getPet')).toBeInTheDocument()
  })

  it('supports keyboard navigation with the arrow keys and Enter', async () => {
    const user = userEvent.setup()
    renderExplorer()

    const list = screen.getByRole('listbox', { name: 'Endpoints' })
    list.focus()
    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Enter}')

    expect(screen.getByRole('option', { selected: true })).toHaveAccessibleName(
      /create a pet/i,
    )
    expect(
      screen.getByRole('heading', { name: 'Create a pet' }),
    ).toBeInTheDocument()
  })

  it('calls callbacks for loading another spec and toggling the theme', async () => {
    const user = userEvent.setup()
    const { onLoadDifferentSpec, onToggleDark } = renderExplorer()

    await user.click(
      screen.getByRole('button', { name: /load different spec/i }),
    )
    expect(
      screen.getByRole('heading', { name: 'Load a Different Spec?' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onLoadDifferentSpec).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole('button', { name: /load different spec/i }),
    )
    await user.click(screen.getByRole('button', { name: 'Start New Spec' }))
    expect(onLoadDifferentSpec).toHaveBeenCalledTimes(1)

    await user.click(
      screen.getByRole('button', { name: /switch to dark theme/i }),
    )
    expect(onToggleDark).toHaveBeenCalledTimes(1)
  })

  it('opens on API Overview by default', () => {
    renderExplorer()

    expect(
      screen.getByRole('button', { name: 'API Overview' }),
    ).toHaveAttribute('aria-current', 'page')
    expect(screen.queryByRole('tablist', { name: 'Explorer view' })).toBeNull()
  })

  it('shows an empty state when the search has no matches', async () => {
    const user = userEvent.setup()
    renderExplorer()

    await user.click(screen.getAllByRole('option')[0]!)
    await user.type(
      screen.getByRole('searchbox', { name: /search endpoints/i }),
      'does-not-exist',
    )

    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(
      screen.getByText("No endpoints found matching 'does-not-exist'"),
    ).toBeInTheDocument()
    expect(screen.getByText('0 of 4 endpoints')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'No endpoint selected' }),
    ).toBeInTheDocument()
  })

  it('shows generated snippets and mock data in the Code tab', async () => {
    const user = userEvent.setup()
    renderExplorer()

    await user.click(screen.getAllByRole('option')[0]!)
    await user.click(screen.getByRole('tab', { name: 'Code' }))

    expect(screen.getByRole('button', { name: 'fetch' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'axios' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'React Query' }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'axios' }))
    expect(screen.getByText(/import axios from 'axios'/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Mock data' }))
    expect(
      screen.getByRole('heading', { name: 'Mock data' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/seeded/)).toBeInTheDocument()
  })
})
