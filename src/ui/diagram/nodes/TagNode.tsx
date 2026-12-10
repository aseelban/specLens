import type { NodeProps } from '@xyflow/react'
import type { TagGraphNode } from '../../../core/graph.ts'

/** Dashed container node that visually groups a tag's endpoint children. */
export function TagNode({ data, selected }: NodeProps<TagGraphNode>) {
  return (
    <div
      className={`flex h-full w-full flex-col rounded-xl border border-dashed transition-colors ${
        selected
          ? 'border-sky-500 bg-sky-50/50 dark:bg-sky-500/10'
          : 'border-slate-300 bg-slate-100/40 dark:border-slate-700 dark:bg-slate-800/30'
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <span
          className="min-w-0 truncate text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
          title={data.description}
        >
          {data.name}
        </span>
        <span className="ml-auto shrink-0 rounded-full bg-white px-2 py-0.5 text-[0.625rem] font-medium text-slate-500 shadow-sm dark:bg-slate-900 dark:text-slate-400">
          {data.endpointCount}
        </span>
      </div>
    </div>
  )
}
