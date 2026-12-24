import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { EndpointGraphNode } from '../../../core/graph.ts'
import { diagramNodes as en } from '../../../locales/en.ts'
import { MethodBadge } from '../../MethodBadge.tsx'
import { methodCardClass } from '../../methodStyles.ts'

/** Compact endpoint card used as a child of a tag group node. */
export function EndpointNode({ data, selected }: NodeProps<EndpointGraphNode>) {
  return (
    <div
      className={`flex h-full w-full flex-col justify-center rounded-lg border border-l-4 px-2.5 py-1.5 ${methodCardClass[data.method]} ${
        selected ? 'ring-2 ring-sky-400' : ''
      }`}
    >
      <Handle
        type="source"
        position={Position.Right}
        className="!h-1.5 !w-1.5 !border-0 !bg-slate-400 dark:!bg-slate-500"
      />

      <div className="flex min-w-0 items-center gap-1.5">
        <MethodBadge
          method={data.method}
          className="!px-1.5 !text-[0.5625rem]"
        />
        <span
          className="min-w-0 truncate font-mono text-[0.6875rem] font-medium text-slate-800 dark:text-slate-200"
          title={data.path}
        >
          {data.path}
        </span>
      </div>
      <p
        className="mt-0.5 truncate text-[0.625rem] text-slate-500 dark:text-slate-400"
        title={data.summary ?? en.endpoint.noSummary}
      >
        {data.summary ?? en.endpoint.noSummary}
      </p>
    </div>
  )
}
