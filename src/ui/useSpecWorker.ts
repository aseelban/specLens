import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DiagramGraphOptions,
  DiagramGraphResult,
} from '../core/diagram.ts'
import type { ApiModel } from '../core/model.ts'
import type { SpecFileInput } from '../core/refs/bundleFiles.ts'

/** A ZIP archive is sent as its own buffer so it is transferred, not copied. */
export type SpecLoadInput = string | SpecFileInput[] | { archive: ArrayBuffer }
import type { ParseError } from '../core/parse.ts'
import {
  isWorkerResponse,
  type WorkerEndpointContextRequest,
  type WorkerLoadRequest,
  type WorkerLayoutRequest,
  type WorkerPhase,
  type WorkerResponse,
} from '../workers/protocol.ts'

export type SpecWorkerStatus = 'idle' | 'loading' | 'ready' | 'error'

export type SpecWorkerProgress = {
  phase: WorkerPhase
  /** Between 0 and 100. */
  percent: number
  message: string
}

export type SpecWorkerLayout = (
  options: DiagramGraphOptions,
) => Promise<DiagramGraphResult>

export type UseSpecWorkerResult = {
  /** Parse, validate, and build a model in the worker. Cancels any older load. */
  load: (input: SpecLoadInput) => void
  /** Stop the worker and return to the empty state. */
  reset: () => void
  status: SpecWorkerStatus
  progress: SpecWorkerProgress | null
  model: ApiModel | null
  error: ParseError[] | null
  /**
   * Lay out a diagram using the worker's cached model. Exposed in addition to
   * the documented `{ load, status, progress, model, error }` surface so the
   * diagram view never runs Dagre on the main thread.
   */
  layoutDiagram: SpecWorkerLayout
  /**
   * Ask the worker for the compact endpoint context JSON (used by the free
   * local AI explainer). Rejects when no spec is loaded in the worker.
   */
  getEndpointContext: (path: string, method: string) => Promise<string>
}

type PendingLayout = {
  resolve: (graph: DiagramGraphResult) => void
  reject: (error: Error) => void
}

type PendingContext = {
  resolve: (contextJson: string) => void
  reject: (error: Error) => void
}

