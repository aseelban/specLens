import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assertSafeRemoteUrl,
  clearRemoteCache,
  createRemoteLoader,
  REMOTE_LIMITS,
  RemoteRefError,
} from './remoteFetch.ts'

describe('assertSafeRemoteUrl', () => {
  it.each([
    'http://localhost/spec.yaml',
    'https://intranet.local/spec.yaml',
    'https://service.internal/spec.yaml',
    'https://intranet/spec.yaml',
    'http://127.0.0.1/spec.yaml',
    'http://10.1.2.3/spec.yaml',
    'http://172.16.0.5/spec.yaml',
    'http://192.168.0.1/spec.yaml',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/spec.yaml',
    'https://user:pass@example.com/spec.yaml',
    'ftp://example.com/spec.yaml',
  ])('refuses %s', (url) => {
    expect(() => assertSafeRemoteUrl(url)).toThrow(RemoteRefError)
  })

  it('allows public http and https addresses', () => {
    expect(
      assertSafeRemoteUrl('https://api.example.com/v2/openapi.yaml').hostname,
    ).toBe('api.example.com')
    expect(assertSafeRemoteUrl('http://93.184.216.34/spec.yaml').hostname).toBe(
      '93.184.216.34',
    )
  })
})

describe('createRemoteLoader', () => {
  beforeEach(() => clearRemoteCache())

  it('fetches without credentials and returns the text', async () => {
    const fetch = vi.fn(
      async () => new Response('type: string\n', { status: 200 }),
    )
    const load = createRemoteLoader({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })

    expect(await load('https://api.example.com/schema.yaml')).toBe(
      'type: string\n',
    )
    expect(fetch).toHaveBeenCalledWith(
      'https://api.example.com/schema.yaml',
      expect.objectContaining({ credentials: 'omit' }),
    )
  })

  it('caches successful responses for the TTL', async () => {
    const fetch = vi.fn(async () => new Response('a: 1', { status: 200 }))
    const load = createRemoteLoader({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })

    await load('https://api.example.com/a.yaml')
    await load('https://api.example.com/a.yaml')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports HTTP errors clearly', async () => {
    const load = createRemoteLoader({
      fetch: (async () =>
        new Response('', {
          status: 404,
        })) as unknown as typeof globalThis.fetch,
    })
    await expect(load('https://api.example.com/missing.yaml')).rejects.toThrow(
      'HTTP 404',
    )
  })

  it('stops reading responses larger than the size limit', async () => {
    const big = 'x'.repeat(REMOTE_LIMITS.maxBytes + 1)
    const load = createRemoteLoader({
      fetch: (async () =>
        new Response(big, {
          status: 200,
        })) as unknown as typeof globalThis.fetch,
    })
    await expect(load('https://api.example.com/huge.yaml')).rejects.toThrow(
      'larger than',
    )
  })

  it('refuses to fetch private addresses', async () => {
    const fetch = vi.fn()
    const load = createRemoteLoader({
      fetch: fetch as unknown as typeof globalThis.fetch,
    })
    await expect(load('http://10.0.0.5/spec.yaml')).rejects.toThrow(
      RemoteRefError,
    )
    expect(fetch).not.toHaveBeenCalled()
  })
})
