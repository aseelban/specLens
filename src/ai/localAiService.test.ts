import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  checkLocalAiSupport,
  LOCAL_AI_ENABLED_KEY,
  localAiService,
  unsupportedMessage,
} from './localAiService.ts'

const mocks = vi.hoisted(() => {
  const engine = {
    chat: {
      completions: {
        create: vi.fn(),
      },
    },
    unload: vi.fn(async () => undefined),
  }
  const create = vi.fn(
    async (
      _modelId: string,
      config?: {
        initProgressCallback?: (report: {
          progress: number
          timeElapsed: number
          text: string
        }) => void
      },
    ) => {
      config?.initProgressCallback?.({
        progress: 0.5,
        timeElapsed: 1.2,
        text: 'Downloading model…',
      })
      config?.initProgressCallback?.({
        progress: 1,
        timeElapsed: 2.4,
        text: 'Done',
      })
      return engine
    },
  )
  return { engine, create }
})

const mockEngine = mocks.engine
const mockCreate = mocks.create

vi.mock('@mlc-ai/web-llm', () => ({
  CreateMLCEngine: mocks.create,
}))

function stubGpu(adapter: unknown) {
  Object.defineProperty(navigator, 'gpu', {
    configurable: true,
    value: { requestAdapter: vi.fn(async () => adapter) },
  })
}

beforeEach(async () => {
  await localAiService.reset()
  localStorage.clear()
  mockCreate.mockClear()
  mockEngine.unload.mockClear()
  stubGpu({})
})

afterEach(async () => {
  await localAiService.reset()
  vi.unstubAllGlobals()
})

describe('LocalAiService', () => {
  it('reports unsupported when WebGPU is unavailable', async () => {
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: undefined,
    })

    const ready = await localAiService.initialize()

    expect(ready).toBe(false)
    expect(localAiService.getState().state).toBe('unsupported')
    expect(localAiService.getState().error).toMatch(/WebGPU/)
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('downloads with progress on explicit init, then becomes ready', async () => {
    const seen: string[] = []
    const unsubscribe = localAiService.subscribe(() => {
      seen.push(localAiService.getState().state)
    })

    const ready = await localAiService.initialize()
    unsubscribe()

    expect(ready).toBe(true)
    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(seen).toContain('downloading')
    expect(seen.at(-1)).toBe('ready')
    expect(localAiService.getState().progress?.percentage).toBe(100)
    expect(localStorage.getItem(LOCAL_AI_ENABLED_KEY)).toBe('true')
    expect(localAiService.hasCachedModel()).toBe(true)
    expect(localAiService.isReady).toBe(true)
  })

  it('streams completion chunks', async () => {
    await localAiService.initialize()

    mockEngine.chat.completions.create.mockResolvedValueOnce(
      (async function* () {
        yield { choices: [{ delta: { content: 'Hello' } }] }
        yield { choices: [{ delta: { content: ' world' } }] }
        yield { choices: [{ delta: {} }] }
      })(),
    )

    let text = ''
    for await (const chunk of localAiService.generateStream([
      { role: 'user', content: 'Hi' },
    ])) {
      text += chunk
    }

    expect(text).toBe('Hello world')
  })

  it('requires activation before generating', async () => {
    await expect(
      (async () => {
        for await (const _chunk of localAiService.generateStream([
          { role: 'user', content: 'Hi' },
        ])) {
          void _chunk
        }
      })(),
    ).rejects.toThrow(/not loaded yet/i)
  })

  it('reports no_webgpu when navigator.gpu is missing', async () => {
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      value: undefined,
    })

    const support = await checkLocalAiSupport()
    expect(support).toMatchObject({ supported: false, reason: 'no_webgpu' })
    expect(unsupportedMessage(support)).toContain(
      'WebGPU Hardware Acceleration Unavailable',
    )
  })

  it('reports no_adapter when requestAdapter returns null', async () => {
    stubGpu(null)

    const support = await checkLocalAiSupport()
    expect(support).toMatchObject({ supported: false, reason: 'no_adapter' })
  })

  it('rejects insufficient shader storage buffer limits before downloading', async () => {
    stubGpu({ limits: { maxStorageBuffersPerShaderStage: 9 } })
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value:
        'Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0',
    })

    const support = await checkLocalAiSupport()
    expect(support).toEqual({
      supported: false,
      reason: 'insufficient_limits',
      currentLimit: 9,
      isFirefox: true,
    })
    expect(unsupportedMessage(support)).toContain('Firefox')

    const ready = await localAiService.initialize()
    expect(ready).toBe(false)
    expect(mockCreate).not.toHaveBeenCalled()
    expect(localAiService.getState().state).toBe('unsupported')
    expect(localAiService.getState().error).toContain('not supported')
  })

  it('accepts the exact required limit of 10', async () => {
    stubGpu({ limits: { maxStorageBuffersPerShaderStage: 10 } })

    const support = await checkLocalAiSupport()
    expect(support.supported).toBe(true)
  })

  it('unloads the model and clears the enabled flag', async () => {
    await localAiService.initialize()
    await localAiService.unloadModel()

    expect(mockEngine.unload).toHaveBeenCalledTimes(1)
    expect(localAiService.getState().state).toBe('idle')
    expect(localAiService.isReady).toBe(false)
    expect(localStorage.getItem(LOCAL_AI_ENABLED_KEY)).toBeNull()
  })
})
