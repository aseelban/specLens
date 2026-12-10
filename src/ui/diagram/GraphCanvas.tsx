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
import { useEffect } from 'react'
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

function FitViewOnChange({ signature }: { signature: string }) {
  const { fitView } = useReactFlow()

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: 250 })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [signature, fitView])

  return null
}

function minimapNodeColor(node: Node): string {
  if (node.type === 'schema') return '#0ea5e9'
  if (node.type === 'tag') return '#94a3b8'

  const method = (node.data as EndpointNodeData | undefined)?.method
  return method ? methodAccent[method] : '#64748b'
}

type GraphCanvasProps = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  dark: boolean
  fitViewSignature: string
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
          maxZoom={2}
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
          <FitViewOnChange signature={fitViewSignature} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}
