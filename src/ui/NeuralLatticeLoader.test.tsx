import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { NeuralLatticeLoader } from './NeuralLatticeLoader.tsx'

describe('NeuralLatticeLoader', () => {
  it('renders the lattice graphic and adaptive status text', () => {
    const { container } = render(
      <NeuralLatticeLoader
        status="Structuring API architecture..."
        subtitle="Mapping endpoints & relationships"
      />,
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'Structuring API architecture...',
    )
    expect(
      screen.getByText('Mapping endpoints & relationships'),
    ).toBeInTheDocument()

    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.querySelectorAll('text')).toHaveLength(0)
    expect(svg?.querySelectorAll('line')).toHaveLength(28)
    expect(svg?.querySelectorAll('.lattice-pulse')).toHaveLength(4)
    expect(svg?.querySelectorAll('circle.animate-pulse')).toHaveLength(13)
    expect(svg?.querySelectorAll('.lattice-halo')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('places the cancel button and invokes it', async () => {
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(<NeuralLatticeLoader onCancel={onCancel} status="Working..." />)

    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel.className).toContain('absolute')
    expect(cancel.className).toContain('right-3')
    expect(cancel.className).toContain('top-3')

    await user.click(cancel)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
