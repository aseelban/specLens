import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_AI_SETTINGS } from '../ai/settings.ts'
import { getProviderOption } from '../ai/providers.ts'
import { AiSettingsDialog } from './AiSettingsDialog.tsx'

const BYOK_SETTINGS = {
  ...DEFAULT_AI_SETTINGS,
  providerId: 'anthropic' as const,
  model: getProviderOption('anthropic')!.defaultModel,
}

function renderDialog() {
  const onClose = vi.fn()
  const onSave = vi.fn()
  const onClearKey = vi.fn()

  render(
    <AiSettingsDialog
      open
      settings={BYOK_SETTINGS}
      onClose={onClose}
      onSave={onSave}
      onClearKey={onClearKey}
    />,
  )

  return { onClose, onSave, onClearKey }
}

describe('AiSettingsDialog', () => {
  it('shows the privacy notice and all providers', () => {
    renderDialog()

    expect(
      screen.getByText(
        /Your key and spec go directly from your browser to the provider you choose\. Nothing passes through our servers\./,
      ),
    ).toBeInTheDocument()

    const provider = screen.getByLabelText('Provider') as HTMLSelectElement
    const values = Array.from(provider.options).map((option) => option.value)

    expect(values).toEqual([
      'anthropic',
      'openai',
      'google',
      'openrouter',
      'custom',
    ])
  })

  it('saves with an empty key (cleared) and saves the remember choice', async () => {
    const user = userEvent.setup()
    const { onSave, onClearKey } = renderDialog()

    // Saving with no key must succeed: it clears any stored key.
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(onClearKey).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith({
      providerId: 'anthropic',
      apiKey: '',
      model: 'claude-sonnet-4-6',
      baseUrl: '',
      remember: false,
    })
    expect(screen.queryByRole('alert')).toBeNull()

    await user.type(screen.getByLabelText('API key'), 'sk-test')
    await user.click(
      screen.getByRole('checkbox', { name: /remember on this device/i }),
    )
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSave).toHaveBeenLastCalledWith({
      providerId: 'anthropic',
      apiKey: 'sk-test',
      model: 'claude-sonnet-4-6',
      baseUrl: '',
      remember: true,
    })
  })

  it('clears the key on Clear + Save without a validation error', async () => {
    const user = userEvent.setup()
    const { onSave, onClearKey } = renderDialog()

    await user.type(screen.getByLabelText('API key'), 'sk-to-remove')
    await user.click(screen.getByRole('button', { name: 'Clear key' }))
    expect(screen.getByLabelText('API key')).toHaveValue('')

    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(onClearKey).toHaveBeenCalled()
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: '', remember: false }),
    )
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows model prices in the dropdown and details for the selection', () => {
    renderDialog()

    const modelSelect = screen.getByLabelText('Model') as HTMLSelectElement
    const labels = Array.from(modelSelect.options).map(
      (option) => option.textContent ?? '',
    )

    // Anthropic default (Sonnet 4.6) is $3 in / $15 out per 1M tokens.
    expect(labels.some((label) => label.includes('$3 in / $15 out'))).toBe(true)
    expect(screen.getByText(/Input \$3 \/ 1M tokens/)).toBeInTheDocument()
    expect(screen.getByText(/Output \$15 \/ 1M tokens/)).toBeInTheDocument()
  })

  it('reveals a text input when a custom model is chosen', async () => {
    const user = userEvent.setup()
    const { onSave } = renderDialog()

    await user.selectOptions(screen.getByLabelText('Model'), '__custom__')
    const customInput = screen.getByLabelText('Custom model ID')
    expect(customInput).toBeInTheDocument()

    await user.type(customInput, 'my-model-1')
    await user.type(screen.getByLabelText('API key'), 'sk-test')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'my-model-1' }),
    )
  })

  it('switches to Free Local AI mode with the opt-in card', async () => {
    // Stub a capable WebGPU adapter so the strict limits check passes.
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: {
        requestAdapter: async () => ({
          limits: { maxStorageBuffersPerShaderStage: 16 },
        }),
      },
    })

    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole('button', { name: /Free Local AI/ }))

    expect(
      await screen.findByText(/one-time ~1\.1GB download/),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Activate & Download Model' }),
    ).toBeInTheDocument()
    // BYOK fields are hidden in free mode.
    expect(screen.queryByLabelText('API key')).toBeNull()
  })

  it('shows the free-key tip in BYOK mode', () => {
    renderDialog()

    expect(
      screen.getByText(/free API key with no credit card required/i),
    ).toBeInTheDocument()
  })

  it('shows the WebGPU warning and BYOK switch when unsupported', async () => {
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: undefined,
    })

    const user = userEvent.setup()
    renderDialog()

    await user.click(screen.getByRole('button', { name: /Free Local AI/ }))

    // jsdom has no navigator.gpu, so the strict check fails with no_webgpu.
    expect(
      await screen.findByText('WebGPU Hardware Acceleration Unavailable'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Switch to API Key (BYOK)' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Activate & Download Model' }),
    ).toBeNull()
  })

  it('reveals the custom base URL and clears keys', async () => {
    const user = userEvent.setup()
    const { onClearKey } = renderDialog()

    await user.selectOptions(screen.getByLabelText('Provider'), 'custom')
    expect(screen.getByLabelText('Custom base URL')).toBeInTheDocument()

    await user.type(screen.getByLabelText('API key'), 'secret')
    await user.click(screen.getByRole('button', { name: 'Clear key' }))

    expect(onClearKey).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('API key')).toHaveValue('')
  })
})
