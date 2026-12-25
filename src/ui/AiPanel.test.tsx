import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import petstore from '../../tests/fixtures/petstore-3.0.yaml?raw'
import { localAiService } from '../ai/localAiService.ts'
import { LOCAL_MODEL_ID } from '../ai/models.ts'
import { DEFAULT_AI_SETTINGS } from '../ai/settings.ts'
import { buildModel } from '../core/buildModel.ts'
import type { ApiModel } from '../core/model.ts'
import { parseSpec } from '../core/parse.ts'
import { AiPanel } from './AiPanel.tsx'
import { createSpeclensQueryClient } from './queryClient.ts'

const providerMock = vi.hoisted(() => ({
  complete: vi.fn(),
}))

vi.mock('../ai/providers.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ai/providers.ts')>()
  return {
    ...actual,
    createAiProvider: vi.fn(() => ({
      id: 'local',
      name: 'Local test provider',
      complete: providerMock.complete,
    })),
  }
})

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async () => ({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"></svg>',
    })),
  },
}))

async function loadModel(raw: string): Promise<ApiModel> {
  const result = await parseSpec(raw)
  if (!result.ok) {
    throw new Error(result.errors.map((error) => error.message).join(' | '))
  }
  return buildModel(result.spec)
}

const model = await loadModel(petstore)

afterEach(() => {
  vi.restoreAllMocks()
  providerMock.complete.mockReset()
})

describe('AiPanel streaming loader', () => {
  it('hides raw streaming JSON behind the lattice loader and fades in the result', async () => {
    vi.spyOn(localAiService, 'isReady', 'get').mockReturnValue(true)
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    providerMock.complete.mockImplementation(async function* () {
      yield '{"flows":[{"name":"Adopt a pet","steps":[{"title":"List","endpoint":"GET /pets"},'
      await gate
      yield '{"title":"Create","endpoint":"POST /pets"}]}]}'
    })

    const user = userEvent.setup()
    render(
      <QueryClientProvider client={createSpeclensQueryClient()}>
        <AiPanel
          parsedSpec={model}
          aiSettings={{
            ...DEFAULT_AI_SETTINGS,
            providerId: 'local',
            model: LOCAL_MODEL_ID,
          }}
          onOpenSettings={vi.fn()}
        />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Suggest user flows' }))
    await user.click(screen.getByRole('button', { name: 'Generate' }))
    await user.click(
      await screen.findByRole('button', { name: 'Send to provider' }),
    )

    expect(
      await screen.findByText('Synthesizing workflow diagram...'),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('"flows"')
    expect(document.body.textContent).not.toContain('"endpoint"')

    await waitFor(() =>
      expect(
        screen.getByText('Drafting workflow: Adopt a pet'),
      ).toBeInTheDocument(),
    )

    release()

    await waitFor(
      () => expect(screen.getByText('Adopt a pet')).toBeInTheDocument(),
      { timeout: 2_000 },
    )
    await waitFor(
      () =>
        expect(
          screen.queryByText('Synthesizing workflow diagram...'),
        ).not.toBeInTheDocument(),
      { timeout: 2_000 },
    )
    expect(screen.getByText('List')).toBeInTheDocument()
  })
})
