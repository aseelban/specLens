import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { SchemaGraphNode } from '../../../core/graph.ts'
import { SchemaNode } from './SchemaNode.tsx'

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
}))

function nodeProps(overrides: Partial<SchemaGraphNode['data']> = {}) {
  const data: SchemaGraphNode['data'] = {
    kind: 'schema',
    name: 'CreatePaymentRequest',
    schemaKind: 'object',
    properties: [
      { name: 'amount', type: 'integer', required: true },
      { name: 'currency', type: 'enum(SAR | AED | USD)', required: true },
    ],
    hiddenProperties: [
      {
        name: 'capture_method',
        type: 'enum(automatic | manual)',
        required: false,
      },
      { name: 'description', type: 'string', required: false },
      { name: 'metadata', type: 'object', required: false },
    ],
    moreCount: 3,
    ...overrides,
  }

  return {
    id: 'schema:CreatePaymentRequest',
    type: 'schema',
    data,
    selected: false,
    dragging: false,
    zIndex: 1,
    isConnectable: false,
    xPos: 0,
    yPos: 0,
  } as unknown as Parameters<typeof SchemaNode>[0]
}

describe('SchemaNode', () => {
  it('shows a "+N more" button and expands to reveal hidden fields', async () => {
    const user = userEvent.setup()
    const onToggleExpand = vi.fn()
    let expanded = false

    const handleToggle = () => {
      expanded = !expanded
      onToggleExpand()
      view.rerender(
        <SchemaNode
          {...nodeProps({ expanded, onToggleExpand: handleToggle })}
        />,
      )
    }

    const view = render(
      <SchemaNode {...nodeProps({ expanded, onToggleExpand: handleToggle })} />,
    )

    expect(screen.getByText('amount')).toBeInTheDocument()
    expect(screen.queryByText('description')).not.toBeInTheDocument()

    const toggle = screen.getByRole('button', { name: '+3 more' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await user.click(toggle)

    expect(onToggleExpand).toHaveBeenCalledTimes(1)
    expect(screen.getByText('capture_method')).toBeInTheDocument()
    expect(screen.getByText('description')).toBeInTheDocument()
    expect(screen.getByText('metadata')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )

    // The expanded list scrolls vertically inside the capped card height.
    const list = screen.getByText('metadata').closest('ul')
    expect(list?.className).toContain('overflow-y-auto')
    expect(list?.className).toContain('min-h-0')
    expect(list?.className).toContain('nowheel')
  })

  it('does not render the toggle when there are no hidden fields', () => {
    render(
      <SchemaNode {...nodeProps({ hiddenProperties: [], moreCount: 0 })} />,
    )

    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Show less' })).toBeNull()
  })
})
