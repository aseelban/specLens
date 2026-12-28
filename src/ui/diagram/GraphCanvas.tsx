import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useEffect, useRef } from 'react'
import type {
  EndpointNodeData,
  GraphEdge,
  GraphNode,
} from '../../core/graph.ts'
import { methodAccent } from '../methodStyles.ts'
import { EndpointNode } from './nodes/EndpointNode.tsx'
import { SchemaNode } from './nodes/SchemaNode.tsx'
import { TagNode } from './nodes/TagNode.tsx'

const nodeTypes = {
  schema: SchemaNode,
  endpoint: EndpointNode,
  tag: TagNode,
} as unknown as NodeTypes

/** Zoom applied to the currently active endpoint box. */
export const ACTIVE_ENDPOINT_ZOOM = 3
const VIEWPORT_DURATION = 300

/**
 * Controls the viewport when the graph or the active endpoint changes.
 *
 * - An active endpoint is centered and zoomed in 3× so its box is readable.
 * - If the active selection is cleared or a non-endpoint node is focused, the
 *   current viewport is kept (no unexpected jump).
 * - Graph/filter changes without an active endpoint fit the whole diagram.
 */
function ViewportController({
  signature,
  zoomNodeId,
}: {
  signature: string
  zoomNodeId: string | null
}) {
  const { fitView, setCenter, getInternalNode } = useReactFlow()
  const previousSignatureRef = useRef<string | null>(null)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const signatureChanged = previousSignatureRef.current !== signature
      previousSignatureRef.current = signature

      if (zoomNodeId) {
        const node = getInternalNode(zoomNodeId)
        if (node) {
          const width = node.measured.width ?? node.width ?? 0
          const height = node.measured.height ?? node.height ?? 0
          void setCenter(
            node.internals.positionAbsolute.x + width / 2,
            node.internals.positionAbsolute.y + height / 2,
            { zoom: ACTIVE_ENDPOINT_ZOOM, duration: VIEWPORT_DURATION },
          )
          return
        }
      }

      if (signatureChanged) {
        void fitView({ padding: 0.16, duration: 250 })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [signature, zoomNodeId, fitView, setCenter, getInternalNode])

  return null
}

function minimapNodeColor(node: Node): string {
  if (node.type === 'schema') return '#0ea5e9'
  if (node.type === 'tag') return '#94a3b8'

  const method = (node.data as EndpointNodeData | undefined)?.method
  return method ? methodAccent[method] : '#64748b'
}

export type GraphCanvasProps = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  dark: boolean
  fitViewSignature: string
  /** Endpoint node to center and zoom in on; null keeps the current viewport. */
  zoomNodeId?: string | null
  onNodeClick: NodeMouseHandler
  onNodeDoubleClick: NodeMouseHandler
  onPaneClick: () => void
}

/** Full-height React Flow canvas with pan/zoom, controls, and a minimap. */
export function GraphCanvas({
  nodes,
  edges,
  dark,
  fitViewSignature,
  zoomNodeId = null,
  onNodeClick,
  onNodeDoubleClick,
  onPaneClick,
}: GraphCanvasProps) {
  return (
    <div className="relative h-full w-full">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes as Node[]}
          edges={edges as Edge[]}
          nodeTypes={nodeTypes}
          forceColorMode={dark ? 'dark' : 'light'}
          fitView
          fitViewOptions={{ padding: 0.16 }}
          minZoom={0.05}
          maxZoom={ACTIVE_ENDPOINT_ZOOM}
          nodesDraggable={false}
          nodesConnectable={false}
          panOnScroll
          selectionOnDrag={false}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          onPaneClick={onPaneClick}
        >
          <Background gap={20} size={1} color={dark ? '#1e293b' : '#cbd5e1'} />
          <MiniMap
            pannable
            zoomable
            nodeStrokeWidth={2}
            nodeColor={minimapNodeColor}
          />
          <Controls showInteractive={false} />
          <ViewportController
            signature={fitViewSignature}
            zoomNodeId={zoomNodeId}
          />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}
