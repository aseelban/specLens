import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ImagePreviewDialog } from './ImagePreviewDialog.tsx'

describe('ImagePreviewDialog zoom', () => {
  it('zooms in and out in steps and resets to 100%', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <ImagePreviewDialog
        src="data:image/png;base64,AAAA"
        alt="Flow"
        onClose={onClose}
      />,
    )

    const reset = screen.getByRole('button', { name: 'Reset zoom' })
    expect(reset).toHaveTextContent('100%')

    await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(reset).toHaveTextContent('125%')

    await user.click(screen.getByRole('button', { name: 'Zoom out' }))
    await user.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(reset).toHaveTextContent('75%')

    await user.click(reset)
    expect(reset).toHaveTextContent('100%')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('stops zooming at the limits', async () => {
    const user = userEvent.setup()
    render(
      <ImagePreviewDialog
        src="data:image/png;base64,AAAA"
        alt="Flow"
        onClose={() => undefined}
      />,
    )

    for (let i = 0; i < 12; i++)
      await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(
      screen.getByRole('button', { name: 'Reset zoom' }),
    ).toHaveTextContent('300%')
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeDisabled()
  })
})
