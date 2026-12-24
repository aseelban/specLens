import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import petstoreSpec from '../../tests/fixtures/petstore.yaml?raw'
import { InputScreen } from './InputScreen.tsx'

describe('InputScreen', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads a file chosen from disk without parsing it', async () => {
    const user = userEvent.setup()
    const onSpecLoaded = vi.fn()
    const contents = 'openapi: 3.0.3\ninfo:\n  title: Demo\n'
    render(
      <InputScreen
        onSpecLoaded={onSpecLoaded}
        onSpecFilesLoaded={vi.fn()}
        onArchiveLoaded={vi.fn()}
      />,
    )

    const file = new File([contents], 'shop.yaml', { type: 'application/yaml' })
    await user.upload(screen.getByLabelText(/spec file input/i), file)

    expect(onSpecLoaded).toHaveBeenCalledWith(contents, 'shop.yaml')
  })

  it('passes several uploaded files with their paths as one spec', async () => {
    const user = userEvent.setup()
    const onSpecFilesLoaded = vi.fn()
    render(
      <InputScreen
        onSpecLoaded={vi.fn()}
        onSpecFilesLoaded={onSpecFilesLoaded}
        onArchiveLoaded={vi.fn()}
      />,
    )

    const main = new File(['openapi: 3.0.3\n'], 'openapi.yaml')
    const pet = new File(['type: object\n'], 'pet.yaml')
    Object.defineProperty(pet, 'webkitRelativePath', {
      value: 'api/schemas/pet.yaml',
    })
    await user.upload(screen.getByLabelText(/spec file input/i), [main, pet])

    expect(onSpecFilesLoaded).toHaveBeenCalledWith(
      [
        { path: 'openapi.yaml', text: 'openapi: 3.0.3\n' },
        { path: 'api/schemas/pet.yaml', text: 'type: object\n' },
      ],
      'openapi.yaml + 1 more',
    )
  })

  it('loads pasted text without parsing it', async () => {
    const user = userEvent.setup()
    const onSpecLoaded = vi.fn()
    const contents = 'openapi: 3.0.3'
    render(
      <InputScreen
        onSpecLoaded={onSpecLoaded}
        onSpecFilesLoaded={vi.fn()}
        onArchiveLoaded={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('tab', { name: /paste spec/i }))
    await user.type(screen.getByLabelText(/paste a spec/i), contents)
    await user.click(screen.getByRole('button', { name: /visualize spec/i }))

    expect(onSpecLoaded).toHaveBeenCalledWith(contents, 'pasted-spec')
  })

  it('shows an error when paste is submitted empty', async () => {
    const user = userEvent.setup()
    const onSpecLoaded = vi.fn()
    render(
      <InputScreen
        onSpecLoaded={onSpecLoaded}
        onSpecFilesLoaded={vi.fn()}
        onArchiveLoaded={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('tab', { name: /paste spec/i }))
    await user.click(screen.getByRole('button', { name: /visualize spec/i }))

    expect(screen.getByRole('alert')).toHaveTextContent(/paste a spec first/i)
    expect(onSpecLoaded).not.toHaveBeenCalled()
  })

  it('explains when a URL cannot be fetched', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch')),
    )
    const user = userEvent.setup()
    const onSpecLoaded = vi.fn()
    render(
      <InputScreen
        onSpecLoaded={onSpecLoaded}
        onSpecFilesLoaded={vi.fn()}
        onArchiveLoaded={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('tab', { name: /fetch url/i }))
    await user.type(
      screen.getByLabelText(/spec url/i),
      'https://example.com/openapi.yaml',
    )
    await user.click(screen.getByRole('button', { name: /load from url/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/cors/i)
    expect(onSpecLoaded).not.toHaveBeenCalled()
  })

  it('loads the bundled Petstore fixture', async () => {
    const user = userEvent.setup()
    const onSpecLoaded = vi.fn()
    render(
      <InputScreen
        onSpecLoaded={onSpecLoaded}
        onSpecFilesLoaded={vi.fn()}
        onArchiveLoaded={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole('button', { name: /try the petstore example/i }),
    )

    expect(onSpecLoaded).toHaveBeenCalledWith(petstoreSpec, 'petstore.yaml')
  })
})
