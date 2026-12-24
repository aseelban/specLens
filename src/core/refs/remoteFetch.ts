/**
 * Fetch remote `$ref` targets (http/https) with SSRF and resource limits.
 *
 * Runs in the spec worker. The browser's own CORS rules still apply on top of
 * these checks. The browser follows redirects itself, so the final URL is
 * re-checked after the response arrives (the request has already been sent by
 * then); this is the strongest guard available without a server.
 */

export const REMOTE_LIMITS = {
  /** Largest single referenced file. */
  maxBytes: 10_000_000,
  /** Total bytes fetched for one import. */
  maxTotalBytes: 60_000_000,
  timeoutMs: 15_000,
  maxRequests: 5_000,
  /** Parallel requests per level of references. */
  concurrency: 10,
  cacheTtlMs: 10 * 60_000,
} as const

export class RemoteRefError extends Error {}

type CacheEntry = { text: string; storedAt: number }
const cache = new Map<string, CacheEntry>()

export function clearRemoteCache(): void {
  cache.clear()
}

function isPrivateIPv4(host: string): boolean {
  const parts = host.split('.').map(Number)
  const [a, b] = parts as [number, number, number, number]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && b === 0)
  )
}

const LOCAL_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
  '.lan',
]

/** Throws RemoteRefError unless the URL is an allowed public http(s) address. */
export function assertSafeRemoteUrl(input: string): URL {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new RemoteRefError(`"${input}" is not a valid URL.`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new RemoteRefError(
      `"${input}" uses ${url.protocol} which is not supported for references. Use http or https.`,
    )
  }
  if (url.username || url.password) {
    throw new RemoteRefError(
      `"${input}" contains credentials. Remove them; references are fetched without login details.`,
    )
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  const blocked = (reason: string) =>
    new RemoteRefError(
      `Reference "${input}" points to ${reason}, which SpecLens will not fetch.`,
    )

  if (host.includes(':')) throw blocked('an IPv6 address')
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    if (isPrivateIPv4(host)) throw blocked('a private or local network address')
    return url
  }
  if (
    host === 'localhost' ||
    LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw blocked('a local host')
  }
  if (!host.includes('.')) throw blocked('a single-label (intranet) host')
  return url
}

async function readLimited(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new RemoteRefError(
      `A referenced file is larger than ${formatBytes(maxBytes)}.`,
    )
  }
  if (!response.body) {
    const text = await response.text()
    if (text.length > maxBytes) {
      throw new RemoteRefError(
        `A referenced file is larger than ${formatBytes(maxBytes)}.`,
      )
    }
    return text
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let received = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    if (received > maxBytes) {
      await reader.cancel()
      throw new RemoteRefError(
        `A referenced file is larger than ${formatBytes(maxBytes)}.`,
      )
    }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

function formatBytes(bytes: number): string {
  return `${Math.round(bytes / 1_000_000)} MB`
}

export type RemoteLoader = (url: string) => Promise<string>

/**
 * One loader per import: it counts requests for that import and shares a
 * short-lived cache, so a target referenced many times is fetched once.
 */
export function createRemoteLoader(
  options: { fetch?: typeof fetch; now?: () => number } = {},
): RemoteLoader {
  const fetchImpl = options.fetch ?? fetch
  const now = options.now ?? Date.now
  let requests = 0
  let totalBytes = 0

  return async (input) => {
    const url = assertSafeRemoteUrl(input)
    const key = url.href

    const cached = cache.get(key)
    if (cached && now() - cached.storedAt < REMOTE_LIMITS.cacheTtlMs) {
      return cached.text
    }

    if (requests >= REMOTE_LIMITS.maxRequests) {
      throw new RemoteRefError(
        `More than ${REMOTE_LIMITS.maxRequests} remote references were needed. Bundle the spec or upload its files instead.`,
      )
    }
    requests += 1

    let response: Response
    try {
      response = await fetchImpl(key, {
        credentials: 'omit',
        redirect: 'follow',
        signal: AbortSignal.timeout(REMOTE_LIMITS.timeoutMs),
        headers: {
          Accept: 'application/yaml, application/json, text/yaml, */*',
        },
      })
    } catch (cause) {
      const reason =
        cause instanceof Error && cause.name === 'TimeoutError'
          ? `timed out after ${REMOTE_LIMITS.timeoutMs / 1000} seconds`
          : 'could not be reached (network error or blocked by CORS)'
      throw new RemoteRefError(`Fetching "${key}" ${reason}.`)
    }

    if (!response.ok) {
      throw new RemoteRefError(
        `Fetching "${key}" failed with HTTP ${response.status}.`,
      )
    }
    if (response.url) assertSafeRemoteUrl(response.url)

    const text = await readLimited(response, REMOTE_LIMITS.maxBytes)
    totalBytes += text.length
    if (totalBytes > REMOTE_LIMITS.maxTotalBytes) {
      throw new RemoteRefError(
        `The referenced files add up to more than ${formatBytes(REMOTE_LIMITS.maxTotalBytes)}. Bundle the spec or upload its files instead.`,
      )
    }
    cache.set(key, { text, storedAt: now() })
    return text
  }
}
