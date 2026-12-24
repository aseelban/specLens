/**
 * Typed message protocol shared by the spec Web Worker and the React hook.
 *
 * Keeping the protocol (and its runtime guards) in a plain module means both
 * sides can be tested without instantiating a real Worker.
 */

import type {
  DiagramGraphOptions,
  DiagramGraphResult,
} from '../core/diagram.ts'
import type { ApiModel } from '../core/model.ts'
import type { ParseError } from '../core/parse.ts'
import type { SpecFileInput } from '../core/refs/bundleFiles.ts'

export type WorkerLoadRequest = {
  type: 'load'
  id: number
  raw: string
  /** Uploaded files (or a single URL-fetched document); `raw` is then unused. */
  files?: SpecFileInput[]
  /** ZIP archive bytes of spec files; `raw` and `files` are then unused. */
  archive?: ArrayBuffer
}

export type WorkerLayoutRequest = {
  type: 'layout'
  id: number
  options: DiagramGraphOptions
}

export type WorkerEndpointContextRequest = {
  type: 'endpoint-context'
  id: number
  path: string
  method: string
}

export type WorkerRequest =
  WorkerLoadRequest | WorkerLayoutRequest | WorkerEndpointContextRequest

export type WorkerPhase = 'parse' | 'build-model' | 'layout' | 'done'

export type WorkerProgressMessage = {
  type: 'progress'
  id: number
  phase: WorkerPhase
  /** Between 0 and 100. */
  percent: number
  message: string
}

export type WorkerLoadResponse =
  | {
      type: 'load-result'
      id: number
      ok: true
      model: ApiModel
    }
  | {
      type: 'load-result'
      id: number
      ok: false
      errors: ParseError[]
    }

export type WorkerLayoutResponse =
  | {
      type: 'layout-result'
      id: number
      ok: true
      graph: DiagramGraphResult
    }
  | {
      type: 'layout-result'
      id: number
      ok: false
      error: { message: string; path?: string }
    }

export type WorkerEndpointContextResponse =
  | {
      type: 'endpoint-context-result'
      id: number
      ok: true
      contextJson: string
    }
  | {
      type: 'endpoint-context-result'
      id: number
      ok: false
      error: { message: string; path?: string }
    }

/** Sent when a message cannot be understood at all. */
export type WorkerProtocolError = {
  type: 'protocol-error'
  /** `null` when the message did not contain a usable request id. */
  id: number | null
  message: string
}

export type WorkerResponse =
  | WorkerProgressMessage
  | WorkerLoadResponse
  | WorkerLayoutResponse
  | WorkerEndpointContextResponse
  | WorkerProtocolError

const WORKER_PHASES: readonly WorkerPhase[] = [
  'parse',
  'build-model',
  'layout',
  'done',
]

/* -------------------------------------------------------------------------- */
/* Guards                                                                     */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRequestId(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  )
}

export function isDiagramGraphOptions(
  value: unknown,
): value is DiagramGraphOptions {
  if (!isRecord(value)) return false
  if (value.mode !== 'schemas' && value.mode !== 'endpoints') return false

  if (value.tag !== undefined && typeof value.tag !== 'string') return false

  if (value.focus !== undefined) {
    if (!isRecord(value.focus)) return false
    if (typeof value.focus.schema !== 'string') return false
    if (
      typeof value.focus.depth !== 'number' ||
      !Number.isFinite(value.focus.depth)
    ) {
      return false
    }
  }

  return true
}

export function isWorkerRequest(value: unknown): value is WorkerRequest {
  if (!isRecord(value) || !isRequestId(value.id)) return false

  if (value.type === 'load') return typeof value.raw === 'string'
  if (value.type === 'layout') return isDiagramGraphOptions(value.options)
  if (value.type === 'endpoint-context') {
    return typeof value.path === 'string' && typeof value.method === 'string'
  }

  return false
}

function isGraphNode(value: unknown): boolean {
  if (!isRecord(value) || typeof value.id !== 'string') return false
  if (!isRecord(value.position)) return false
  return Number.isFinite(value.position.x) && Number.isFinite(value.position.y)
}

function isGraphEdge(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.source === 'string' &&
    typeof value.target === 'string'
  )
}

function isDiagramGraphResult(value: unknown): value is DiagramGraphResult {
  if (!isRecord(value)) return false
  if (!Array.isArray(value.nodes) || !value.nodes.every(isGraphNode)) {
    return false
  }
  if (!Array.isArray(value.edges) || !value.edges.every(isGraphEdge)) {
    return false
  }
  if (typeof value.truncated !== 'boolean') return false
  if (value.warning !== undefined && typeof value.warning !== 'string') {
    return false
  }
  return true
}

function isApiModel(value: unknown): value is ApiModel {
  return (
    isRecord(value) &&
    isRecord(value.info) &&
    Array.isArray(value.servers) &&
    Array.isArray(value.tags) &&
    Array.isArray(value.endpoints) &&
    isRecord(value.schemas) &&
    isRecord(value.securitySchemes)
  )
}

function isParseError(value: unknown): value is ParseError {
  return (
    isRecord(value) &&
    typeof value.message === 'string' &&
    typeof value.path === 'string'
  )
}

function isWorkerProgressMessage(
  value: Record<string, unknown>,
): value is WorkerProgressMessage {
  return (
    isRequestId(value.id) &&
    typeof value.phase === 'string' &&
    (WORKER_PHASES as readonly string[]).includes(value.phase) &&
    typeof value.percent === 'number' &&
    Number.isFinite(value.percent) &&
    value.percent >= 0 &&
    value.percent <= 100 &&
    typeof value.message === 'string'
  )
}

export function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (!isRecord(value) || typeof value.type !== 'string') return false

  if (value.type === 'progress') return isWorkerProgressMessage(value)

  if (value.type === 'load-result') {
    if (!isRequestId(value.id) || typeof value.ok !== 'boolean') return false
    if (value.ok) return isApiModel(value.model)
    return Array.isArray(value.errors) && value.errors.every(isParseError)
  }

  if (value.type === 'layout-result') {
    if (!isRequestId(value.id) || typeof value.ok !== 'boolean') return false
    if (value.ok) return isDiagramGraphResult(value.graph)
    return isRecord(value.error) && typeof value.error.message === 'string'
  }

  if (value.type === 'endpoint-context-result') {
    if (!isRequestId(value.id) || typeof value.ok !== 'boolean') return false
    if (value.ok) return typeof value.contextJson === 'string'
    return isRecord(value.error) && typeof value.error.message === 'string'
  }

  if (value.type === 'protocol-error') {
    return (
      (value.id === null || isRequestId(value.id)) &&
      typeof value.message === 'string'
    )
  }

  return false
}
