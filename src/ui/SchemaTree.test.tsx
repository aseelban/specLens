import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import circularRefs from '../../tests/fixtures/circular-refs.yaml?raw'
import petstore from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { buildModel } from '../core/buildModel.ts'
import type { ApiModel } from '../core/model.ts'
import { parseSpec } from '../core/parse.ts'
import { SchemaTree } from './SchemaTree.tsx'

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const circular = await loadModel(circularRefs)
const petstoreModel = await loadModel(petstore)

describe('SchemaTree', () => {
  it('expands and collapses schema properties', async () => {
    const user = userEvent.setup()
    render(
      <SchemaTree model={petstoreModel} schemaName="Pet" defaultDepth={0} />,
    )

    expect(screen.queryByText('status')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Expand Pet' }))
    expect(screen.getByText('status')).toBeInTheDocument()
    expect(screen.getByText('"available"')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Collapse Pet' }))
    expect(screen.queryByText('status')).not.toBeInTheDocument()
  })

  it('stops at circular references instead of recursing forever', () => {
    render(<SchemaTree model={circular} schemaName="Node" defaultDepth={2} />)

    expect(
      screen.getByRole('tree', { name: 'Schema Node' }),
    ).toBeInTheDocument()
    expect(screen.getAllByText('circular')).toHaveLength(2)
    expect(screen.getByText('next')).toBeInTheDocument()
    expect(screen.getByText('parent')).toBeInTheDocument()
  })

  it('shows enum values for referenced enum schemas', () => {
    render(<SchemaTree model={petstoreModel} schemaName="Pet" />)

    expect(screen.getByText('"available"')).toBeInTheDocument()
    expect(screen.getByText('"pending"')).toBeInTheDocument()
    expect(screen.getByText('"sold"')).toBeInTheDocument()
  })

  it('explains when a schema name is missing', () => {
    render(<SchemaTree model={petstoreModel} schemaName="Missing" />)

    expect(
      screen.getByText(/schema “missing” is not defined/i),
    ).toBeInTheDocument()
  })
})
