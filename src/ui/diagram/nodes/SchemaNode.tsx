import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { SchemaGraphNode } from '../../../core/graph.ts'

const handleClass = '!h-2 !w-2 !border-0 !bg-slate-400 dark:!bg-slate-500'

/** React Flow node showing a schema name, kind, and a short property preview. */
export function SchemaNode({ data, selected }: NodeProps<SchemaGraphNode>) {
  return (
    <div
      className={`flex h-full w-full flex-col rounded-xl border bg-white px-3 py-2 shadow-sm transition-colors dark:bg-slate-900 ${
        selected
          ? 'border-sky-500 ring-2 ring-sky-500/30'
          : 'border-slate-200 dark:border-slate-700'
      }`}
    >
      <Handle type="target" position={Position.Left} className={handleClass} />

      <div className="flex items-center gap-2">
        <span
          className="min-w-0 truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-50"
          title={data.name}
        >
          {data.name}
        </span>
        <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {data.schemaKind}
        </span>
      </div>

      {data.description ? (
        <p
          className="mt-0.5 truncate text-[0.6875rem] text-slate-500 dark:text-slate-400"
          title={data.description}
        >
          {data.description}
        </p>
      ) : null}

      {data.properties.length > 0 ? (
        <ul className="mt-1.5 space-y-0.5">
          {data.properties.map((property) => (
            <li
              key={property.name}
              className="flex items-baseline gap-1.5 leading-4"
            >
              <span
                className="min-w-0 truncate font-mono text-[0.6875rem] text-slate-700 dark:text-slate-300"
                title={property.name}
              >
                {property.name}
              </span>
              {property.required ? (
                <span
                  className="text-[0.625rem] text-rose-500"
                  title="required"
                >
                  *
                </span>
              ) : null}
              <span
                className="ml-auto min-w-0 truncate text-right font-mono text-[0.625rem] text-slate-400 dark:text-slate-500"
                title={property.type}
              >
                {property.type}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[0.6875rem] text-slate-400 dark:text-slate-500">
          No properties
        </p>
      )}

      {data.moreCount > 0 ? (
        <p className="mt-1 text-[0.625rem] font-medium text-slate-500 dark:text-slate-400">
          +{data.moreCount} more
        </p>
      ) : null}

      <Handle type="source" position={Position.Right} className={handleClass} />
    </div>
  )
}
