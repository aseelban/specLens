import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MermaidDiagram } from './MermaidDiagram.tsx'

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async () => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" style="max-width: 400px"><rect x="10" y="10" width="80" height="40" /></svg>',
    })),
  },
}))

function Harness({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null)
  return <MermaidDiagram code={code} containerRef={ref} />
}

describe('MermaidDiagram preview', () => {
  it('opens the flowchart in a dialog with its aspect ratio and closes on Escape', async () => {
    const user = userEvent.setup()
    const { container } = render(<Harness code="flowchart TD" />)

    await waitFor(() =>
      expect(container.querySelector('svg rect')).not.toBeNull(),
    )

    await user.click(container.querySelector('rect')!)
    const dialog = screen.getByRole('dialog')
    const src = dialog.querySelector('img')?.getAttribute('src') ?? ''
    expect(src.startsWith('data:image/svg+xml')).toBe(true)
    expect(decodeURIComponent(src)).toContain('width="400" height="200"')
    expect(decodeURIComponent(src)).not.toContain('style=')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes with the close button', async () => {
    const user = userEvent.setup()
    const { container } = render(<Harness code="flowchart TD" />)

    await waitFor(() =>
      expect(container.querySelector('svg rect')).not.toBeNull(),
    )

    await user.click(container.querySelector('rect')!)
    await user.click(
      screen.getByRole('button', { name: 'Close image preview' }),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
