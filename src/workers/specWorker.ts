/**
 * Vite module worker that runs the expensive spec pipeline off the main thread.
 *
 * `specWorker.ts` is intentionally thin: parsing, model building, and diagram
 * layout all live in pure `src/core` modules. The worker only translates
 * requests into progress events and typed responses.
 */

import { extractEndpointContext } from '../ai/swaggerChunker.ts'
import { buildModel } from '../core/buildModel.ts'
import { buildDiagramGraph } from '../core/diagram.ts'
import type { ApiModel } from '../core/model.ts'
import { parseSpec } from '../core/parse.ts'
import { resolveSpecInput, type SpecInput } from '../core/import/loadSpec.ts'
import { createRemoteLoader } from '../core/refs/remoteFetch.ts'
import {
  isWorkerRequest,
  type WorkerEndpointContextRequest,
  type WorkerLayoutRequest,
  type WorkerLoadRequest,
  type WorkerPhase,
  type WorkerResponse,
} from './protocol.ts'

type WorkerScope = {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  postMessage: (message: WorkerResponse) => void
}

const scope = self as unknown as WorkerScope

/** The most recently loaded model, cached for layout requests. */
let cachedModel: ApiModel | null = null
/** The parsed spec, cached for endpoint-context (local AI) requests. */
let cachedSpec: unknown = null
/** Requests with an older id are ignored after a newer load starts. */
let activeLoadId = 0

function post(message: WorkerResponse): void {
  scope.postMessage(message)
}

function progress(
  id: number,
  phase: WorkerPhase,
  percent: number,
  message: string,
): void {
  post({
    type: 'progress',
    id,
    phase,
    percent: Math.max(0, Math.min(100, percent)),
    message,
  })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function handleLoad(request: WorkerLoadRequest): Promise<void> {
  const { id } = request
  cachedModel = null
  cachedSpec = null

  const isCurrent = () => activeLoadId === id
  const report = (
    phase: WorkerPhase,
    percent: number,
    message: string,
  ): void => {
    if (isCurrent()) progress(id, phase, percent, message)
  }

  try {
    report('parse', 2, 'Reading the document…')

    const input: SpecInput = request.archive
      ? { archive: new Uint8Array(request.archive) }
      : request.files && request.files.length > 0
        ? request.files
        : request.raw

    const resolved = await resolveSpecInput(input, {
      fetchRemote: createRemoteLoader(),
    })
    if (!isCurrent()) return
    if (!resolved.ok) {
      post({ type: 'load-result', id, ok: false, errors: resolved.errors })
      return
    }

    const parsed = await parseSpec(resolved.raw, (event) => {
      // Parse progress is 0..1; reserve 3..58% of the load for it.
      report('parse', 3 + event.progress * 55, event.message)
    })

    if (!isCurrent()) return

    if (!parsed.ok) {
      post({ type: 'load-result', id, ok: false, errors: parsed.errors })
      return
    }

    report('build-model', 60, 'Building the API model…')
    const model = buildModel(parsed.spec, (event) => {
      // Model progress is 0..1; reserve 60..98% of the load for it.
      report('build-model', 60 + event.progress * 38, event.message)
    })

    if (!isCurrent()) return

    cachedModel = model
    cachedSpec = parsed.spec
    report('done', 100, 'Ready.')
    post({ type: 'load-result', id, ok: true, model })
  } catch (error) {
    if (!isCurrent()) return
    post({
      type: 'load-result',
      id,
      ok: false,
      errors: [
        {
          message: `The spec could not be loaded: ${errorMessage(error)}`,
          path: '$',
        },
      ],
    })
  }
}

function handleLayout(request: WorkerLayoutRequest): void {
  const { id } = request

  if (!cachedModel) {
    post({
      type: 'layout-result',
      id,
      ok: false,
      error: {
        message: 'No spec is loaded in the worker yet.',
        path: '$',
      },
    })
    return
  }

  progress(id, 'layout', 2, 'Laying out the diagram…')

  try {
    const graph = buildDiagramGraph(cachedModel, request.options)
    post({ type: 'layout-result', id, ok: true, graph })
  } catch (error) {
    post({
      type: 'layout-result',
      id,
      ok: false,
      error: {
        message: `The diagram could not be laid out: ${errorMessage(error)}`,
        path: '$',
      },
    })
  }
}

function handleEndpointContext(request: WorkerEndpointContextRequest): void {
  const { id } = request

  if (!cachedSpec) {
    post({
      type: 'endpoint-context-result',
      id,
      ok: false,
      error: {
        message: 'No spec is loaded in the worker yet.',
        path: '$',
      },
    })
    return
  }

  try {
    const contextJson = extractEndpointContext(
      cachedSpec,
      request.path,
      request.method,
    )
    post({ type: 'endpoint-context-result', id, ok: true, contextJson })
  } catch (error) {
    post({
      type: 'endpoint-context-result',
      id,
      ok: false,
      error: {
        message: `The endpoint context could not be built: ${errorMessage(error)}`,
        path: '$',
      },
    })
  }
}

scope.onmessage = (event: MessageEvent<unknown>) => {
  const request = event.data

  if (!isWorkerRequest(request)) {
    const maybeId =
      typeof request === 'object' &&
      request !== null &&
      'id' in request &&
      typeof (request as { id: unknown }).id === 'number'
        ? (request as { id: number }).id
        : null

    post({
      type: 'protocol-error',
      id: maybeId,
      message: 'The spec worker received an invalid request.',
    })
    return
  }

  if (request.type === 'load') {
    activeLoadId = request.id
    void handleLoad(request)
    return
  }

  if (request.type === 'endpoint-context') {
    handleEndpointContext(request)
    return
  }

  handleLayout(request)
}