function cancelledError(): Error {
  const error = new Error('The worker request was cancelled.')
  error.name = 'AbortError'
  return error
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useSpecWorker(): UseSpecWorkerResult {
  const [status, setStatus] = useState<SpecWorkerStatus>('idle')
  const [progress, setProgress] = useState<SpecWorkerProgress | null>(null)
  const [model, setModel] = useState<ApiModel | null>(null)
  const [error, setError] = useState<ParseError[] | null>(null)

  const workerRef = useRef<Worker | null>(null)
  const requestCounter = useRef(0)
  const activeLoadId = useRef(0)
  const pendingLayouts = useRef(new Map<number, PendingLayout>())
  const pendingContexts = useRef(new Map<number, PendingContext>())

  const disposeWorker = useCallback(() => {
    const worker = workerRef.current
    workerRef.current = null

    if (worker) worker.terminate()

    for (const pending of pendingLayouts.current.values()) {
      pending.reject(cancelledError())
    }
    pendingLayouts.current.clear()

    for (const pending of pendingContexts.current.values()) {
      pending.reject(cancelledError())
    }
    pendingContexts.current.clear()
  }, [])

  const handleMessage = useCallback((message: WorkerResponse) => {
    if (message.type === 'progress') {
      if (message.id !== activeLoadId.current) return
      setProgress({
        phase: message.phase,
        percent: Math.round(message.percent),
        message: message.message,
      })
      return
    }

    if (message.type === 'load-result') {
      if (message.id !== activeLoadId.current) return

      if (message.ok) {
        setModel(message.model)
        setError(null)
        setProgress(null)
        setStatus('ready')
      } else {
        setModel(null)
        setError(message.errors)
        setProgress(null)
        setStatus('error')
      }
      return
    }

    if (message.type === 'layout-result') {
      const pending = pendingLayouts.current.get(message.id)
      if (!pending) return
      pendingLayouts.current.delete(message.id)

      if (message.ok) {
        pending.resolve(message.graph)
      } else {
        pending.reject(new Error(message.error.message))
      }
      return
    }

    if (message.type === 'endpoint-context-result') {
      const pending = pendingContexts.current.get(message.id)
      if (!pending) return
      pendingContexts.current.delete(message.id)

      if (message.ok) {
        pending.resolve(message.contextJson)
      } else {
        pending.reject(new Error(message.error.message))
      }
      return
    }

    // protocol-error
    if (message.id !== null && pendingLayouts.current.has(message.id)) {
      const pending = pendingLayouts.current.get(message.id)!
      pendingLayouts.current.delete(message.id)
      pending.reject(new Error(message.message))
      return
    }

    if (message.id !== null && pendingContexts.current.has(message.id)) {
      const pending = pendingContexts.current.get(message.id)!
      pendingContexts.current.delete(message.id)
      pending.reject(new Error(message.message))
      return
    }

    if (message.id !== null && message.id !== activeLoadId.current) return

    setModel(null)
    setError([{ message: message.message, path: '$' }])
    setProgress(null)
    setStatus('error')
  }, [])

  const load = useCallback(
    (input: SpecLoadInput) => {
      disposeWorker()

      const id = requestCounter.current + 1
      requestCounter.current = id
      activeLoadId.current = id

      setStatus('loading')
      setProgress({ phase: 'parse', percent: 0, message: 'Starting…' })
      setModel(null)
      setError(null)

      if (typeof Worker === 'undefined') {
        setError([
          {
            message:
              'This browser does not support Web Workers, so the spec cannot be parsed in the background.',
            path: '$',
          },
        ])
        setProgress(null)
        setStatus('error')
        return
      }

      let worker: Worker
      try {
        worker = new Worker(
          new URL('../workers/specWorker.ts', import.meta.url),
          { type: 'module' },
        )
      } catch (cause) {
        setError([
          {
            message: `The spec worker could not start: ${messageOf(cause)}`,
            path: '$',
          },
        ])
        setProgress(null)
        setStatus('error')
        return
      }

      workerRef.current = worker

      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (workerRef.current !== worker) return

        if (!isWorkerResponse(event.data)) {
          setModel(null)
          setError([
            {
              message: 'The spec worker sent an unexpected message.',
              path: '$',
            },
          ])
          setProgress(null)
          setStatus('error')
          return
        }

        handleMessage(event.data)
      }

      worker.onerror = (event: ErrorEvent) => {
        if (workerRef.current !== worker) return

        event.preventDefault()
        worker.terminate()
        if (workerRef.current === worker) workerRef.current = null

        const crashMessage = event.message || 'The spec worker crashed.'

        for (const pending of pendingLayouts.current.values()) {
          pending.reject(new Error(crashMessage))
        }
        pendingLayouts.current.clear()

        for (const pending of pendingContexts.current.values()) {
          pending.reject(new Error(crashMessage))
        }
        pendingContexts.current.clear()

        setModel(null)
        setError([{ message: crashMessage, path: '$' }])
        setProgress(null)
        setStatus('error')
      }

      if (typeof input === 'string') {
        const request: WorkerLoadRequest = { type: 'load', id, raw: input }
        worker.postMessage(request)
      } else if (Array.isArray(input)) {
        const request: WorkerLoadRequest = {
          type: 'load',
          id,
          raw: '',
          files: input,
        }
        worker.postMessage(request)
      } else {
        const request: WorkerLoadRequest = {
          type: 'load',
          id,
          raw: '',
          archive: input.archive,
        }
        worker.postMessage(request, [input.archive])
      }
    },
    [disposeWorker, handleMessage],
  )

  const reset = useCallback(() => {
    requestCounter.current += 1
    activeLoadId.current = 0
    disposeWorker()

    setStatus('idle')
    setProgress(null)
    setModel(null)
    setError(null)
  }, [disposeWorker])

  const layoutDiagram = useCallback<SpecWorkerLayout>((options) => {
    return new Promise<DiagramGraphResult>((resolve, reject) => {
      const worker = workerRef.current
      if (!worker) {
        reject(new Error('Load a spec before laying out the diagram.'))
        return
      }

      const id = requestCounter.current + 1
      requestCounter.current = id
      pendingLayouts.current.set(id, { resolve, reject })

      const request: WorkerLayoutRequest = { type: 'layout', id, options }
      worker.postMessage(request)
    })
  }, [])

  const getEndpointContext = useCallback((path: string, method: string) => {
    return new Promise<string>((resolve, reject) => {
      const worker = workerRef.current
      if (!worker) {
        reject(new Error('Load a spec before requesting endpoint context.'))
        return
      }

      const id = requestCounter.current + 1
      requestCounter.current = id
      pendingContexts.current.set(id, { resolve, reject })

      const request: WorkerEndpointContextRequest = {
        type: 'endpoint-context',
        id,
        path,
        method,
      }
      worker.postMessage(request)
    })
  }, [])

  useEffect(() => {
    return () => {
      disposeWorker()
    }
  }, [disposeWorker])

  return {
    load,
    reset,
    status,
    progress,
    model,
    error,
    layoutDiagram,
    getEndpointContext,
  }
}
