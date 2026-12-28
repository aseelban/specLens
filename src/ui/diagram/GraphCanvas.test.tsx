import { render, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EndpointGraphNode } from '../../core/graph.ts'
import {
  ACTIVE_ENDPOINT_ZOOM,
  GraphCanvas,
  type GraphCanvasProps,
} from './GraphCanvas.tsx'

const flow = vi.hoisted(() => ({
  fitView: vi.fn(() => Promise.resolve(true)),
  setCenter: vi.fn(() => Promise.resolve(true)),
  getInternalNode: vi.fn(),
}))

vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ReactFlowProvider: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
  useReactFlow: () => flow,
}))

const endpointNode: EndpointGraphNode = {
  id: 'endpoint:getPet',
  type: 'endpoint',
  position: { x: 40, y: 10 },
  width: 220,
  height: 56,
  data: {
    kind: 'endpoint',
    endpointId: 'getPet',
    method: 'get',
    path: '/pets/{petId}',
    summary: 'Get a pet by id',
    tags: ['pets'],
    schemaNames: [],
  },
}

function renderCanvas(overrides: Partial<GraphCanvasProps> = {}) {
  return render(
    <GraphCanvas
      nodes={[endpointNode]}
      edges={[]}
      dark={false}
      fitViewSignature="endpoints:all:1"
      onNodeClick={() => undefined}
      onNodeDoubleClick={() => undefined}
      onPaneClick={() => undefined}
      {...overrides}
    />,
  )
}

beforeEach(() => {
  flow.fitView.mockClear()
  flow.setCenter.mockClear()
  flow.getInternalNode.mockReset()
  flow.getInternalNode.mockReturnValue({
    internals: { positionAbsolute: { x: 100, y: 50 } },
    measured: { width: 220, height: 56 },
  })
})

describe('GraphCanvas viewport', () => {
  it('centers the active endpoint and zooms in 3x', async () => {
    renderCanvas({ zoomNodeId: 'endpoint:getPet' })

    await waitFor(() => {
      expect(flow.setCenter).toHaveBeenCalledWith(210, 78, {
        zoom: ACTIVE_ENDPOINT_ZOOM,
        duration: 300,
      })
    })
    expect(ACTIVE_ENDPOINT_ZOOM).toBe(3)
    expect(flow.fitView).not.toHaveBeenCalled()
  })

  it('fits the diagram when no endpoint is active', async () => {
    renderCanvas({ zoomNodeId: null })

    await waitFor(() => {
      expect(flow.fitView).toHaveBeenCalledWith({
        padding: 0.16,
        duration: 250,
      })
    })
    expect(flow.setCenter).not.toHaveBeenCalled()
  })

  it('keeps the current viewport when focus moves to a non-endpoint node', async () => {
    const { rerender } = renderCanvas({ zoomNodeId: 'endpoint:getPet' })
    await waitFor(() => expect(flow.setCenter).toHaveBeenCalled())
    flow.fitView.mockClear()
    flow.setCenter.mockClear()

    rerender(
      <GraphCanvas
        nodes={[endpointNode]}
        edges={[]}
        dark={false}
        fitViewSignature="endpoints:all:1"
        zoomNodeId={null}
        onNodeClick={() => undefined}
        onNodeDoubleClick={() => undefined}
        onPaneClick={() => undefined}
      />,
    )
    await new Promise((resolve) => window.setTimeout(resolve, 40))

    expect(flow.fitView).not.toHaveBeenCalled()
    expect(flow.setCenter).not.toHaveBeenCalled()
  })
})
