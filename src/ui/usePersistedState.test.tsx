import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ApiModel } from '../core/model.ts'
import { modelCacheKey } from './modelKey.ts'
import { createSpeclensQueryClient } from './queryClient.ts'
import { hashString, usePersistedState } from './usePersistedState.ts'

function wrapper(client = createSpeclensQueryClient()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

describe('usePersistedState', () => {
  it('returns the initial value and applies updates', async () => {
    const { result } = renderHook(
      () => usePersistedState<string>(['ui', 'test'], 'initial'),
      { wrapper: wrapper() },
    )

    await act(async () => {})
    expect(result.current[0]).toBe('initial')

    act(() => result.current[1]('updated'))
    await waitFor(() => expect(result.current[0]).toBe('updated'))

    act(() => result.current[1]((previous) => previous + '!'))

    // Flush any in-flight initial fetch; it must not clobber the update.
    await act(async () => {})
    await waitFor(() => expect(result.current[0]).toBe('updated!'))
  })

  it('keeps the value when remounted with the same client (tab switch)', async () => {
    const client = createSpeclensQueryClient()
    const first = renderHook(
      () => usePersistedState<string>(['ui', 'tab'], 'details'),
      { wrapper: wrapper(client) },
    )

    await act(async () => {})
    act(() => first.result.current[1]('diagram'))
    await waitFor(() => expect(first.result.current[0]).toBe('diagram'))
    first.unmount()

    const second = renderHook(
      () => usePersistedState<string>(['ui', 'tab'], 'details'),
      { wrapper: wrapper(client) },
    )

    expect(second.result.current[0]).toBe('diagram')
  })
})

describe('modelCacheKey', () => {
  const base: ApiModel = {
    info: { title: 'API', version: '1' },
    servers: [],
    tags: [],
    endpoints: [
      {
        id: 'a',
        method: 'get',
        path: '/a',
        tags: [],
        parameters: [],
        responses: {},
        security: [],
        deprecated: false,
      },
    ],
    schemas: {},
    securitySchemes: {},
  }

  it('is stable for the same spec and differs for another', () => {
    expect(modelCacheKey(base)).toBe(modelCacheKey({ ...base }))
    expect(
      modelCacheKey({
        ...base,
        endpoints: [{ ...base.endpoints[0]!, path: '/different' }],
      }),
    ).not.toBe(modelCacheKey(base))
  })
})

describe('hashString', () => {
  it('is deterministic', () => {
    expect(hashString('hello')).toBe(hashString('hello'))
    expect(hashString('hello')).not.toBe(hashString('world'))
  })
})
