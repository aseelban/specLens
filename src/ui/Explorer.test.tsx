import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import petstore from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from '../core/buildModel.ts'
import type { ApiModel } from '../core/model.ts'
import { parseSpec } from '../core/parse.ts'
import { Explorer } from './Explorer.tsx'
import { createSpeclensQueryClient } from './queryClient.ts'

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
    expect(onLoadDifferentSpec).toHaveBeenCalledTimes(1)

    await user.click(
      screen.getByRole('button', { name: /switch to dark theme/i }),
    )
    expect(onToggleDark).toHaveBeenCalledTimes(1)
  })

  it('shows an empty state when the search has no matches', async () => {
    const user = userEvent.setup()
    renderExplorer()

    await user.type(
      screen.getByRole('searchbox', { name: /search endpoints/i }),
      'does-not-exist',
    )

    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText(/no endpoints match/i)).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'No endpoint selected' }),
    ).toBeInTheDocument()
  })

  it('shows generated snippets and mock data in the Code tab', async () => {
    const user = userEvent.setup()
    renderExplorer()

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
