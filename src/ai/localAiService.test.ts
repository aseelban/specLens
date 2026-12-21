import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_AI_ENABLED_KEY, localAiService } from './localAiService.ts'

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

  it('unloads the model and clears the enabled flag', async () => {
    await localAiService.initialize()
    await localAiService.unloadModel()

    expect(mockEngine.unload).toHaveBeenCalledTimes(1)
    expect(localAiService.getState().state).toBe('idle')
    expect(localAiService.isReady).toBe(false)
    expect(localStorage.getItem(LOCAL_AI_ENABLED_KEY)).toBeNull()
  })
})
